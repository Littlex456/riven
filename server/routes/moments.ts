import crypto from 'node:crypto';
import type { Response } from 'express';
import { momentCreateSchema, momentReactSchema, idSchema } from '../../src/lib/validation/primitives.ts';
import type { AuthenticatedCaller, AuthenticatedRequest } from '../middleware/auth.ts';
import {
  firestoreCommitWrites,
  firestoreGetDoc,
  firestoreRunQuery,
  SERVER_TIMESTAMP,
  type FirestoreBatchOp,
} from '../services/firestoreRest.ts';
import {
  cleanupExpiredMomentForCaller,
  computeMomentExpiryDate,
  getMomentCleanupJobsForCaller,
  isMomentExpired,
  parseTimestampMs,
  sweepExpiredMomentsForCaller,
} from '../services/momentCleanup.ts';

function buildPairKey(uidA: string, uidB: string): string {
  return uidA < uidB ? `${uidA}__${uidB}` : `${uidB}__${uidA}`;
}

async function ensureCallerActiveDoc(
  uid: string,
  idToken: string
): Promise<Record<string, unknown>> {
  const callerDoc = await firestoreGetDoc(`users/${uid}`, idToken);
  if (!callerDoc || callerDoc.accountStatus !== 'active') {
    throw new Error('ACCOUNT_INACTIVE');
  }
  return callerDoc;
}

async function getCallerBlockedSet(uid: string, idToken: string): Promise<Set<string>> {
  const rows = await firestoreRunQuery(
    {
      from: [{ collectionId: 'blocks' }],
      where: {
        fieldFilter: {
          field: { fieldPath: 'blockerUid' },
          op: 'EQUAL',
          value: { stringValue: uid },
        },
      },
      limit: 150,
    },
    idToken
  ).catch(() => []);

  const blocked = new Set<string>();
  for (const row of rows) {
    if (typeof row.blockedUid === 'string') blocked.add(row.blockedUid);
  }
  return blocked;
}

async function getCallerCommunityDetails(
  uid: string,
  idToken: string
): Promise<{ ids: Set<string>; names: Map<string, string> }> {
  const rows = await firestoreRunQuery(
    {
      from: [{ collectionId: 'userCommunities' }],
      where: {
        fieldFilter: {
          field: { fieldPath: 'uid' },
          op: 'EQUAL',
          value: { stringValue: uid },
        },
      },
      limit: 50,
    },
    idToken
  ).catch(() => []);

  const ids = new Set<string>();
  const names = new Map<string, string>();

  await Promise.all(
    rows.map(async (row) => {
      const cid = typeof row.communityId === 'string' ? row.communityId : '';
      if (!cid) return;
      ids.add(cid);
      if (typeof row.communityName === 'string' && row.communityName.trim()) {
        names.set(cid, row.communityName.trim());
        return;
      }
      const comm = await firestoreGetDoc(`communities/${cid}`, idToken).catch(() => null);
      if (comm && typeof comm.name === 'string') {
        names.set(cid, comm.name);
      }
    })
  );

  return { ids, names };
}

async function checkMutualNotBlocked(
  uidA: string,
  uidB: string,
  idToken: string,
  cache: Map<string, boolean>
): Promise<boolean> {
  if (uidA === uidB) return true;
  const key = buildPairKey(uidA, uidB);
  const cached = cache.get(key);
  if (cached !== undefined) return cached;

  const [b1, b2] = await Promise.all([
    firestoreGetDoc(`blocks/${uidA}_${uidB}`, idToken).catch(() => null),
    firestoreGetDoc(`blocks/${uidB}_${uidA}`, idToken).catch(() => null),
  ]);
  const allowed = !b1 && !b2;
  cache.set(key, allowed);
  return allowed;
}

async function sharesAnyCommunityWithTarget(
  callerCommunityIds: Set<string>,
  targetUid: string,
  idToken: string,
  cache: Map<string, boolean>
): Promise<boolean> {
  const cached = cache.get(targetUid);
  if (cached !== undefined) return cached;

  for (const cid of callerCommunityIds) {
    const member = await firestoreGetDoc(`communities/${cid}/members/${targetUid}`, idToken).catch(
      () => null
    );
    if (member) {
      cache.set(targetUid, true);
      return true;
    }
  }
  cache.set(targetUid, false);
  return false;
}

async function authorizeMomentAccess(
  momentDoc: Record<string, unknown>,
  caller: AuthenticatedCaller,
  options?: {
    blockedByCaller?: Set<string>;
    callerCommunityIds?: Set<string>;
    userCache?: Map<string, Record<string, unknown> | null>;
    blockCache?: Map<string, boolean>;
    sharedCommCache?: Map<string, boolean>;
    nowMs?: number;
  }
): Promise<{
  allowed: boolean;
  reason: 'ok' | 'expired' | 'deleted' | 'blocked' | 'forbidden';
  ownerDoc: Record<string, unknown> | null;
}> {
  const nowMs = options?.nowMs ?? Date.now();
  const status = String(momentDoc.status ?? 'active');
  const ownerUid = String(momentDoc.ownerUid ?? '');

  if (status === 'deleted') {
    return { allowed: false, reason: 'deleted', ownerDoc: null };
  }
  if (isMomentExpired(momentDoc, nowMs)) {
    return { allowed: false, reason: 'expired', ownerDoc: null };
  }

  const userCache = options?.userCache ?? new Map<string, Record<string, unknown> | null>();
  let ownerDoc = userCache.get(ownerUid);
  if (ownerDoc === undefined) {
    ownerDoc = await firestoreGetDoc(`users/${ownerUid}`, caller.idToken).catch(() => null);
    userCache.set(ownerUid, ownerDoc);
  }

  if (!ownerDoc || ownerDoc.accountStatus !== 'active') {
    return { allowed: false, reason: 'forbidden', ownerDoc: null };
  }

  if (ownerUid === caller.uid) {
    return { allowed: true, reason: 'ok', ownerDoc };
  }

  if (options?.blockedByCaller?.has(ownerUid)) {
    return { allowed: false, reason: 'blocked', ownerDoc };
  }

  const blockCache = options?.blockCache ?? new Map<string, boolean>();
  const notBlocked = await checkMutualNotBlocked(caller.uid, ownerUid, caller.idToken, blockCache);
  if (!notBlocked) {
    return { allowed: false, reason: 'blocked', ownerDoc };
  }

  const audienceType = String(momentDoc.audienceType ?? 'public');
  const callerCommunityIds =
    options?.callerCommunityIds ?? (await getCallerCommunityDetails(caller.uid, caller.idToken)).ids;
  const sharedCommCache = options?.sharedCommCache ?? new Map<string, boolean>();

  if (audienceType === 'public') {
    const profileVisibility = String(ownerDoc.profileVisibility ?? 'everyone');
    if (profileVisibility === 'nobody') {
      return { allowed: false, reason: 'forbidden', ownerDoc };
    }
    if (profileVisibility === 'communities') {
      const shares = await sharesAnyCommunityWithTarget(
        callerCommunityIds,
        ownerUid,
        caller.idToken,
        sharedCommCache
      );
      if (!shares) {
        return { allowed: false, reason: 'forbidden', ownerDoc };
      }
    }
    return { allowed: true, reason: 'ok', ownerDoc };
  }

  if (audienceType === 'custom') {
    const userIds = Array.isArray(momentDoc.audienceUserIds)
      ? momentDoc.audienceUserIds.map(String)
      : [];
    if (!userIds.includes(caller.uid)) {
      return { allowed: false, reason: 'forbidden', ownerDoc };
    }
    return { allowed: true, reason: 'ok', ownerDoc };
  }

  if (audienceType === 'communities') {
    const commIds = Array.isArray(momentDoc.audienceCommunityIds)
      ? momentDoc.audienceCommunityIds.map(String)
      : [];
    for (const cid of commIds) {
      if (!callerCommunityIds.has(cid)) continue;
      const member = await firestoreGetDoc(
        `communities/${cid}/members/${caller.uid}`,
        caller.idToken
      ).catch(() => null);
      if (member) {
        return { allowed: true, reason: 'ok', ownerDoc };
      }
    }
    return { allowed: false, reason: 'forbidden', ownerDoc };
  }

  return { allowed: false, reason: 'forbidden', ownerDoc };
}

async function computeReplyPermissions(
  callerUid: string,
  ownerUid: string,
  ownerDoc: Record<string, unknown>,
  callerCommunityIds: Set<string>,
  sharedCommCache: Map<string, boolean>,
  idToken: string
): Promise<{
  canReply: boolean;
  replyRoute: 'direct' | 'request' | 'blocked' | 'self';
  replyDisabledReason: string;
}> {
  if (callerUid === ownerUid) {
    return {
      canReply: false,
      replyRoute: 'self',
      replyDisabledReason: 'You cannot reply to your own Moment.',
    };
  }

  const pairKey = buildPairKey(callerUid, ownerUid);
  const existingPair = await firestoreGetDoc(`directPairs/${pairKey}`, idToken).catch(() => null);
  if (existingPair && typeof existingPair.conversationId === 'string') {
    return { canReply: true, replyRoute: 'direct', replyDisabledReason: '' };
  }

  const permission = String(ownerDoc.messagePermission ?? 'everyone');
  if (permission === 'nobody') {
    return {
      canReply: false,
      replyRoute: 'blocked',
      replyDisabledReason: 'This user has disabled direct message replies.',
    };
  }
  if (permission === 'communities') {
    const shares = await sharesAnyCommunityWithTarget(
      callerCommunityIds,
      ownerUid,
      idToken,
      sharedCommCache
    );
    if (!shares) {
      return {
        canReply: false,
        replyRoute: 'blocked',
        replyDisabledReason: 'Replies are limited to shared community members.',
      };
    }
  }

  const firstMode = String(ownerDoc.firstMessageMode ?? 'requests');
  return {
    canReply: true,
    replyRoute: firstMode === 'direct' ? 'direct' : 'request',
    replyDisabledReason: '',
  };
}

function resolveMomentOwnerSummary(ownerUid: string, ownerDoc: Record<string, unknown>) {
  return {
    uid: ownerUid,
    username: String(ownerDoc.username ?? ''),
    displayName: String(ownerDoc.displayName ?? 'RIVEN Member'),
    avatarUrl: String(ownerDoc.avatarUrl ?? ''),
  };
}

export async function momentsFeedHandler(req: AuthenticatedRequest, res: Response): Promise<void> {
  const caller = req.caller;
  if (!caller) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }

  try {
    await ensureCallerActiveDoc(caller.uid, caller.idToken);

    // Proactively clean up caller's own expired Moments on feed refresh
    const cleanupResults = await sweepExpiredMomentsForCaller(caller).catch(() => []);
    const purgedCount = cleanupResults.filter((r) => r.status === 'completed').length;

    const nowMs = Date.now();
    // Forward buffer ensures Firestore rules' `expiresAt > request.time` proof holds under minor server-vs-Firestore clock drift.
    const queryMinExpiresIso = new Date(nowMs + 5_000).toISOString();

    const [blockedByCaller, communityDetails] = await Promise.all([
      getCallerBlockedSet(caller.uid, caller.idToken),
      getCallerCommunityDetails(caller.uid, caller.idToken),
    ]);

    const communityIdsList = Array.from(communityDetails.ids).slice(0, 25);

    const [ownerMoments, publicMoments, customMoments, communityRefLists] = await Promise.all([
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
          limit: 30,
        },
        caller.idToken
      ).catch((err) => {
        console.warn('momentsFeedHandler ownerMoments query failed:', err instanceof Error ? err.message : err);
        return [];
      }),
      firestoreRunQuery(
        {
          from: [{ collectionId: 'moments' }],
          where: {
            compositeFilter: {
              op: 'AND',
              filters: [
                {
                  fieldFilter: {
                    field: { fieldPath: 'audienceType' },
                    op: 'EQUAL',
                    value: { stringValue: 'public' },
                  },
                },
                {
                  fieldFilter: {
                    field: { fieldPath: 'status' },
                    op: 'EQUAL',
                    value: { stringValue: 'active' },
                  },
                },
                {
                  fieldFilter: {
                    field: { fieldPath: 'expiresAt' },
                    op: 'GREATER_THAN',
                    value: { timestampValue: queryMinExpiresIso },
                  },
                },
              ],
            },
          },
          limit: 60,
        },
        caller.idToken
      ).catch((err) => {
        console.warn('momentsFeedHandler publicMoments query failed:', err instanceof Error ? err.message : err);
        return [];
      }),
      firestoreRunQuery(
        {
          from: [{ collectionId: 'moments' }],
          where: {
            compositeFilter: {
              op: 'AND',
              filters: [
                {
                  fieldFilter: {
                    field: { fieldPath: 'audienceType' },
                    op: 'EQUAL',
                    value: { stringValue: 'custom' },
                  },
                },
                {
                  fieldFilter: {
                    field: { fieldPath: 'audienceUserIds' },
                    op: 'ARRAY_CONTAINS',
                    value: { stringValue: caller.uid },
                  },
                },
                {
                  fieldFilter: {
                    field: { fieldPath: 'status' },
                    op: 'EQUAL',
                    value: { stringValue: 'active' },
                  },
                },
                {
                  fieldFilter: {
                    field: { fieldPath: 'expiresAt' },
                    op: 'GREATER_THAN',
                    value: { timestampValue: queryMinExpiresIso },
                  },
                },
              ],
            },
          },
          limit: 50,
        },
        caller.idToken
      ).catch((err) => {
        console.warn('momentsFeedHandler customMoments query failed:', err instanceof Error ? err.message : err);
        return [];
      }),
      Promise.all(
        communityIdsList.map((cid) =>
          firestoreRunQuery(
            {
              from: [{ collectionId: 'momentRefs' }],
              where: {
                fieldFilter: {
                  field: { fieldPath: 'expiresAt' },
                  op: 'GREATER_THAN',
                  value: { timestampValue: queryMinExpiresIso },
                },
              },
              limit: 25,
            },
            caller.idToken,
            `communities/${cid}`
          ).catch((err) => {
            console.warn(
              `momentsFeedHandler community momentRefs (${cid}) query failed:`,
              err instanceof Error ? err.message : err
            );
            return [];
          })
        )
      ),
    ]);

    const candidateMap = new Map<string, Record<string, unknown>>();
    for (const row of [...ownerMoments, ...publicMoments, ...customMoments]) {
      const id = String(row.id ?? row._id ?? '');
      if (id) candidateMap.set(id, row);
    }

    const communityMomentIds = new Set<string>();
    for (const refRows of communityRefLists) {
      for (const ref of refRows) {
        const mid = String(ref.momentId ?? ref._id ?? '');
        if (mid && !candidateMap.has(mid)) {
          communityMomentIds.add(mid);
        }
      }
    }

    if (communityMomentIds.size > 0) {
      const fetchedCommunityMoments = await Promise.all(
        Array.from(communityMomentIds)
          .slice(0, 40)
          .map((mid) => firestoreGetDoc(`moments/${mid}`, caller.idToken).catch(() => null))
      );
      for (const doc of fetchedCommunityMoments) {
        if (doc) {
          const id = String(doc.id ?? doc._id ?? '');
          if (id) candidateMap.set(id, doc);
        }
      }
    }

    const userCache = new Map<string, Record<string, unknown> | null>();
    const blockCache = new Map<string, boolean>();
    const sharedCommCache = new Map<string, boolean>();

    const candidates = Array.from(candidateMap.values()).slice(0, 80);

    const hydratedItems = (
      await Promise.all(
        candidates.map(async (doc) => {
          const momentId = String(doc.id ?? doc._id ?? '');
          if (!momentId) return null;

          const authResult = await authorizeMomentAccess(doc, caller, {
            blockedByCaller,
            callerCommunityIds: communityDetails.ids,
            userCache,
            blockCache,
            sharedCommCache,
            nowMs,
          });
          if (!authResult.allowed || !authResult.ownerDoc) return null;

          const ownerUid = String(doc.ownerUid ?? '');
          const isOwner = ownerUid === caller.uid;
          const mediaStorageMode = String(doc.mediaStorageMode ?? 'none');

          const [viewerDoc, reactionDoc, mediaDoc, replyPerms] = await Promise.all([
            isOwner
              ? Promise.resolve(null)
              : firestoreGetDoc(`moments/${momentId}/viewers/${caller.uid}`, caller.idToken).catch(
                  () => null
                ),
            firestoreGetDoc(`moments/${momentId}/reactions/${caller.uid}`, caller.idToken).catch(
              () => null
            ),
            mediaStorageMode !== 'none'
              ? firestoreGetDoc(`momentMedia/${momentId}`, caller.idToken).catch(() => null)
              : Promise.resolve(null),
            computeReplyPermissions(
              caller.uid,
              ownerUid,
              authResult.ownerDoc,
              communityDetails.ids,
              sharedCommCache,
              caller.idToken
            ),
          ]);

          const audienceCommunityIds = Array.isArray(doc.audienceCommunityIds)
            ? doc.audienceCommunityIds.filter((c): c is string => typeof c === 'string')
            : [];
          const audienceCommunityNames = await Promise.all(
            audienceCommunityIds.map(async (cid) => {
              const cached = communityDetails.names.get(cid);
              if (cached) return cached;
              const commDoc = await firestoreGetDoc(`communities/${cid}`, caller.idToken).catch(
                () => null
              );
              return typeof commDoc?.name === 'string' ? commDoc.name : cid;
            })
          );

          const publishedAtMs = parseTimestampMs(doc.publishedAt);
          const expiresAtMs = parseTimestampMs(doc.expiresAt);
          if (!publishedAtMs || !expiresAtMs || nowMs >= expiresAtMs) return null;

          return {
            id: momentId,
            ownerUid,
            owner: resolveMomentOwnerSummary(ownerUid, authResult.ownerDoc),
            contentType:
              doc.contentType === 'photo' || doc.contentType === 'video' ? doc.contentType : 'text',
            textContent: String(doc.textContent ?? ''),
            textTheme: String(doc.textTheme ?? 'slate-ink'),
            caption: String(doc.caption ?? ''),
            mediaStorageMode:
              mediaStorageMode === 'firebase_storage' || mediaStorageMode === 'temp_firestore'
                ? mediaStorageMode
                : 'none',
            mediaMimeType: String(doc.mediaMimeType ?? ''),
            mediaSizeBytes: typeof doc.mediaSizeBytes === 'number' ? doc.mediaSizeBytes : 0,
            mediaWidth: typeof doc.mediaWidth === 'number' ? doc.mediaWidth : undefined,
            mediaHeight: typeof doc.mediaHeight === 'number' ? doc.mediaHeight : undefined,
            mediaDurationMs: typeof doc.mediaDurationMs === 'number' ? doc.mediaDurationMs : undefined,
            hasAudio: doc.hasAudio === true,
            audioTitle: typeof doc.audioTitle === 'string' ? doc.audioTitle : '',
            audioMimeType: typeof doc.audioMimeType === 'string' ? doc.audioMimeType : '',
            audioDurationMs: typeof doc.audioDurationMs === 'number' ? doc.audioDurationMs : 0,
            thumbnailDataUrl:
              typeof mediaDoc?.thumbnailDataUrl === 'string'
                ? mediaDoc.thumbnailDataUrl
                : typeof mediaDoc?.inlineMediaDataUrl === 'string' &&
                    doc.contentType === 'photo'
                  ? mediaDoc.inlineMediaDataUrl
                  : '',
            audienceType:
              doc.audienceType === 'communities' || doc.audienceType === 'custom'
                ? doc.audienceType
                : 'public',
            audienceCommunityIds,
            audienceCommunityNames,
            audienceUserCount: Array.isArray(doc.audienceUserIds) ? doc.audienceUserIds.length : 0,
            publishedAtMs,
            expiresAtMs,
            viewedByCaller: isOwner ? true : Boolean(viewerDoc),
            callerReaction:
              typeof reactionDoc?.emoji === 'string' ? reactionDoc.emoji : null,
            reactionCount: typeof doc.reactionCount === 'number' ? doc.reactionCount : 0,
            viewerCount: isOwner && typeof doc.viewerCount === 'number' ? doc.viewerCount : null,
            canReply: replyPerms.canReply,
            replyRoute: replyPerms.replyRoute,
            replyDisabledReason: replyPerms.replyDisabledReason,
            isOwner,
          };
        })
      )
    ).filter((item): item is NonNullable<typeof item> => item !== null);

    // Group active Moments by author into stacks
    const stackMap = new Map<
      string,
      {
        ownerUid: string;
        owner: ReturnType<typeof resolveMomentOwnerSummary>;
        isOwnStack: boolean;
        hasUnseen: boolean;
        latestPublishedAtMs: number;
        moments: typeof hydratedItems;
      }
    >();

    for (const item of hydratedItems) {
      const existing = stackMap.get(item.ownerUid);
      if (!existing) {
        stackMap.set(item.ownerUid, {
          ownerUid: item.ownerUid,
          owner: item.owner,
          isOwnStack: item.isOwner,
          hasUnseen: !item.isOwner && !item.viewedByCaller,
          latestPublishedAtMs: item.publishedAtMs,
          moments: [item],
        });
      } else {
        existing.moments.push(item);
        if (!item.isOwner && !item.viewedByCaller) {
          existing.hasUnseen = true;
        }
        if (item.publishedAtMs > existing.latestPublishedAtMs) {
          existing.latestPublishedAtMs = item.publishedAtMs;
        }
      }
    }

    const stacks = Array.from(stackMap.values()).map((stack) => {
      stack.moments.sort((a, b) => a.publishedAtMs - b.publishedAtMs);
      return stack;
    });

    stacks.sort((a, b) => {
      if (a.isOwnStack !== b.isOwnStack) return a.isOwnStack ? -1 : 1;
      if (a.hasUnseen !== b.hasUnseen) return a.hasUnseen ? -1 : 1;
      return b.latestPublishedAtMs - a.latestPublishedAtMs;
    });

    res.status(200).json({
      stacks,
      cleanupSummary: { purgedCount },
      serverNowMs: nowMs,
    });
  } catch (err) {
    if (err instanceof Error && err.message === 'ACCOUNT_INACTIVE') {
      res.status(403).json({ error: 'Complete active account onboarding before viewing Moments.' });
      return;
    }
    console.error('momentsFeedHandler error:', err);
    res.status(500).json({ error: 'Unable to load Moments right now.' });
  }
}

export async function createMomentHandler(req: AuthenticatedRequest, res: Response): Promise<void> {
  const caller = req.caller;
  if (!caller) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }

  const parsed = momentCreateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid Moment payload.' });
    return;
  }

  const data = parsed.data;
  const trimmedText = data.textContent.trim();
  const trimmedCaption = data.caption.trim();

  if (data.contentType === 'text' && trimmedText.length === 0) {
    res.status(400).json({ error: 'Enter text before publishing a Text Moment.' });
    return;
  }
  if (data.contentType !== 'text') {
    if (data.mediaStorageMode === 'none' || data.mediaSizeBytes <= 0) {
      res.status(400).json({ error: 'Uploaded media metadata is required for photo or video Moments.' });
      return;
    }
    if (data.contentType === 'photo' && !data.mediaMimeType.startsWith('image/')) {
      res.status(400).json({ error: 'Photo Moments must have a valid image MIME type.' });
      return;
    }
    if (data.contentType === 'video' && !data.mediaMimeType.startsWith('video/')) {
      res.status(400).json({ error: 'Video Moments must have a valid video MIME type.' });
      return;
    }
  }

  try {
    const callerDoc = await ensureCallerActiveDoc(caller.uid, caller.idToken);

    let verifiedCommunityIds: string[] = [];
    if (data.audienceType === 'communities') {
      const uniqueIds = Array.from(new Set(data.audienceCommunityIds)).slice(0, 10);
      if (uniqueIds.length === 0) {
        res.status(400).json({ error: 'Select at least one community for this audience.' });
        return;
      }
      const memberships = await Promise.all(
        uniqueIds.map((cid) =>
          firestoreGetDoc(`communities/${cid}/members/${caller.uid}`, caller.idToken).catch(
            () => null
          )
        )
      );
      for (let i = 0; i < uniqueIds.length; i++) {
        if (!memberships[i]) {
          res.status(403).json({ error: 'You can only publish Moments to communities you belong to.' });
          return;
        }
      }
      verifiedCommunityIds = uniqueIds;
    }

    let verifiedUserIds: string[] = [];
    if (data.audienceType === 'custom') {
      const uniqueUsers = Array.from(new Set(data.audienceUserIds))
        .filter((uid) => uid !== caller.uid)
        .slice(0, 50);
      if (uniqueUsers.length === 0) {
        res.status(400).json({ error: 'Select at least one valid recipient for a Custom audience.' });
        return;
      }

      const checked = await Promise.all(
        uniqueUsers.map(async (targetUid) => {
          const [targetDoc, b1, b2] = await Promise.all([
            firestoreGetDoc(`users/${targetUid}`, caller.idToken).catch(() => null),
            firestoreGetDoc(`blocks/${caller.uid}_${targetUid}`, caller.idToken).catch(() => null),
            firestoreGetDoc(`blocks/${targetUid}_${caller.uid}`, caller.idToken).catch(() => null),
          ]);
          if (!targetDoc || targetDoc.accountStatus !== 'active' || b1 || b2) {
            return null;
          }
          return targetUid;
        })
      );

      verifiedUserIds = checked.filter((u): u is string => Boolean(u));
      if (verifiedUserIds.length === 0) {
        res.status(400).json({
          error: 'Selected recipients are unavailable or blocked.',
        });
        return;
      }
    }

    // Trusted server-side publication time & exact 24-hour expiration timestamp
    const publishedAtMs = Date.now();
    const publishedAtDate = new Date(publishedAtMs);
    const expiresAtDate = computeMomentExpiryDate(publishedAtMs);
    const expiresAtMs = expiresAtDate.getTime();

    const wantsTextAudio = data.contentType === 'text' && data.hasAudio === true && data.mediaStorageMode === 'temp_firestore';
    const momentPayload: Record<string, unknown> = {
      id: data.momentId,
      ownerUid: caller.uid,
      contentType: data.contentType,
      textContent: data.contentType === 'text' ? trimmedText : '',
      textTheme: data.textTheme,
      caption: trimmedCaption,
      mediaPath: data.contentType === 'text' && !wantsTextAudio ? '' : data.mediaPath,
      thumbnailPath: data.contentType === 'text' ? '' : data.thumbnailPath,
      mediaStorageMode: data.contentType === 'text' && !wantsTextAudio ? 'none' : data.mediaStorageMode,
      mediaMimeType: data.contentType === 'text' && !wantsTextAudio ? '' : data.mediaMimeType,
      mediaSizeBytes: data.contentType === 'text' && !wantsTextAudio ? 0 : data.mediaSizeBytes,
      chunkCount: data.contentType === 'text' ? 0 : data.chunkCount,
      audienceType: data.audienceType,
      audienceCommunityIds: verifiedCommunityIds,
      audienceUserIds: verifiedUserIds,
      viewerCount: 0,
      reactionCount: 0,
      status: 'active',
      publishedAt: publishedAtDate,
      expiresAt: expiresAtDate,
      createdAt: SERVER_TIMESTAMP,
      updatedAt: SERVER_TIMESTAMP,
    };

    if (data.hasAudio) {
      momentPayload.hasAudio = true;
      momentPayload.audioTitle = (data.audioTitle ?? '').trim().slice(0, 80);
      momentPayload.audioMimeType = (data.audioMimeType ?? 'audio/webm').trim().slice(0, 80);
      momentPayload.audioDurationMs = Math.min(60_000, Math.max(0, Math.round(data.audioDurationMs ?? 0)));
    }

    if (typeof data.mediaWidth === 'number') {
      momentPayload.mediaWidth = data.mediaWidth;
    }
    if (typeof data.mediaHeight === 'number') {
      momentPayload.mediaHeight = data.mediaHeight;
    }
    if (typeof data.mediaDurationMs === 'number') {
      momentPayload.mediaDurationMs = data.mediaDurationMs;
    }

    const writeOps: FirestoreBatchOp[] = [
      {
        type: 'set',
        docPath: `moments/${data.momentId}`,
        data: momentPayload,
      },
    ];

    for (const cid of verifiedCommunityIds) {
      writeOps.push({
        type: 'set',
        docPath: `communities/${cid}/momentRefs/${data.momentId}`,
        data: {
          momentId: data.momentId,
          communityId: cid,
          ownerUid: caller.uid,
          publishedAt: publishedAtDate,
          expiresAt: expiresAtDate,
        },
      });
    }

    // Restrained optional audience notifications (Custom / small community members, non-blocked)
    if (data.notifyAudience) {
      const notifyRecipients = new Set<string>(verifiedUserIds);
      if (verifiedCommunityIds.length > 0 && notifyRecipients.size < 20) {
        const firstCid = verifiedCommunityIds[0];
        const members = await firestoreRunQuery(
          {
            from: [{ collectionId: 'members' }],
            limit: 20,
          },
          caller.idToken,
          `communities/${firstCid}`
        ).catch(() => []);
        for (const m of members) {
          const uid = String(m.uid ?? m._id ?? '');
          if (uid && uid !== caller.uid) {
            notifyRecipients.add(uid);
          }
        }
      }

      const displayName = String(callerDoc.displayName ?? 'Someone');
      const kindLabel =
        data.contentType === 'photo'
          ? 'shared a photo Moment'
          : data.contentType === 'video'
            ? 'shared a video Moment'
            : 'shared a Moment';

      for (const recipientUid of Array.from(notifyRecipients).slice(0, 20)) {
        const [b1, b2] = await Promise.all([
          firestoreGetDoc(`blocks/${caller.uid}_${recipientUid}`, caller.idToken).catch(() => null),
          firestoreGetDoc(`blocks/${recipientUid}_${caller.uid}`, caller.idToken).catch(() => null),
        ]);
        if (b1 || b2) continue;

        const notifId = `moment_${crypto.randomUUID().replace(/-/g, '').slice(0, 20)}`;
        writeOps.push({
          type: 'set',
          docPath: `users/${recipientUid}/notifications/${notifId}`,
          data: {
            id: notifId,
            recipientUid,
            senderUid: caller.uid,
            type: 'moment',
            title: `${displayName} posted a Moment`,
            body: `${displayName} ${kindLabel} (available for 24 hours).`,
            conversationId: '',
            referenceId: data.momentId,
            read: false,
            createdAt: SERVER_TIMESTAMP,
          },
        });
      }
    }

    await firestoreCommitWrites(writeOps, caller.idToken);

    res.status(201).json({
      id: data.momentId,
      publishedAtMs,
      expiresAtMs,
      lifetimeMs: expiresAtMs - publishedAtMs,
    });
  } catch (err) {
    if (err instanceof Error && err.message === 'ACCOUNT_INACTIVE') {
      res.status(403).json({ error: 'Active account required to publish Moments.' });
      return;
    }
    console.error('createMomentHandler error:', err);
    res.status(500).json({ error: 'Unable to publish Moment.' });
  }
}

export async function getMomentHandler(req: AuthenticatedRequest, res: Response): Promise<void> {
  const caller = req.caller;
  if (!caller) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }

  const parsedId = idSchema.safeParse(req.params.momentId);
  if (!parsedId.success) {
    res.status(400).json({ error: 'Invalid Moment identifier.' });
    return;
  }

  try {
    await ensureCallerActiveDoc(caller.uid, caller.idToken);
    const momentId = parsedId.data;
    const momentDoc = await firestoreGetDoc(`moments/${momentId}`, caller.idToken);

    if (!momentDoc) {
      res.status(404).json({ error: 'This Moment is no longer available.' });
      return;
    }

    const nowMs = Date.now();
    if (isMomentExpired(momentDoc, nowMs)) {
      if (momentDoc.ownerUid === caller.uid) {
        await cleanupExpiredMomentForCaller(momentDoc, caller).catch(() => null);
      }
      res.status(410).json({ error: 'This Moment has expired after 24 hours.' });
      return;
    }

    const auth = await authorizeMomentAccess(momentDoc, caller, { nowMs });
    if (!auth.allowed) {
      res.status(403).json({ error: 'You no longer have permission to view this Moment.' });
      return;
    }

    res.status(200).json({
      id: momentId,
      ownerUid: String(momentDoc.ownerUid ?? ''),
      status: String(momentDoc.status ?? 'active'),
      publishedAtMs: parseTimestampMs(momentDoc.publishedAt),
      expiresAtMs: parseTimestampMs(momentDoc.expiresAt),
    });
  } catch (err) {
    if (err instanceof Error && err.message === 'ACCOUNT_INACTIVE') {
      res.status(403).json({ error: 'Active account required.' });
      return;
    }
    console.error('getMomentHandler error:', err);
    res.status(500).json({ error: 'Unable to verify Moment availability.' });
  }
}

export async function getMomentMediaHandler(
  req: AuthenticatedRequest,
  res: Response
): Promise<void> {
  const caller = req.caller;
  if (!caller) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }

  const parsedId = idSchema.safeParse(req.params.momentId);
  if (!parsedId.success) {
    res.status(400).json({ error: 'Invalid Moment identifier.' });
    return;
  }

  try {
    await ensureCallerActiveDoc(caller.uid, caller.idToken);
    const momentId = parsedId.data;
    const momentDoc = await firestoreGetDoc(`moments/${momentId}`, caller.idToken);

    if (!momentDoc) {
      res.status(404).json({ error: 'This Moment has been deleted or is unavailable.' });
      return;
    }

    const nowMs = Date.now();
    if (isMomentExpired(momentDoc, nowMs)) {
      if (momentDoc.ownerUid === caller.uid) {
        await cleanupExpiredMomentForCaller(momentDoc, caller).catch(() => null);
      }
      res.status(410).json({ error: 'This Moment has expired and its media is no longer accessible.' });
      return;
    }

    const auth = await authorizeMomentAccess(momentDoc, caller, { nowMs });
    if (!auth.allowed) {
      res.status(403).json({ error: 'You are not authorized to access this Moment media.' });
      return;
    }

    const mediaDoc = await firestoreGetDoc(`momentMedia/${momentId}`, caller.idToken);
    if (!mediaDoc) {
      res.status(404).json({ error: 'Temporary Moment media could not be found.' });
      return;
    }

    const mimeType = String(mediaDoc.mimeType ?? momentDoc.mediaMimeType ?? 'application/octet-stream');
    const storageMode = String(mediaDoc.mediaStorageMode ?? 'temp_firestore');
    const chunkCount = typeof mediaDoc.chunkCount === 'number' ? mediaDoc.chunkCount : 0;

    let resolvedDataUrl =
      typeof mediaDoc.inlineMediaDataUrl === 'string' ? mediaDoc.inlineMediaDataUrl : '';

    if (!resolvedDataUrl && chunkCount > 0) {
      const chunkRows = await firestoreRunQuery(
        {
          from: [{ collectionId: 'chunks' }],
          limit: 15,
        },
        caller.idToken,
        `momentMedia/${momentId}`
      );
      chunkRows.sort((a, b) => Number(a.index ?? 0) - Number(b.index ?? 0));
      const base64Body = chunkRows
        .map((c) => (typeof c.dataBase64 === 'string' ? c.dataBase64 : ''))
        .join('');
      if (base64Body) {
        resolvedDataUrl = `data:${mimeType};base64,${base64Body}`;
      }
    }

    res.status(200).json({
      momentId,
      mediaStorageMode: storageMode,
      mimeType,
      sizeBytes: typeof mediaDoc.sizeBytes === 'number' ? mediaDoc.sizeBytes : 0,
      dataUrl: resolvedDataUrl,
      audioDataUrl: typeof mediaDoc.audioDataUrl === 'string' ? mediaDoc.audioDataUrl : '',
      storageDownloadUrl:
        typeof mediaDoc.storageDownloadUrl === 'string' ? mediaDoc.storageDownloadUrl : '',
      thumbnailDataUrl:
        typeof mediaDoc.thumbnailDataUrl === 'string' ? mediaDoc.thumbnailDataUrl : '',
      expiresAtMs: parseTimestampMs(momentDoc.expiresAt),
    });
  } catch (err) {
    if (err instanceof Error && err.message === 'ACCOUNT_INACTIVE') {
      res.status(403).json({ error: 'Active account required.' });
      return;
    }
    console.error('getMomentMediaHandler error:', err);
    res.status(500).json({ error: 'Unable to load Moment media.' });
  }
}

export async function recordMomentViewHandler(
  req: AuthenticatedRequest,
  res: Response
): Promise<void> {
  const caller = req.caller;
  if (!caller) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }

  const parsedId = idSchema.safeParse(req.params.momentId);
  if (!parsedId.success) {
    res.status(400).json({ error: 'Invalid Moment identifier.' });
    return;
  }

  try {
    await ensureCallerActiveDoc(caller.uid, caller.idToken);
    const momentId = parsedId.data;
    const momentDoc = await firestoreGetDoc(`moments/${momentId}`, caller.idToken);

    if (!momentDoc) {
      res.status(404).json({ error: 'Moment not found.' });
      return;
    }

    const nowMs = Date.now();
    if (isMomentExpired(momentDoc, nowMs)) {
      res.status(410).json({ error: 'This Moment has expired.' });
      return;
    }

    const ownerUid = String(momentDoc.ownerUid ?? '');
    const currentViewerCount =
      typeof momentDoc.viewerCount === 'number' ? momentDoc.viewerCount : 0;

    if (ownerUid === caller.uid) {
      res.status(200).json({
        recorded: false,
        alreadyViewed: true,
        viewerCount: currentViewerCount,
      });
      return;
    }

    const auth = await authorizeMomentAccess(momentDoc, caller, { nowMs });
    if (!auth.allowed) {
      res.status(403).json({ error: 'You are not permitted to view this Moment.' });
      return;
    }

    const existingView = await firestoreGetDoc(
      `moments/${momentId}/viewers/${caller.uid}`,
      caller.idToken
    ).catch(() => null);
    if (existingView) {
      res.status(200).json({
        recorded: false,
        alreadyViewed: true,
        viewerCount: null,
      });
      return;
    }

    const expiresAtMs = parseTimestampMs(momentDoc.expiresAt);
    try {
      await firestoreCommitWrites(
        [
          {
            type: 'set',
            docPath: `moments/${momentId}/viewers/${caller.uid}`,
            data: {
              momentId,
              ownerUid,
              viewerUid: caller.uid,
              viewedAt: SERVER_TIMESTAMP,
              expiresAt: new Date(expiresAtMs),
            },
          },
          {
            type: 'update',
            docPath: `moments/${momentId}`,
            data: {
              viewerCount: currentViewerCount + 1,
              updatedAt: SERVER_TIMESTAMP,
            },
          },
        ],
        caller.idToken
      );

      res.status(200).json({ recorded: true, alreadyViewed: false });
    } catch {
      // Handle race condition cleanly if concurrent request already created the viewer doc
      const recheck = await firestoreGetDoc(
        `moments/${momentId}/viewers/${caller.uid}`,
        caller.idToken
      ).catch(() => null);
      if (recheck) {
        res.status(200).json({ recorded: false, alreadyViewed: true });
        return;
      }
      throw new Error('VIEW_COMMIT_FAILED');
    }
  } catch (err) {
    if (err instanceof Error && err.message === 'ACCOUNT_INACTIVE') {
      res.status(403).json({ error: 'Active account required.' });
      return;
    }
    console.error('recordMomentViewHandler error:', err);
    res.status(500).json({ error: 'Unable to record Moment view.' });
  }
}

export async function getMomentViewersHandler(
  req: AuthenticatedRequest,
  res: Response
): Promise<void> {
  const caller = req.caller;
  if (!caller) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }

  const parsedId = idSchema.safeParse(req.params.momentId);
  if (!parsedId.success) {
    res.status(400).json({ error: 'Invalid Moment identifier.' });
    return;
  }

  try {
    await ensureCallerActiveDoc(caller.uid, caller.idToken);
    const momentId = parsedId.data;
    const momentDoc = await firestoreGetDoc(`moments/${momentId}`, caller.idToken);

    if (!momentDoc) {
      res.status(404).json({ error: 'Moment not found.' });
      return;
    }

    if (momentDoc.ownerUid !== caller.uid) {
      res.status(403).json({ error: 'Only the Moment author can view the viewer list.' });
      return;
    }

    const nowMs = Date.now();
    if (isMomentExpired(momentDoc, nowMs)) {
      await cleanupExpiredMomentForCaller(momentDoc, caller).catch(() => null);
      res.status(410).json({
        error: 'This Moment has expired and its temporary viewer list has been purged.',
      });
      return;
    }

    const [viewerRows, reactionRows, blockedByCaller] = await Promise.all([
      firestoreRunQuery(
        { from: [{ collectionId: 'viewers' }], limit: 200 },
        caller.idToken,
        `moments/${momentId}`
      ),
      firestoreRunQuery(
        { from: [{ collectionId: 'reactions' }], limit: 200 },
        caller.idToken,
        `moments/${momentId}`
      ).catch(() => []),
      getCallerBlockedSet(caller.uid, caller.idToken),
    ]);

    const reactionByUid = new Map<string, string>();
    for (const r of reactionRows) {
      const uid = String(r.viewerUid ?? r._id ?? '');
      if (uid && typeof r.emoji === 'string') {
        reactionByUid.set(uid, r.emoji);
      }
    }

    const viewers = (
      await Promise.all(
        viewerRows.map(async (row) => {
          const viewerUid = String(row.viewerUid ?? row._id ?? '');
          if (!viewerUid || blockedByCaller.has(viewerUid)) return null;
          const [userDoc, reciprocalBlock] = await Promise.all([
            firestoreGetDoc(`users/${viewerUid}`, caller.idToken).catch(() => null),
            firestoreGetDoc(`blocks/${viewerUid}_${caller.uid}`, caller.idToken).catch(() => null),
          ]);
          if (reciprocalBlock) return null;

          return {
            viewerUid,
            username: String(userDoc?.username ?? 'member'),
            displayName: String(userDoc?.displayName ?? 'RIVEN Member'),
            avatarUrl: String(userDoc?.avatarUrl ?? ''),
            viewedAtMs: parseTimestampMs(row.viewedAt),
            reactionEmoji: reactionByUid.get(viewerUid) ?? null,
          };
        })
      )
    )
      .filter((entry): entry is NonNullable<typeof entry> => entry !== null)
      .sort((a, b) => b.viewedAtMs - a.viewedAtMs);

    res.status(200).json({
      momentId,
      viewerCount: typeof momentDoc.viewerCount === 'number' ? momentDoc.viewerCount : viewers.length,
      viewers,
      expiresAtMs: parseTimestampMs(momentDoc.expiresAt),
    });
  } catch (err) {
    if (err instanceof Error && err.message === 'ACCOUNT_INACTIVE') {
      res.status(403).json({ error: 'Active account required.' });
      return;
    }
    console.error('getMomentViewersHandler error:', err);
    res.status(500).json({ error: 'Unable to load Moment viewers.' });
  }
}

export async function reactMomentHandler(req: AuthenticatedRequest, res: Response): Promise<void> {
  const caller = req.caller;
  if (!caller) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }

  const parsedId = idSchema.safeParse(req.params.momentId);
  const parsedBody = momentReactSchema.safeParse(req.body);
  if (!parsedId.success || !parsedBody.success) {
    res.status(400).json({ error: 'Invalid reaction request.' });
    return;
  }

  try {
    await ensureCallerActiveDoc(caller.uid, caller.idToken);
    const momentId = parsedId.data;
    const momentDoc = await firestoreGetDoc(`moments/${momentId}`, caller.idToken);

    if (!momentDoc) {
      res.status(404).json({ error: 'Moment not found.' });
      return;
    }

    const nowMs = Date.now();
    if (isMomentExpired(momentDoc, nowMs)) {
      res.status(410).json({ error: 'This Moment has expired.' });
      return;
    }

    const auth = await authorizeMomentAccess(momentDoc, caller, { nowMs });
    if (!auth.allowed) {
      res.status(403).json({ error: 'You cannot react to this Moment.' });
      return;
    }

    const ownerUid = String(momentDoc.ownerUid ?? '');
    const expiresAtMs = parseTimestampMs(momentDoc.expiresAt);
    const currentCount = typeof momentDoc.reactionCount === 'number' ? momentDoc.reactionCount : 0;
    const existingReaction = await firestoreGetDoc(
      `moments/${momentId}/reactions/${caller.uid}`,
      caller.idToken
    ).catch(() => null);

    const emoji = parsedBody.data.emoji;
    const ops: FirestoreBatchOp[] = [];
    let nextCount = currentCount;

    if (emoji === null) {
      if (existingReaction) {
        ops.push({ type: 'delete', docPath: `moments/${momentId}/reactions/${caller.uid}` });
        nextCount = Math.max(0, currentCount - 1);
      }
    } else if (existingReaction) {
      ops.push({
        type: 'update',
        docPath: `moments/${momentId}/reactions/${caller.uid}`,
        data: {
          emoji,
          updatedAt: SERVER_TIMESTAMP,
        },
      });
    } else {
      ops.push({
        type: 'set',
        docPath: `moments/${momentId}/reactions/${caller.uid}`,
        data: {
          momentId,
          ownerUid,
          viewerUid: caller.uid,
          emoji,
          updatedAt: SERVER_TIMESTAMP,
          expiresAt: new Date(expiresAtMs),
        },
      });
      nextCount = currentCount + 1;
    }

    if (ops.length > 0) {
      ops.push({
        type: 'update',
        docPath: `moments/${momentId}`,
        data: {
          reactionCount: nextCount,
          updatedAt: SERVER_TIMESTAMP,
        },
      });
      await firestoreCommitWrites(ops, caller.idToken);
    }

    res.status(200).json({ emoji, reactionCount: nextCount });
  } catch (err) {
    if (err instanceof Error && err.message === 'ACCOUNT_INACTIVE') {
      res.status(403).json({ error: 'Active account required.' });
      return;
    }
    console.error('reactMomentHandler error:', err);
    res.status(500).json({ error: 'Unable to update reaction.' });
  }
}

export async function deleteMomentHandler(req: AuthenticatedRequest, res: Response): Promise<void> {
  const caller = req.caller;
  if (!caller) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }

  const parsedId = idSchema.safeParse(req.params.momentId);
  if (!parsedId.success) {
    res.status(400).json({ error: 'Invalid Moment identifier.' });
    return;
  }

  try {
    await ensureCallerActiveDoc(caller.uid, caller.idToken);
    const momentId = parsedId.data;
    const momentDoc = await firestoreGetDoc(`moments/${momentId}`, caller.idToken);

    if (!momentDoc) {
      res.status(404).json({ error: 'Moment not found or already deleted.' });
      return;
    }

    if (momentDoc.ownerUid !== caller.uid) {
      res.status(403).json({ error: 'Only the Moment author can delete this Moment.' });
      return;
    }

    const result = await cleanupExpiredMomentForCaller(momentDoc, caller);
    res.status(200).json({ deleted: true, cleanup: result });
  } catch (err) {
    if (err instanceof Error && err.message === 'ACCOUNT_INACTIVE') {
      res.status(403).json({ error: 'Active account required.' });
      return;
    }
    console.error('deleteMomentHandler error:', err);
    res.status(500).json({ error: 'Unable to delete Moment.' });
  }
}

export async function cleanupMomentsHandler(
  req: AuthenticatedRequest,
  res: Response
): Promise<void> {
  const caller = req.caller;
  if (!caller) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }

  try {
    await ensureCallerActiveDoc(caller.uid, caller.idToken);
    const results = await sweepExpiredMomentsForCaller(caller);
    const jobs = await getMomentCleanupJobsForCaller(caller);
    res.status(200).json({ results, jobs });
  } catch (err) {
    if (err instanceof Error && err.message === 'ACCOUNT_INACTIVE') {
      res.status(403).json({ error: 'Active account required.' });
      return;
    }
    console.error('cleanupMomentsHandler error:', err);
    res.status(500).json({ error: 'Unable to run Moment cleanup.' });
  }
}

export async function cleanupStatusHandler(
  req: AuthenticatedRequest,
  res: Response
): Promise<void> {
  const caller = req.caller;
  if (!caller) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }

  try {
    await ensureCallerActiveDoc(caller.uid, caller.idToken);
    const jobs = await getMomentCleanupJobsForCaller(caller);
    res.status(200).json({ jobs });
  } catch (err) {
    if (err instanceof Error && err.message === 'ACCOUNT_INACTIVE') {
      res.status(403).json({ error: 'Active account required.' });
      return;
    }
    console.error('cleanupStatusHandler error:', err);
    res.status(500).json({ error: 'Unable to load Moment cleanup status.' });
  }
}
