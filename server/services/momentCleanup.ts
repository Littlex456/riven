import fs from 'node:fs';
import path from 'node:path';
import type { AuthenticatedCaller } from '../middleware/auth.ts';
import {
  firestoreCommitWrites,
  firestoreGetDoc,
  firestoreRunQuery,
  SERVER_TIMESTAMP,
  type FirestoreBatchOp,
} from './firestoreRest.ts';

export const MOMENT_LIFETIME_MS = 24 * 60 * 60 * 1000;
const MAX_CLEANUP_ATTEMPTS = 5;

function resolveStorageBucket(): string {
  if (process.env.VITE_FIREBASE_STORAGE_BUCKET?.trim()) {
    return process.env.VITE_FIREBASE_STORAGE_BUCKET.trim();
  }
  try {
    const configPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
    if (fs.existsSync(configPath)) {
      const parsed = JSON.parse(fs.readFileSync(configPath, 'utf8')) as { storageBucket?: string };
      return parsed.storageBucket?.trim() ?? '';
    }
  } catch {
    // Ignore config read issues
  }
  return '';
}

export function computeMomentExpiryDate(publishedAtMs: number): Date {
  return new Date(publishedAtMs + MOMENT_LIFETIME_MS);
}

export function parseTimestampMs(raw: unknown): number {
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    return raw;
  }
  if (typeof raw === 'string' && raw.trim()) {
    const parsed = Date.parse(raw);
    return Number.isFinite(parsed) ? parsed : 0;
  }
  if (raw && typeof raw === 'object') {
    const rec = raw as { seconds?: number; _seconds?: number; toMillis?: () => number };
    if (typeof rec.toMillis === 'function') {
      return rec.toMillis();
    }
    const sec = typeof rec.seconds === 'number' ? rec.seconds : rec._seconds;
    if (typeof sec === 'number' && Number.isFinite(sec)) {
      return sec * 1000;
    }
  }
  return 0;
}

export function isMomentExpired(momentDoc: Record<string, unknown>, nowMs = Date.now()): boolean {
  const status = String(momentDoc.status ?? 'active');
  if (status === 'expired' || status === 'deleted') {
    return true;
  }
  const expiresAtMs = parseTimestampMs(momentDoc.expiresAt);
  if (!expiresAtMs) return true;
  return nowMs >= expiresAtMs;
}

function isOwnedMomentStoragePath(ownerUid: string, momentId: string, objectPath: string): boolean {
  if (!objectPath) return false;
  const normalized = objectPath.replace(/^\/+/, '');
  const expectedPrefix = `moment-media/${ownerUid}/${momentId}/`;
  if (!normalized.startsWith(expectedPrefix)) return false;
  const remainder = normalized.slice(expectedPrefix.length);
  return remainder.length > 0 && !remainder.includes('/') && !remainder.includes('..');
}

async function deleteStorageObjectForCaller(
  bucket: string,
  objectPath: string,
  idToken: string
): Promise<void> {
  const encodedPath = encodeURIComponent(objectPath.replace(/^\/+/, ''));
  const url = `https://firebasestorage.googleapis.com/v0/b/${encodeURIComponent(bucket)}/o/${encodedPath}`;
  const response = await fetch(url, {
    method: 'DELETE',
    headers: {
      Authorization: `Firebase ${idToken}`,
    },
  });

  if (response.status === 404) {
    return;
  }
  if (!response.ok) {
    const errBody = await response.text().catch(() => '');
    throw new Error(`Storage delete failed (${response.status}): ${errBody.slice(0, 120)}`);
  }
}

export interface MomentCleanupResult {
  momentId: string;
  status: 'completed' | 'retrying' | 'failed';
  deletedDocs: number;
  deletedStorageObjects: number;
  error: string;
}

async function recordCleanupJobState(
  params: {
    momentId: string;
    ownerUid: string;
    mediaPath: string;
    thumbnailPath: string;
    mediaStorageMode: string;
    expiresAtDate: Date;
    status: 'pending' | 'retrying' | 'completed' | 'failed';
    attempts: number;
    lastError: string;
    hadExistingJob: boolean;
  },
  idToken: string
): Promise<void> {
  const payload: Record<string, unknown> = {
    id: params.momentId,
    momentId: params.momentId,
    ownerUid: params.ownerUid,
    mediaPath: params.mediaPath.slice(0, 300),
    thumbnailPath: params.thumbnailPath.slice(0, 300),
    mediaStorageMode:
      params.mediaStorageMode === 'firebase_storage' || params.mediaStorageMode === 'temp_firestore'
        ? params.mediaStorageMode
        : 'none',
    status: params.status,
    attempts: Math.min(Math.max(params.attempts, 1), 20),
    lastError: params.lastError.slice(0, 300),
    expiresAt: params.expiresAtDate,
    lastAttemptAt: SERVER_TIMESTAMP,
    updatedAt: SERVER_TIMESTAMP,
  };

  if (params.status === 'completed') {
    payload.completedAt = SERVER_TIMESTAMP;
  }

  if (!params.hadExistingJob) {
    payload.createdAt = SERVER_TIMESTAMP;
  }

  await firestoreCommitWrites(
    [
      {
        type: params.hadExistingJob ? 'update' : 'set',
        docPath: `momentCleanupJobs/${params.momentId}`,
        data: payload,
      },
    ],
    idToken
  ).catch((err) => {
    console.warn('Unable to persist momentCleanupJobs state:', err);
  });
}

export async function cleanupExpiredMomentForCaller(
  momentDoc: Record<string, unknown>,
  caller: AuthenticatedCaller
): Promise<MomentCleanupResult> {
  const momentId = String(momentDoc.id ?? momentDoc._id ?? '');
  const ownerUid = String(momentDoc.ownerUid ?? '');
  if (!momentId || ownerUid !== caller.uid) {
    return {
      momentId,
      status: 'failed',
      deletedDocs: 0,
      deletedStorageObjects: 0,
      error: 'Only the Moment owner can execute physical cleanup.',
    };
  }

  const mediaStorageMode = String(momentDoc.mediaStorageMode ?? 'none');
  const mediaPath = String(momentDoc.mediaPath ?? '');
  const thumbnailPath = String(momentDoc.thumbnailPath ?? '');
  const expiresAtMs = parseTimestampMs(momentDoc.expiresAt) || Date.now();
  const expiresAtDate = new Date(expiresAtMs);
  const communityIds = Array.isArray(momentDoc.audienceCommunityIds)
    ? momentDoc.audienceCommunityIds.filter((id): id is string => typeof id === 'string')
    : [];

  const existingJob = await firestoreGetDoc(`momentCleanupJobs/${momentId}`, caller.idToken).catch(
    () => null
  );
  const previousAttempts =
    typeof existingJob?.attempts === 'number' ? existingJob.attempts : 0;
  const nextAttempts = previousAttempts + 1;

  let deletedDocs = 0;
  let deletedStorageObjects = 0;
  const errors: string[] = [];

  // 1. Delete temporary Firebase Storage files strictly scoped to this Moment only
  if (mediaStorageMode === 'firebase_storage') {
    const bucket = resolveStorageBucket();
    const candidatePaths = Array.from(new Set([mediaPath, thumbnailPath])).filter((p) =>
      isOwnedMomentStoragePath(ownerUid, momentId, p)
    );
    if (bucket && candidatePaths.length > 0) {
      for (const objectPath of candidatePaths) {
        try {
          await deleteStorageObjectForCaller(bucket, objectPath, caller.idToken);
          deletedStorageObjects += 1;
        } catch (err) {
          errors.push(err instanceof Error ? err.message : 'Storage object cleanup failed.');
        }
      }
    }
  }

  // 2. Collect subcollections & community refs + temporary Firestore media + parent Moment doc
  try {
    const [viewerDocs, reactionDocs, mediaChunkDocs, existingMediaDoc] = await Promise.all([
      firestoreRunQuery(
        { from: [{ collectionId: 'viewers' }], limit: 500 },
        caller.idToken,
        `moments/${momentId}`
      ).catch(() => []),
      firestoreRunQuery(
        { from: [{ collectionId: 'reactions' }], limit: 500 },
        caller.idToken,
        `moments/${momentId}`
      ).catch(() => []),
      firestoreRunQuery(
        {
          from: [{ collectionId: 'chunks' }],
          where: {
            fieldFilter: {
              field: { fieldPath: 'ownerUid' },
              op: 'EQUAL',
              value: { stringValue: caller.uid },
            },
          },
          limit: 50,
        },
        caller.idToken,
        `momentMedia/${momentId}`
      ).catch(() => []),
      firestoreGetDoc(`momentMedia/${momentId}`, caller.idToken).catch(() => null),
    ]);

    const deleteOps: FirestoreBatchOp[] = [];

    for (const v of viewerDocs) {
      const id = String(v._id ?? v.viewerUid ?? '');
      if (id) deleteOps.push({ type: 'delete', docPath: `moments/${momentId}/viewers/${id}` });
    }
    for (const r of reactionDocs) {
      const id = String(r._id ?? r.viewerUid ?? '');
      if (id) deleteOps.push({ type: 'delete', docPath: `moments/${momentId}/reactions/${id}` });
    }
    for (const chunk of mediaChunkDocs) {
      const id = String(chunk._id ?? chunk.id ?? '');
      if (id) deleteOps.push({ type: 'delete', docPath: `momentMedia/${momentId}/chunks/${id}` });
    }
    for (const communityId of communityIds) {
      const refDoc = await firestoreGetDoc(
        `communities/${communityId}/momentRefs/${momentId}`,
        caller.idToken
      ).catch(() => null);
      if (refDoc) {
        deleteOps.push({
          type: 'delete',
          docPath: `communities/${communityId}/momentRefs/${momentId}`,
        });
      }
    }
    if (existingMediaDoc) {
      deleteOps.push({ type: 'delete', docPath: `momentMedia/${momentId}` });
    }

    const existingMomentDoc = await firestoreGetDoc(`moments/${momentId}`, caller.idToken).catch(
      () => null
    );
    if (existingMomentDoc) {
      // Delete parent Moment document last so subcollection list/delete checks stay valid
      deleteOps.push({ type: 'delete', docPath: `moments/${momentId}` });
    }

    if (deleteOps.length > 0) {
      await firestoreCommitWrites(deleteOps, caller.idToken);
      deletedDocs = deleteOps.length;
    }
  } catch (err) {
    errors.push(err instanceof Error ? err.message : 'Firestore Moment cleanup batch failed.');
  }

  const finalError = errors.join(' | ').slice(0, 300);
  const finalStatus: 'completed' | 'retrying' | 'failed' =
    errors.length === 0
      ? 'completed'
      : nextAttempts >= MAX_CLEANUP_ATTEMPTS
        ? 'failed'
        : 'retrying';

  await recordCleanupJobState(
    {
      momentId,
      ownerUid,
      mediaPath,
      thumbnailPath,
      mediaStorageMode,
      expiresAtDate,
      status: finalStatus,
      attempts: nextAttempts,
      lastError: finalError,
      hadExistingJob: Boolean(existingJob),
    },
    caller.idToken
  );

  return {
    momentId,
    status: finalStatus,
    deletedDocs,
    deletedStorageObjects,
    error: finalError,
  };
}

export async function sweepExpiredMomentsForCaller(
  caller: AuthenticatedCaller
): Promise<MomentCleanupResult[]> {
  const nowMs = Date.now();
  const [ownerMoments, retryJobs] = await Promise.all([
    firestoreRunQuery(
      {
        from: [{ collectionId: 'moments' }],
        where: {
          fieldFilter: {
            field: { fieldPath: 'ownerUid' },
            op: 'EQUAL',
            value: { stringValue: caller.uid },
          },
        },
        limit: 50,
      },
      caller.idToken
    ).catch(() => []),
    firestoreRunQuery(
      {
        from: [{ collectionId: 'momentCleanupJobs' }],
        where: {
          fieldFilter: {
            field: { fieldPath: 'ownerUid' },
            op: 'EQUAL',
            value: { stringValue: caller.uid },
          },
        },
        limit: 25,
      },
      caller.idToken
    ).catch(() => []),
  ]);

  const results: MomentCleanupResult[] = [];
  const processedIds = new Set<string>();

  for (const momentDoc of ownerMoments) {
    if (results.length >= 20) break;
    if (!isMomentExpired(momentDoc, nowMs)) continue;
    const momentId = String(momentDoc.id ?? momentDoc._id ?? '');
    if (!momentId || processedIds.has(momentId)) continue;
    processedIds.add(momentId);
    results.push(await cleanupExpiredMomentForCaller(momentDoc, caller));
  }

  for (const job of retryJobs) {
    if (results.length >= 25) break;
    const momentId = String(job.momentId ?? job.id ?? '');
    const status = String(job.status ?? '');
    const attempts = typeof job.attempts === 'number' ? job.attempts : 0;
    if (
      !momentId ||
      processedIds.has(momentId) ||
      (status !== 'retrying' && status !== 'pending') ||
      attempts >= MAX_CLEANUP_ATTEMPTS
    ) {
      continue;
    }

    const parent = await firestoreGetDoc(`moments/${momentId}`, caller.idToken).catch(() => null);
    if (parent && isMomentExpired(parent, nowMs)) {
      processedIds.add(momentId);
      results.push(await cleanupExpiredMomentForCaller(parent, caller));
    } else if (!parent) {
      // Retry orphaned media/storage cleanup using cleanup job metadata alone
      processedIds.add(momentId);
      results.push(
        await cleanupExpiredMomentForCaller(
          {
            id: momentId,
            ownerUid: caller.uid,
            mediaStorageMode: job.mediaStorageMode ?? 'none',
            mediaPath: job.mediaPath ?? '',
            thumbnailPath: job.thumbnailPath ?? '',
            expiresAt: job.expiresAt ?? new Date(nowMs - 1000).toISOString(),
            audienceCommunityIds: [],
          },
          caller
        )
      );
    }
  }

  return results;
}

export async function getMomentCleanupJobsForCaller(
  caller: AuthenticatedCaller
): Promise<
  Array<{
    momentId: string;
    status: 'pending' | 'retrying' | 'completed' | 'failed';
    attempts: number;
    lastError: string;
    lastAttemptAtMs: number;
    completedAtMs: number | null;
  }>
> {
  const rows = await firestoreRunQuery(
    {
      from: [{ collectionId: 'momentCleanupJobs' }],
      where: {
        fieldFilter: {
          field: { fieldPath: 'ownerUid' },
          op: 'EQUAL',
          value: { stringValue: caller.uid },
        },
      },
      limit: 25,
    },
    caller.idToken
  ).catch(() => []);

  return rows
    .map((row) => {
      const rawStatus = String(row.status ?? 'pending');
      const status: 'pending' | 'retrying' | 'completed' | 'failed' =
        rawStatus === 'completed' || rawStatus === 'retrying' || rawStatus === 'failed'
          ? rawStatus
          : 'pending';
      const completedRaw = parseTimestampMs(row.completedAt);
      return {
        momentId: String(row.momentId ?? row.id ?? row._id ?? ''),
        status,
        attempts: typeof row.attempts === 'number' ? row.attempts : 0,
        lastError: String(row.lastError ?? ''),
        lastAttemptAtMs: parseTimestampMs(row.lastAttemptAt),
        completedAtMs: completedRaw > 0 ? completedRaw : null,
      };
    })
    .filter((entry) => entry.momentId.length > 0)
    .sort((a, b) => b.lastAttemptAtMs - a.lastAttemptAtMs);
}
