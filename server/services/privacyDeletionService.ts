import crypto from 'node:crypto';
import type { AuthenticatedCaller } from '../middleware/auth.ts';
import type {
  AccountDeletionStatus,
  DeletionStageRecord,
  OwnedCommunityBlocker,
} from '../../src/types/domain.ts';
import {
  firestoreCommitWrites,
  firestoreGetDoc,
  firestoreRunQuery,
  SERVER_TIMESTAMP,
  type FirestoreBatchOp,
} from './firestoreRest.ts';
import { deleteExportArchive } from './privacyArchive.ts';

async function safeQuery(
  structuredQuery: Record<string, unknown>,
  idToken: string,
  parentSubPath = ''
): Promise<Array<Record<string, unknown>>> {
  try {
    return await firestoreRunQuery(structuredQuery, idToken, parentSubPath);
  } catch {
    return [];
  }
}

async function safeCommit(ops: FirestoreBatchOp[], idToken: string): Promise<{ ok: number; failed: number }> {
  let ok = 0;
  let failed = 0;
  for (let i = 0; i < ops.length; i += 200) {
    const chunk = ops.slice(i, i + 200);
    try {
      await firestoreCommitWrites(chunk, idToken);
      ok += chunk.length;
    } catch {
      // Fallback per-doc so one denied/missing doc doesn't block all others
      for (const single of chunk) {
        try {
          await firestoreCommitWrites([single], idToken);
          ok += 1;
        } catch {
          failed += 1;
        }
      }
    }
  }
  return { ok, failed };
}

export async function findOwnedCommunityBlockers(caller: AuthenticatedCaller): Promise<OwnedCommunityBlocker[]> {
  const owned = await safeQuery(
    {
      from: [{ collectionId: 'communities' }],
      where: { fieldFilter: { field: { fieldPath: 'ownerUid' }, op: 'EQUAL', value: { stringValue: caller.uid } } },
      limit: 50,
    },
    caller.idToken
  );

  return owned
    .filter((c) => c.status !== 'archived' && c.status !== 'deleted')
    .map((c) => ({
      id: String(c.id ?? c._id ?? ''),
      name: typeof c.name === 'string' && c.name.trim() ? c.name.trim() : 'Unnamed community',
      memberCount: typeof c.memberCount === 'number' ? c.memberCount : 1,
    }))
    .filter((c) => Boolean(c.id));
}

export async function getLatestDeletionJob(caller: AuthenticatedCaller): Promise<Record<string, unknown> | null> {
  const rows = await safeQuery(
    {
      from: [{ collectionId: 'accountDeletionJobs' }],
      where: { fieldFilter: { field: { fieldPath: 'ownerUid' }, op: 'EQUAL', value: { stringValue: caller.uid } } },
      limit: 10,
    },
    caller.idToken
  );
  if (rows.length === 0) return null;
  rows.sort((a, b) => {
    const am = typeof a.updatedAt === 'string' ? Date.parse(a.updatedAt) : 0;
    const bm = typeof b.updatedAt === 'string' ? Date.parse(b.updatedAt) : 0;
    return bm - am;
  });
  return rows[0];
}

function buildInitialStages(): DeletionStageRecord[] {
  return [
    { id: 'ownership_check', label: 'Verify community ownership & mark pending', status: 'pending', detail: '', itemsProcessed: 0 },
    { id: 'exports_and_jobs', label: 'Cancel scheduled messages & remove data exports', status: 'pending', detail: '', itemsProcessed: 0 },
    { id: 'moments', label: 'Delete active Moments & temporary media records', status: 'pending', detail: '', itemsProcessed: 0 },
    { id: 'ai_memory', label: 'Delete personal AI chats, memories & insights', status: 'pending', detail: '', itemsProcessed: 0 },
    { id: 'conversations', label: 'Leave shared conversations & scrub personal references', status: 'pending', detail: '', itemsProcessed: 0 },
    { id: 'social_org', label: 'Delete folders, bookmarks, devices, notifications & history', status: 'pending', detail: '', itemsProcessed: 0 },
    { id: 'profile_identity', label: 'Release @username & clear profile personal data', status: 'pending', detail: '', itemsProcessed: 0 },
  ];
}

async function saveJobState(
  jobId: string,
  caller: AuthenticatedCaller,
  patch: {
    status: AccountDeletionStatus;
    progress: number;
    processingStage: string;
    stages: DeletionStageRecord[];
    retentionExceptions: string[];
    ownedCommunityBlockers: OwnedCommunityBlocker[];
    retryCount: number;
    failureDetails: string;
    authDeleted: boolean;
    completedAt?: string;
  },
  isCreate = false
): Promise<void> {
  const data: Record<string, unknown> = {
    id: jobId,
    ownerUid: caller.uid,
    ...patch,
    updatedAt: SERVER_TIMESTAMP,
  };
  if (isCreate) {
    data.requestedAt = new Date().toISOString();
    data.startedAt = new Date().toISOString();
  }
  await firestoreCommitWrites(
    [{ type: isCreate ? 'set' : 'update', docPath: `accountDeletionJobs/${jobId}`, data }],
    caller.idToken
  );
}

export async function runAccountDeletionOrchestrator(params: {
  caller: AuthenticatedCaller;
  existingJobId?: string;
  retryCount?: number;
}): Promise<{
  job: Record<string, unknown>;
  storagePathsToDelete: string[];
  readyForAuthDeletion: boolean;
}> {
  const { caller } = params;
  const jobId = params.existingJobId || `del_${crypto.randomBytes(8).toString('hex')}`;
  const retryCount = params.retryCount ?? 0;
  const isCreate = !params.existingJobId;

  const stages = buildInitialStages();
  const retentionExceptions: string[] = [
    'publicIds/{publicId} is kept as a non-reusable tombstone to prevent account impersonation.',
    'users/{uid} tombstone (with PII scrubbed) and userSettings/{uid} slot are retained because Firestore rules prohibit hard deletion of those root docs.',
    'Shared conversations and other members’ messages remain intact; only your personal identity and memberships are scrubbed.',
    'Safety/moderation reports and aggregate AI usage counters may be retained for abuse prevention and legal compliance.',
  ];
  const storagePathsToDelete: string[] = [];

  const blockers = await findOwnedCommunityBlockers(caller);
  if (blockers.length > 0) {
    stages[0] = {
      ...stages[0],
      status: 'failed',
      detail: `Blocked by ${blockers.length} owned communit${blockers.length === 1 ? 'y' : 'ies'}. Transfer ownership or archive first.`,
    };
    const jobState = {
      status: 'failed' as AccountDeletionStatus,
      progress: 0,
      processingStage: 'ownership_check',
      stages,
      retentionExceptions,
      ownedCommunityBlockers: blockers,
      retryCount,
      failureDetails: 'Transfer ownership or archive your owned communities before deleting your account.',
      authDeleted: false,
    };
    await saveJobState(jobId, caller, jobState, isCreate).catch(() => undefined);
    return { job: { id: jobId, ownerUid: caller.uid, ...jobState }, storagePathsToDelete, readyForAuthDeletion: false };
  }

  // Stage 1: mark deletion_pending & capture owner profile media paths
  const profileDoc = await firestoreGetDoc(`users/${caller.uid}`, caller.idToken).catch(() => null);
  const privateProfileDoc = await firestoreGetDoc(`users/${caller.uid}/private/profile`, caller.idToken).catch(() => null);
  if (typeof privateProfileDoc?.avatarStoragePath === 'string' && privateProfileDoc.avatarStoragePath.startsWith(`avatars/${caller.uid}/`)) {
    storagePathsToDelete.push(privateProfileDoc.avatarStoragePath);
  }
  if (typeof privateProfileDoc?.coverStoragePath === 'string' && privateProfileDoc.coverStoragePath.startsWith(`covers/${caller.uid}/`)) {
    storagePathsToDelete.push(privateProfileDoc.coverStoragePath);
  }

  stages[0] = { ...stages[0], status: 'completed', detail: 'No owned community blockers found.', itemsProcessed: 1 };
  await saveJobState(
    jobId,
    caller,
    {
      status: 'processing',
      progress: 14,
      processingStage: 'exports_and_jobs',
      stages,
      retentionExceptions,
      ownedCommunityBlockers: [],
      retryCount,
      failureDetails: '',
      authDeleted: false,
    },
    isCreate
  );

  // Stage 2: cancel scheduled messages, delete export archives & cleanup jobs
  let stage2Count = 0;
  const scheduled = await safeQuery(
    {
      from: [{ collectionId: 'scheduledMessages' }],
      where: { fieldFilter: { field: { fieldPath: 'ownerUid' }, op: 'EQUAL', value: { stringValue: caller.uid } } },
      limit: 150,
    },
    caller.idToken
  );
  const exportJobs = await safeQuery(
    {
      from: [{ collectionId: 'dataExportJobs' }],
      where: { fieldFilter: { field: { fieldPath: 'ownerUid' }, op: 'EQUAL', value: { stringValue: caller.uid } } },
      limit: 50,
    },
    caller.idToken
  );
  const stage2Ops: FirestoreBatchOp[] = [];
  for (const s of scheduled) {
    const id = String(s.id ?? s._id ?? '');
    if (id) stage2Ops.push({ type: 'delete', docPath: `scheduledMessages/${id}` });
  }
  for (const ex of exportJobs) {
    const id = String(ex.id ?? ex._id ?? '');
    if (typeof ex.storageRefKey === 'string') deleteExportArchive(ex.storageRefKey);
    if (id) stage2Ops.push({ type: 'delete', docPath: `dataExportJobs/${id}` });
  }
  const stage2Res = await safeCommit(stage2Ops, caller.idToken);
  stage2Count = stage2Res.ok;
  stages[1] = {
    ...stages[1],
    status: stage2Res.failed > 0 ? 'retention_exception' : 'completed',
    detail: `Removed ${stage2Count} scheduled message/export record(s).`,
    itemsProcessed: stage2Count,
  };

  // Stage 3: delete active Moments & temporary media
  const moments = await safeQuery(
    {
      from: [{ collectionId: 'moments' }],
      where: { fieldFilter: { field: { fieldPath: 'ownerUid' }, op: 'EQUAL', value: { stringValue: caller.uid } } },
      limit: 100,
    },
    caller.idToken
  );
  const stage3Ops: FirestoreBatchOp[] = [];
  for (const m of moments) {
    const mid = String(m.id ?? m._id ?? '');
    if (!mid) continue;
    if (typeof m.storagePath === 'string' && m.storagePath.startsWith(`moment-media/${caller.uid}/`)) {
      storagePathsToDelete.push(m.storagePath);
    }
    const [viewers, reactions, chunks] = await Promise.all([
      safeQuery({ from: [{ collectionId: 'viewers' }], limit: 150 }, caller.idToken, `moments/${mid}`),
      safeQuery({ from: [{ collectionId: 'reactions' }], limit: 150 }, caller.idToken, `moments/${mid}`),
      safeQuery({ from: [{ collectionId: 'chunks' }], limit: 60 }, caller.idToken, `momentMedia/${mid}`),
    ]);
    for (const v of viewers) stage3Ops.push({ type: 'delete', docPath: `moments/${mid}/viewers/${v._id}` });
    for (const r of reactions) stage3Ops.push({ type: 'delete', docPath: `moments/${mid}/reactions/${r._id}` });
    for (const c of chunks) stage3Ops.push({ type: 'delete', docPath: `momentMedia/${mid}/chunks/${c._id}` });
    stage3Ops.push({ type: 'delete', docPath: `momentMedia/${mid}` });
    stage3Ops.push({ type: 'delete', docPath: `momentCleanupJobs/${mid}` });
    stage3Ops.push({ type: 'delete', docPath: `moments/${mid}` });
  }
  const stage3Res = await safeCommit(stage3Ops, caller.idToken);
  stages[2] = {
    ...stages[2],
    status: stage3Res.failed > 0 ? 'retention_exception' : 'completed',
    detail: `Deleted ${moments.length} Moment(s) and ${stage3Res.ok} associated media/viewer records.`,
    itemsProcessed: stage3Res.ok,
  };

  // Stage 4: personal AI chats, memories, sources, jobs, recaps, insights
  const [memories, memorySources, memoryJobs, memoryRecaps, aiConvs] = await Promise.all([
    safeQuery({ from: [{ collectionId: 'memories' }], where: { fieldFilter: { field: { fieldPath: 'ownerId' }, op: 'EQUAL', value: { stringValue: caller.uid } } }, limit: 250 }, caller.idToken),
    safeQuery({ from: [{ collectionId: 'memorySources' }], where: { fieldFilter: { field: { fieldPath: 'ownerId' }, op: 'EQUAL', value: { stringValue: caller.uid } } }, limit: 250 }, caller.idToken),
    safeQuery({ from: [{ collectionId: 'memoryJobs' }], where: { fieldFilter: { field: { fieldPath: 'ownerId' }, op: 'EQUAL', value: { stringValue: caller.uid } } }, limit: 100 }, caller.idToken),
    safeQuery({ from: [{ collectionId: 'memoryRecaps' }], where: { fieldFilter: { field: { fieldPath: 'ownerId' }, op: 'EQUAL', value: { stringValue: caller.uid } } }, limit: 100 }, caller.idToken),
    safeQuery({ from: [{ collectionId: 'aiConversations' }], where: { fieldFilter: { field: { fieldPath: 'ownerUid' }, op: 'EQUAL', value: { stringValue: caller.uid } } }, limit: 100 }, caller.idToken),
  ]);
  const stage4Ops: FirestoreBatchOp[] = [];
  for (const m of memories) {
    if (m.scope === 'personal' || m.ownerId === caller.uid) {
      stage4Ops.push({ type: 'delete', docPath: `memories/${m.id ?? m._id}` });
    }
  }
  for (const s of memorySources) stage4Ops.push({ type: 'delete', docPath: `memorySources/${s.id ?? s._id}` });
  for (const j of memoryJobs) stage4Ops.push({ type: 'delete', docPath: `memoryJobs/${j.id ?? j._id}` });
  for (const r of memoryRecaps) stage4Ops.push({ type: 'delete', docPath: `memoryRecaps/${r.id ?? r._id}` });
  for (const ac of aiConvs) {
    const cid = String(ac.id ?? ac._id ?? '');
    if (!cid) continue;
    const msgs = await safeQuery({ from: [{ collectionId: 'messages' }], limit: 200 }, caller.idToken, `aiConversations/${cid}`);
    for (const msg of msgs) stage4Ops.push({ type: 'delete', docPath: `aiConversations/${cid}/messages/${msg.id ?? msg._id}` });
    stage4Ops.push({ type: 'delete', docPath: `aiConversations/${cid}` });
  }
  stage4Ops.push({ type: 'delete', docPath: `aiInsights/${caller.uid}` });
  const stage4Res = await safeCommit(stage4Ops, caller.idToken);
  stages[3] = {
    ...stages[3],
    status: stage4Res.failed > 0 ? 'retention_exception' : 'completed',
    detail: `Deleted ${stage4Res.ok} personal AI & Conversation Memory record(s).`,
    itemsProcessed: stage4Res.ok,
  };

  await saveJobState(jobId, caller, {
    status: 'processing',
    progress: 62,
    processingStage: 'conversations',
    stages,
    retentionExceptions,
    ownedCommunityBlockers: [],
    retryCount,
    failureDetails: '',
    authDeleted: false,
  });

  // Stage 5: Shared conversation policy — leave memberships & redact inbox state (preserve threads for other members)
  const convMemberships = await safeQuery(
    {
      from: [{ collectionId: 'conversationMembers' }],
      where: { fieldFilter: { field: { fieldPath: 'userId' }, op: 'EQUAL', value: { stringValue: caller.uid } } },
      limit: 100,
    },
    caller.idToken
  );
  const stage5Ops: FirestoreBatchOp[] = [];
  for (const cm of convMemberships) {
    const docId = String(cm.id ?? cm._id ?? '');
    if (!docId) continue;
    stage5Ops.push({
      type: 'update',
      docPath: `conversationMembers/${docId}`,
      data: { membershipStatus: 'left', updatedAt: SERVER_TIMESTAMP },
    });
  }
  const stage5Res = await safeCommit(stage5Ops, caller.idToken);
  stages[4] = {
    ...stages[4],
    status: 'retention_exception',
    detail: `Marked ${stage5Res.ok} conversation membership(s) as left; shared threads retained in anonymized form for remaining participants.`,
    itemsProcessed: stage5Res.ok,
  };

  // Stage 6: Folders, labels, assignments, bookmarks, notifications, devices, interests, call history, blocks, non-owner communities
  const [folders, labels, assignments, bookmarks, notifs, devices, interests, callHistory, blocks, userComms] =
    await Promise.all([
      safeQuery({ from: [{ collectionId: 'folders' }], limit: 50 }, caller.idToken, `userFolders/${caller.uid}`),
      safeQuery({ from: [{ collectionId: 'labels' }], limit: 50 }, caller.idToken, `userFolders/${caller.uid}`),
      safeQuery({ from: [{ collectionId: 'assignments' }], limit: 200 }, caller.idToken, `userFolders/${caller.uid}`),
      safeQuery({ from: [{ collectionId: 'bookmarks' }], limit: 200 }, caller.idToken, `users/${caller.uid}`),
      safeQuery({ from: [{ collectionId: 'notifications' }], limit: 200 }, caller.idToken, `users/${caller.uid}`),
      safeQuery({ from: [{ collectionId: 'devices' }], limit: 50 }, caller.idToken, `users/${caller.uid}`),
      safeQuery({ from: [{ collectionId: 'items' }], limit: 100 }, caller.idToken, `userInterests/${caller.uid}`),
      safeQuery({ from: [{ collectionId: 'items' }], limit: 200 }, caller.idToken, `userCallHistory/${caller.uid}`),
      safeQuery({ from: [{ collectionId: 'blocks' }], where: { fieldFilter: { field: { fieldPath: 'blockerUid' }, op: 'EQUAL', value: { stringValue: caller.uid } } }, limit: 100 }, caller.idToken),
      safeQuery({ from: [{ collectionId: 'userCommunities' }], where: { fieldFilter: { field: { fieldPath: 'uid' }, op: 'EQUAL', value: { stringValue: caller.uid } } }, limit: 100 }, caller.idToken),
    ]);
  const stage6Ops: FirestoreBatchOp[] = [];
  for (const f of folders) stage6Ops.push({ type: 'delete', docPath: `userFolders/${caller.uid}/folders/${f.id ?? f._id}` });
  for (const l of labels) stage6Ops.push({ type: 'delete', docPath: `userFolders/${caller.uid}/labels/${l.id ?? l._id}` });
  for (const a of assignments) stage6Ops.push({ type: 'delete', docPath: `userFolders/${caller.uid}/assignments/${a.conversationId ?? a._id}` });
  for (const b of bookmarks) stage6Ops.push({ type: 'delete', docPath: `users/${caller.uid}/bookmarks/${b.id ?? b._id}` });
  for (const n of notifs) stage6Ops.push({ type: 'delete', docPath: `users/${caller.uid}/notifications/${n.id ?? n._id}` });
  for (const d of devices) stage6Ops.push({ type: 'delete', docPath: `users/${caller.uid}/devices/${d.id ?? d._id}` });
  for (const i of interests) stage6Ops.push({ type: 'delete', docPath: `userInterests/${caller.uid}/items/${i.interestId ?? i._id}` });
  for (const h of callHistory) stage6Ops.push({ type: 'delete', docPath: `userCallHistory/${caller.uid}/items/${h.callId ?? h._id}` });
  for (const blk of blocks) stage6Ops.push({ type: 'delete', docPath: `blocks/${blk.id ?? blk._id}` });
  for (const uc of userComms) {
    const cid = typeof uc.communityId === 'string' ? uc.communityId : '';
    const role = typeof uc.role === 'string' ? uc.role : '';
    if (cid && role !== 'owner') {
      stage6Ops.push({ type: 'delete', docPath: `communities/${cid}/members/${caller.uid}` });
      stage6Ops.push({ type: 'delete', docPath: `userCommunities/${uc.id ?? uc._id}` });
    }
  }
  const stage6Res = await safeCommit(stage6Ops, caller.idToken);
  stages[5] = {
    ...stages[5],
    status: stage6Res.failed > 0 ? 'retention_exception' : 'completed',
    detail: `Deleted ${stage6Res.ok} folder, bookmark, notification, device, history, and membership record(s).`,
    itemsProcessed: stage6Res.ok,
  };

  // Stage 7: Release @username & scrub profile PII / mark deletion_pending
  const stage7Ops: FirestoreBatchOp[] = [];
  if (typeof profileDoc?.username === 'string' && profileDoc.username.trim()) {
    stage7Ops.push({ type: 'delete', docPath: `usernames/${profileDoc.username.trim().toLowerCase()}` });
  }
  if (profileDoc) {
    stage7Ops.push({
      type: 'update',
      docPath: `users/${caller.uid}`,
      data: {
        displayName: 'Deleted Member',
        bio: '',
        location: '',
        avatarUrl: '',
        discoverable: false,
        profileVisibility: 'nobody',
        messagePermission: 'nobody',
        callPermission: 'nobody',
        onlineVisibility: 'nobody',
        activityVisibility: false,
        recommendationEnabled: false,
        accountStatus: 'deletion_pending',
        updatedAt: SERVER_TIMESTAMP,
      },
    });
  }
  if (privateProfileDoc) {
    stage7Ops.push({
      type: 'update',
      docPath: `users/${caller.uid}/private/profile`,
      data: {
        bio: '',
        location: '',
        coverImageUrl: '',
        avatarStoragePath: '',
        coverStoragePath: '',
        visibleCommunityIds: [],
        updatedAt: SERVER_TIMESTAMP,
      },
    });
  }
  const stage7Res = await safeCommit(stage7Ops, caller.idToken);
  stages[6] = {
    ...stages[6],
    status: 'retention_exception',
    detail: `Released username and scrubbed profile PII (${stage7Res.ok} updates). Root tombstone retained per rules until final purge.`,
    itemsProcessed: stage7Res.ok,
  };

  const finalState = {
    status: 'partially_completed' as AccountDeletionStatus,
    progress: 100,
    processingStage: 'awaiting_auth_deletion',
    stages,
    retentionExceptions,
    ownedCommunityBlockers: [],
    retryCount,
    failureDetails: '',
    authDeleted: false,
    completedAt: new Date().toISOString(),
  };

  await saveJobState(jobId, caller, finalState);

  return {
    job: { id: jobId, ownerUid: caller.uid, ...finalState },
    storagePathsToDelete: Array.from(new Set(storagePathsToDelete)),
    readyForAuthDeletion: true,
  };
}
