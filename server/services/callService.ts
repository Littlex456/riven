import { randomBytes } from 'node:crypto';
import type {
  CallCapabilities,
  CallHistoryItem,
  CallIceServerConfig,
  CallJoinCredentials,
  CallParticipantRecord,
  CallParticipantStatus,
  CallPermission,
  CallProviderKind,
  CallRecord,
  CallSignalKind,
  CallStatus,
  CallType,
  ConversationType,
} from '../../src/types/domain.ts';
import type { AuthenticatedCaller } from '../middleware/auth.ts';
import {
  firestoreCommitWrites,
  firestoreGetDoc,
  firestoreRunQuery,
  SERVER_TIMESTAMP,
  type FirestoreBatchOp,
} from './firestoreRest.ts';
import {
  getCallCapabilities,
  getMaxGroupParticipants,
  getWebRtcIceServers,
  mintLiveKitParticipantToken,
} from './callProvider.ts';
import { emitCallEventToUsers } from './realtimeHub.ts';

const RING_TIMEOUT_MS = 45_000;
const HEARTBEAT_STALE_MS = 95_000;
const EMPTY_CONNECTING_STALE_MS = 35_000;

interface ActiveCallMemoryEntry {
  callId: string;
  conversationId: string;
  updatedAtMs: number;
}

// Tracks users currently in a ringing/connecting/active call on this server instance
// so we can prevent cross-user unauthorized Firestore queries while enforcing busy guards.
const activeCallByUser = new Map<string, ActiveCallMemoryEntry>();

export class CallServiceError extends Error {
  statusCode: number;
  code: string;

  constructor(statusCode: number, message: string, code = 'CALL_ERROR') {
    super(message);
    this.name = 'CallServiceError';
    this.statusCode = statusCode;
    this.code = code;
  }
}

function makeId(prefix: string): string {
  return `${prefix}_${randomBytes(8).toString('hex')}`;
}

function buildPairKey(uidA: string, uidB: string): string {
  return uidA < uidB ? `${uidA}__${uidB}` : `${uidB}__${uidA}`;
}

function parseIsoMs(val: unknown): number {
  if (typeof val !== 'string' || !val) return 0;
  const ms = Date.parse(val);
  return Number.isNaN(ms) ? 0 : ms;
}

function isLiveStatus(status: string): boolean {
  return status === 'ringing' || status === 'connecting' || status === 'active';
}

function isTerminalStatus(status: string): boolean {
  return (
    status === 'ended' ||
    status === 'declined' ||
    status === 'missed' ||
    status === 'cancelled' ||
    status === 'failed'
  );
}

function normalizeCallPermission(raw: unknown): CallPermission {
  if (raw === 'nobody' || raw === 'conversations' || raw === 'everyone') {
    return raw;
  }
  return 'everyone';
}

function sanitizeImageRef(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 35000) return '';
  if (trimmed.startsWith('https://') || trimmed.startsWith('http://')) {
    return trimmed.length <= 500 ? trimmed : '';
  }
  if (/^data:image\/(webp|jpeg|png);base64,[A-Za-z0-9+/=]+$/.test(trimmed)) {
    return trimmed;
  }
  return '';
}

function mapCallRecord(raw: Record<string, unknown>, fallbackId = ''): CallRecord {
  return {
    id: String(raw.id ?? raw._id ?? fallbackId),
    conversationId: String(raw.conversationId ?? ''),
    conversationType: (raw.conversationType === 'group' ? 'group' : 'direct') as ConversationType,
    conversationTitle: String(raw.conversationTitle ?? ''),
    callType: (raw.callType === 'video' ? 'video' : 'voice') as CallType,
    provider: (raw.provider === 'livekit' ? 'livekit' : 'webrtc_p2p') as CallProviderKind,
    roomName: String(raw.roomName ?? ''),
    initiatedBy: String(raw.initiatedBy ?? ''),
    hostUid: String(raw.hostUid ?? ''),
    status: (typeof raw.status === 'string' ? raw.status : 'ended') as CallStatus,
    participantUids: Array.isArray(raw.participantUids)
      ? raw.participantUids.map((x) => String(x)).filter(Boolean)
      : [],
    activeParticipantUids: Array.isArray(raw.activeParticipantUids)
      ? raw.activeParticipantUids.map((x) => String(x)).filter(Boolean)
      : [],
    maxParticipants: typeof raw.maxParticipants === 'number' ? raw.maxParticipants : 2,
    endedReason: String(raw.endedReason ?? ''),
    durationSec: typeof raw.durationSec === 'number' ? raw.durationSec : 0,
    createdAt: raw.createdAt ?? null,
    startedAt: raw.startedAt ?? null,
    endedAt: raw.endedAt ?? null,
    updatedAt: raw.updatedAt ?? null,
  };
}

function mapParticipantRecord(raw: Record<string, unknown>): CallParticipantRecord {
  return {
    callId: String(raw.callId ?? ''),
    uid: String(raw.uid ?? raw._id ?? ''),
    displayName: String(raw.displayName ?? 'Member'),
    username: String(raw.username ?? 'member'),
    avatarUrl: sanitizeImageRef(raw.avatarUrl),
    role: raw.role === 'host' ? 'host' : 'participant',
    status: (typeof raw.status === 'string' ? raw.status : 'invited') as CallParticipantStatus,
    audioMuted: Boolean(raw.audioMuted),
    videoEnabled: Boolean(raw.videoEnabled),
    invitedAt: raw.invitedAt ?? null,
    joinedAt: raw.joinedAt ?? null,
    leftAt: raw.leftAt ?? null,
    lastHeartbeatAt: raw.lastHeartbeatAt ?? null,
    updatedAt: raw.updatedAt ?? null,
  };
}

function setUserActiveRegistry(uid: string, callId: string, conversationId: string): void {
  activeCallByUser.set(uid, { callId, conversationId, updatedAtMs: Date.now() });
}

function clearUserActiveRegistry(uid: string, expectedCallId?: string): void {
  const existing = activeCallByUser.get(uid);
  if (!existing) return;
  if (!expectedCallId || existing.callId === expectedCallId) {
    activeCallByUser.delete(uid);
  }
}

function getLiveUserCallFromRegistry(uid: string): ActiveCallMemoryEntry | null {
  const entry = activeCallByUser.get(uid);
  if (!entry) return null;
  if (Date.now() - entry.updatedAtMs > HEARTBEAT_STALE_MS) {
    activeCallByUser.delete(uid);
    return null;
  }
  return entry;
}

async function getUserCommunityIds(uid: string, idToken: string): Promise<Set<string>> {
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

  const set = new Set<string>();
  for (const row of rows) {
    if (typeof row.communityId === 'string') set.add(row.communityId);
  }
  return set;
}

async function sharesAnyCommunity(
  callerCommunities: Set<string>,
  targetUid: string,
  idToken: string
): Promise<boolean> {
  for (const communityId of callerCommunities) {
    const member = await firestoreGetDoc(`communities/${communityId}/members/${targetUid}`, idToken).catch(
      () => null
    );
    if (member) return true;
  }
  return false;
}

async function queryUserCalls(uid: string, idToken: string, maxRows = 40): Promise<CallRecord[]> {
  const rows = await firestoreRunQuery(
    {
      from: [{ collectionId: 'calls' }],
      where: {
        fieldFilter: {
          field: { fieldPath: 'participantUids' },
          op: 'ARRAY_CONTAINS',
          value: { stringValue: uid },
        },
      },
      limit: Math.max(maxRows, 100),
    },
    idToken
  ).catch((err) => {
    console.error('queryUserCalls failed:', err);
    return [];
  });

  return rows
    .map((row) => mapCallRecord(row))
    .sort((a, b) => parseIsoMs(b.createdAt) - parseIsoMs(a.createdAt))
    .slice(0, maxRows);
}

async function fetchCallParticipants(
  callId: string,
  idToken: string
): Promise<CallParticipantRecord[]> {
  const rows = await firestoreRunQuery(
    {
      from: [{ collectionId: 'participants' }],
      limit: 50,
    },
    idToken,
    `calls/${callId}`
  ).catch(() => []);

  return rows.map(mapParticipantRecord);
}

async function purgeCallSignals(
  callId: string,
  idToken: string,
  actorUid: string
): Promise<void> {
  const [sentDocs, receivedDocs] = await Promise.all([
    firestoreRunQuery(
      {
        from: [{ collectionId: 'signals' }],
        where: {
          fieldFilter: {
            field: { fieldPath: 'fromUid' },
            op: 'EQUAL',
            value: { stringValue: actorUid },
          },
        },
        limit: 200,
      },
      idToken,
      `calls/${callId}`
    ).catch(() => []),
    firestoreRunQuery(
      {
        from: [{ collectionId: 'signals' }],
        where: {
          fieldFilter: {
            field: { fieldPath: 'toUid' },
            op: 'EQUAL',
            value: { stringValue: actorUid },
          },
        },
        limit: 200,
      },
      idToken,
      `calls/${callId}`
    ).catch(() => []),
  ]);

  const sigIds = Array.from(
    new Set(
      [...sentDocs, ...receivedDocs]
        .map((row) => String(row.id ?? row._id ?? ''))
        .filter(Boolean)
    )
  );

  if (sigIds.length === 0) return;

  const ops: FirestoreBatchOp[] = sigIds.map((sigId) => ({
    type: 'delete',
    docPath: `calls/${callId}/signals/${sigId}`,
  }));

  await firestoreCommitWrites(ops, idToken).catch(() => undefined);
}

async function createMissedCallNotification(params: {
  recipientUid: string;
  senderUid: string;
  senderName: string;
  callId: string;
  conversationId: string;
  callType: CallType;
  idToken: string;
}): Promise<void> {
  if (!params.recipientUid || params.recipientUid === params.senderUid) return;
  const ntfId = makeId('ntf');
  await firestoreCommitWrites(
    [
      {
        type: 'set',
        docPath: `users/${params.recipientUid}/notifications/${ntfId}`,
        data: {
          id: ntfId,
          recipientUid: params.recipientUid,
          senderUid: params.senderUid,
          type: 'call',
          title: params.senderName.slice(0, 80) || 'RIVEN Call',
          body: `Missed ${params.callType} call`,
          conversationId: params.conversationId,
          referenceId: params.callId,
          read: false,
          createdAt: SERVER_TIMESTAMP,
        },
      },
    ],
    params.idToken
  ).catch(() => undefined);
}

async function buildJoinCredentials(params: {
  call: CallRecord;
  participantUid: string;
  participantName: string;
  isHost: boolean;
}): Promise<CallJoinCredentials> {
  const expiresAtIso = new Date(Date.now() + 30 * 60 * 1000).toISOString();
  const iceServers: CallIceServerConfig[] = getWebRtcIceServers();

  if (params.call.provider === 'livekit') {
    try {
      const lk = await mintLiveKitParticipantToken({
        roomName: params.call.roomName,
        participantUid: params.participantUid,
        participantName: params.participantName,
        isHost: params.isHost,
      });
      return {
        provider: 'livekit',
        roomName: params.call.roomName,
        livekitUrl: lk.livekitUrl,
        livekitToken: lk.token,
        iceServers,
        expiresAtIso: lk.expiresAtIso,
      };
    } catch (err) {
      if (err instanceof Error && err.message === 'SFU_UNCONFIGURED') {
        throw new CallServiceError(
          503,
          'Group voice and video calls are not available right now. Please try a 1-on-1 call instead.',
          'SFU_UNCONFIGURED'
        );
      }
      throw err;
    }
  }

  return {
    provider: 'webrtc_p2p',
    roomName: params.call.roomName,
    iceServers,
    expiresAtIso,
  };
}

function computeDurationSec(call: CallRecord): number {
  const startedMs = parseIsoMs(call.startedAt);
  if (!startedMs) return 0;
  return Math.max(0, Math.min(86400, Math.round((Date.now() - startedMs) / 1000)));
}

async function finalizeCallDoc(params: {
  call: CallRecord;
  participants: CallParticipantRecord[];
  nextStatus: 'ended' | 'declined' | 'missed' | 'cancelled' | 'failed';
  endedReason: string;
  actorUid: string;
  actorName: string;
  idToken: string;
}): Promise<CallRecord> {
  const { call, participants, nextStatus, endedReason, idToken } = params;
  const durationSec = nextStatus === 'ended' ? computeDurationSec(call) : 0;

  const ops: FirestoreBatchOp[] = [
    {
      type: 'update',
      docPath: `calls/${call.id}`,
      data: {
        status: nextStatus,
        activeParticipantUids: [],
        endedReason: endedReason.slice(0, 120),
        durationSec,
        endedAt: SERVER_TIMESTAMP,
        updatedAt: SERVER_TIMESTAMP,
      },
    },
  ];

  for (const p of participants) {
    if (p.status === 'ringing' || p.status === 'invited' || p.status === 'connecting' || p.status === 'connected') {
      const targetPStatus: CallParticipantStatus =
        nextStatus === 'missed'
          ? 'missed'
          : nextStatus === 'declined' && p.uid !== call.initiatedBy
            ? 'declined'
            : 'left';
      ops.push({
        type: 'update',
        docPath: `calls/${call.id}/participants/${p.uid}`,
        data: {
          status: targetPStatus,
          leftAt: SERVER_TIMESTAMP,
          updatedAt: SERVER_TIMESTAMP,
        },
      });
    }
    clearUserActiveRegistry(p.uid, call.id);
  }

  await firestoreCommitWrites(ops, idToken);
  await purgeCallSignals(call.id, idToken, params.actorUid);

  const finalized: CallRecord = {
    ...call,
    status: nextStatus,
    activeParticipantUids: [],
    endedReason,
    durationSec,
    endedAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };

  emitCallEventToUsers(call.participantUids, {
    eventType: 'call_ended',
    callId: call.id,
    conversationId: call.conversationId,
    status: nextStatus,
    endedReason,
    durationSec,
    actorUid: params.actorUid,
  });

  if (
    call.conversationType === 'direct' &&
    (nextStatus === 'missed' || nextStatus === 'cancelled')
  ) {
    const calleeUid = call.participantUids.find((uid) => uid !== call.initiatedBy);
    if (calleeUid) {
      await createMissedCallNotification({
        recipientUid: calleeUid,
        senderUid: params.actorUid,
        senderName: params.actorName,
        callId: call.id,
        conversationId: call.conversationId,
        callType: call.callType,
        idToken,
      });
    }
  }

  return finalized;
}

export async function sweepStaleCallsForUser(
  caller: AuthenticatedCaller
): Promise<{ cleanedCount: number; activeCalls: Array<{ call: CallRecord; participants: CallParticipantRecord[] }> }> {
  const recent = await queryUserCalls(caller.uid, caller.idToken, 25);
  const now = Date.now();
  let cleanedCount = 0;
  const activeCalls: Array<{ call: CallRecord; participants: CallParticipantRecord[] }> = [];

  for (const call of recent) {
    if (!isLiveStatus(call.status)) {
      clearUserActiveRegistry(caller.uid, call.id);
      continue;
    }

    const participants = await fetchCallParticipants(call.id, caller.idToken);
    const createdMs = parseIsoMs(call.createdAt);
    const updatedMs = parseIsoMs(call.updatedAt) || createdMs;

    const connectedParticipants = participants.filter(
      (p) => p.status === 'connected' || p.status === 'connecting'
    );

    const anyFreshHeartbeat = connectedParticipants.some((p) => {
      const hb = parseIsoMs(p.lastHeartbeatAt) || parseIsoMs(p.updatedAt);
      return hb > 0 && now - hb < HEARTBEAT_STALE_MS;
    });

    let shouldExpireAs: 'missed' | 'ended' | null = null;
    let expireReason = '';

    if (call.status === 'ringing' && createdMs > 0 && now - createdMs > RING_TIMEOUT_MS) {
      shouldExpireAs = 'missed';
      expireReason = 'No answer';
    } else if (
      call.status === 'connecting' &&
      updatedMs > 0 &&
      now - updatedMs > EMPTY_CONNECTING_STALE_MS &&
      !anyFreshHeartbeat
    ) {
      shouldExpireAs = 'ended';
      expireReason = 'Connection timed out';
    } else if (
      call.status === 'active' &&
      (call.activeParticipantUids.length === 0 || !anyFreshHeartbeat) &&
      now - updatedMs > HEARTBEAT_STALE_MS
    ) {
      shouldExpireAs = 'ended';
      expireReason = 'Session timed out after inactivity';
    }

    if (shouldExpireAs) {
      const initiator = participants.find((p) => p.uid === call.initiatedBy);
      await finalizeCallDoc({
        call,
        participants,
        nextStatus: shouldExpireAs,
        endedReason: expireReason,
        actorUid: caller.uid,
        actorName: initiator?.displayName ?? 'RIVEN',
        idToken: caller.idToken,
      }).catch((err) => {
        console.error('sweepStaleCalls finalize error:', err);
        return undefined;
      });
      cleanedCount += 1;
    } else {
      for (const p of participants) {
        if (p.status === 'connected' || p.status === 'connecting' || p.status === 'ringing') {
          setUserActiveRegistry(p.uid, call.id, call.conversationId);
        }
      }
      activeCalls.push({ call, participants });
    }
  }

  return { cleanedCount, activeCalls };
}

export function getCapabilitiesForClient(): CallCapabilities {
  return getCallCapabilities();
}

export async function getActiveCallsForUser(caller: AuthenticatedCaller): Promise<{
  activeCalls: Array<{ call: CallRecord; participants: CallParticipantRecord[] }>;
}> {
  const { activeCalls } = await sweepStaleCallsForUser(caller);
  return { activeCalls };
}

async function resolveOrCreateDirectConversationForCall(params: {
  caller: AuthenticatedCaller;
  callerDoc: Record<string, unknown>;
  targetUid: string;
}): Promise<{ conversationId: string; convDoc: Record<string, unknown> }> {
  const { caller, callerDoc, targetUid } = params;
  if (targetUid === caller.uid) {
    throw new CallServiceError(400, 'You cannot start a call with yourself.');
  }

  const pairKey = buildPairKey(caller.uid, targetUid);
  const [blockedCaller, blockedTarget, targetDoc, existingPair] = await Promise.all([
    firestoreGetDoc(`blocks/${caller.uid}_${targetUid}`, caller.idToken).catch(() => null),
    firestoreGetDoc(`blocks/${targetUid}_${caller.uid}`, caller.idToken).catch(() => null),
    firestoreGetDoc(`users/${targetUid}`, caller.idToken).catch(() => null),
    firestoreGetDoc(`directPairs/${pairKey}`, caller.idToken).catch(() => null),
  ]);

  if (blockedCaller || blockedTarget) {
    throw new CallServiceError(403, 'Calling is disabled because one of you has blocked the other.');
  }
  if (!targetDoc || targetDoc.accountStatus !== 'active') {
    throw new CallServiceError(404, 'This member is currently unavailable for calls.');
  }

  if (existingPair && typeof existingPair.conversationId === 'string') {
    const convDoc = await firestoreGetDoc(
      `conversations/${existingPair.conversationId}`,
      caller.idToken
    ).catch(() => null);
    if (convDoc && convDoc.status === 'active') {
      return { conversationId: existingPair.conversationId, convDoc };
    }
  }

  // No existing direct conversation: enforce target's callPermission + messaging policy
  const callPerm = normalizeCallPermission(targetDoc.callPermission);
  if (callPerm === 'nobody') {
    throw new CallServiceError(
      403,
      `@${String(targetDoc.username ?? 'member')} does not accept incoming calls.`
    );
  }
  if (callPerm === 'conversations') {
    throw new CallServiceError(
      403,
      `@${String(targetDoc.username ?? 'member')} only accepts calls from existing conversations.`
    );
  }

  const msgPerm = String(targetDoc.messagePermission ?? 'everyone');
  const firstMode = String(targetDoc.firstMessageMode ?? 'requests');
  if (msgPerm === 'nobody') {
    throw new CallServiceError(
      403,
      `@${String(targetDoc.username ?? 'member')} restricts first-time contact.`
    );
  }
  if (msgPerm === 'communities') {
    const callerComms = await getUserCommunityIds(caller.uid, caller.idToken);
    const shared = await sharesAnyCommunity(callerComms, targetUid, caller.idToken);
    if (!shared) {
      throw new CallServiceError(
        403,
        `@${String(targetDoc.username ?? 'member')} only allows new contact from shared communities.`
      );
    }
  }
  if (firstMode !== 'direct') {
    throw new CallServiceError(
      403,
      `Send a message request to @${String(targetDoc.username ?? 'member')} first before calling.`
    );
  }

  // Create direct conversation in Batch 1 so conversationMembers exists for call rules
  const conversationId = makeId('conv');
  const [userA, userB] = caller.uid < targetUid ? [caller.uid, targetUid] : [targetUid, caller.uid];
  const convData: Record<string, unknown> = {
    id: conversationId,
    type: 'direct',
    directKey: pairKey,
    participantA: userA,
    participantB: userB,
    title: '',
    description: '',
    photoURL: '',
    createdBy: caller.uid,
    ownerUid: '',
    memberCount: 2,
    announcement: '',
    announcementBy: '',
    onlyAdminsCanPost: false,
    onlyAdminsCanInvite: true,
    lastMessageId: '',
    lastMessagePreview: '',
    lastMessageSenderId: '',
    lastMessageAt: SERVER_TIMESTAMP,
    status: 'active',
    createdAt: SERVER_TIMESTAMP,
    updatedAt: SERVER_TIMESTAMP,
  };

  const callerName = String(callerDoc.displayName ?? callerDoc.username ?? 'Member');
  await firestoreCommitWrites(
    [
      { type: 'set', docPath: `conversations/${conversationId}`, data: convData },
      {
        type: 'set',
        docPath: `directPairs/${pairKey}`,
        data: {
          pairKey,
          conversationId,
          userA,
          userB,
          createdAt: SERVER_TIMESTAMP,
        },
      },
      {
        type: 'set',
        docPath: `conversationMembers/${conversationId}_${caller.uid}`,
        data: {
          id: `${conversationId}_${caller.uid}`,
          conversationId,
          userId: caller.uid,
          role: 'member',
          membershipStatus: 'active',
          addedBy: caller.uid,
          joinedAt: SERVER_TIMESTAMP,
          updatedAt: SERVER_TIMESTAMP,
        },
      },
      {
        type: 'set',
        docPath: `conversationMembers/${conversationId}_${targetUid}`,
        data: {
          id: `${conversationId}_${targetUid}`,
          conversationId,
          userId: targetUid,
          role: 'member',
          membershipStatus: 'active',
          addedBy: caller.uid,
          joinedAt: SERVER_TIMESTAMP,
          updatedAt: SERVER_TIMESTAMP,
        },
      },
      {
        type: 'set',
        docPath: `userInboxStates/${caller.uid}_${conversationId}`,
        data: {
          userId: caller.uid,
          conversationId,
          muted: false,
          archived: false,
          pinned: false,
          notificationPreference: 'all',
          lastReadMessageId: '',
          lastReadAt: SERVER_TIMESTAMP,
          updatedAt: SERVER_TIMESTAMP,
        },
      },
      {
        type: 'set',
        docPath: `userInboxStates/${targetUid}_${conversationId}`,
        data: {
          userId: targetUid,
          conversationId,
          muted: false,
          archived: false,
          pinned: false,
          notificationPreference: 'all',
          lastReadMessageId: '',
          lastReadAt: SERVER_TIMESTAMP,
          updatedAt: SERVER_TIMESTAMP,
        },
      },
    ],
    caller.idToken
  );

  // Best-effort system note is optional; keep conversation clean until call occurs
  void callerName;
  return { conversationId, convDoc: convData };
}

export async function initiateCallSession(
  caller: AuthenticatedCaller,
  input: { conversationId?: string; targetUid?: string; callType: CallType }
): Promise<{
  call: CallRecord;
  participants: CallParticipantRecord[];
  credentials: CallJoinCredentials;
  joinExisting: boolean;
}> {
  const callerDoc = await firestoreGetDoc(`users/${caller.uid}`, caller.idToken);
  if (!callerDoc || callerDoc.accountStatus !== 'active') {
    throw new CallServiceError(403, 'An active verified account is required to place calls.');
  }

  const sweep = await sweepStaleCallsForUser(caller);

  // Resolve target conversation
  let conversationId = input.conversationId?.trim() ?? '';
  let convDoc: Record<string, unknown> | null = null;

  if (conversationId) {
    convDoc = await firestoreGetDoc(`conversations/${conversationId}`, caller.idToken);
    if (!convDoc || convDoc.status !== 'active') {
      throw new CallServiceError(404, 'Conversation not found or unavailable.');
    }
    const callerMember = await firestoreGetDoc(
      `conversationMembers/${conversationId}_${caller.uid}`,
      caller.idToken
    );
    if (!callerMember || callerMember.membershipStatus !== 'active') {
      throw new CallServiceError(403, 'You must be an active member of this conversation to call.');
    }
  } else if (input.targetUid) {
    const resolved = await resolveOrCreateDirectConversationForCall({
      caller,
      callerDoc,
      targetUid: input.targetUid.trim(),
    });
    conversationId = resolved.conversationId;
    convDoc = resolved.convDoc;
  } else {
    throw new CallServiceError(400, 'Specify a conversation or recipient to call.');
  }

  const conversationType = (convDoc.type === 'group' ? 'group' : 'direct') as ConversationType;
  const capabilities = getCallCapabilities();

  // Check if there is already a live call for THIS conversation -> join instead of duplicate
  const existingConvCall = sweep.activeCalls.find(
    (item) => item.call.conversationId === conversationId && isLiveStatus(item.call.status)
  );
  if (existingConvCall) {
    const joined = await joinCallSession(caller, existingConvCall.call.id, {
      audioMuted: false,
      videoEnabled: existingConvCall.call.callType === 'video' && input.callType === 'video',
    });
    return { ...joined, joinExisting: true };
  }

  // Prevent starting a brand new call while caller is actively connected to a DIFFERENT call
  const otherConnected = sweep.activeCalls.find(
    (item) =>
      item.call.conversationId !== conversationId &&
      item.participants.some(
        (p) => p.uid === caller.uid && (p.status === 'connected' || p.status === 'connecting')
      )
  );
  if (otherConnected) {
    throw new CallServiceError(
      409,
      'You are already in an active call. Leave your current call before starting a new one.',
      'CALLER_BUSY'
    );
  }

  // Enforce group SFU requirement (no uncontrolled P2P mesh!)
  if (conversationType === 'group' && !capabilities.sfuConfigured) {
    throw new CallServiceError(
      503,
      capabilities.groupUnavailableReason,
      'SFU_UNCONFIGURED'
    );
  }

  // Load active conversation members
  const memberRows = await firestoreRunQuery(
    {
      from: [{ collectionId: 'conversationMembers' }],
      where: {
        fieldFilter: {
          field: { fieldPath: 'conversationId' },
          op: 'EQUAL',
          value: { stringValue: conversationId },
        },
      },
      limit: 60,
    },
    caller.idToken
  );

  const activeMemberUids = Array.from(
    new Set(
      memberRows
        .filter((m) => m.membershipStatus === 'active' && typeof m.userId === 'string')
        .map((m) => String(m.userId))
    )
  ).slice(0, 50);

  if (!activeMemberUids.includes(caller.uid)) {
    activeMemberUids.unshift(caller.uid);
  }

  if (conversationType === 'direct') {
    const peerUid = activeMemberUids.find((uid) => uid !== caller.uid);
    if (!peerUid) {
      throw new CallServiceError(404, 'No active recipient found in this conversation.');
    }

    const [b1, b2, peerDoc] = await Promise.all([
      firestoreGetDoc(`blocks/${caller.uid}_${peerUid}`, caller.idToken).catch(() => null),
      firestoreGetDoc(`blocks/${peerUid}_${caller.uid}`, caller.idToken).catch(() => null),
      firestoreGetDoc(`users/${peerUid}`, caller.idToken).catch(() => null),
    ]);

    if (b1 || b2) {
      throw new CallServiceError(403, 'Calling is blocked between these accounts.');
    }
    if (!peerDoc || peerDoc.accountStatus !== 'active') {
      throw new CallServiceError(403, 'This member is unavailable for calls.');
    }

    const peerCallPerm = normalizeCallPermission(peerDoc.callPermission);
    if (peerCallPerm === 'nobody') {
      throw new CallServiceError(
        403,
        `@${String(peerDoc.username ?? 'member')} has disabled incoming calls.`
      );
    }

    const peerBusy = getLiveUserCallFromRegistry(peerUid);
    if (peerBusy && peerBusy.conversationId !== conversationId) {
      throw new CallServiceError(409, 'User is currently on another call.', 'RECIPIENT_BUSY');
    }
  }

  // Load participant profiles cleanly (respecting permissions; fall back gracefully)
  const peerProfiles = new Map<
    string,
    { displayName: string; username: string; avatarUrl: string; allowRing: boolean }
  >();

  await Promise.all(
    activeMemberUids.map(async (uid) => {
      if (uid === caller.uid) {
        peerProfiles.set(uid, {
          displayName: String(callerDoc.displayName ?? callerDoc.username ?? 'You').slice(0, 60) || 'You',
          username: String(callerDoc.username ?? 'member').slice(0, 24) || 'member',
          avatarUrl: sanitizeImageRef(callerDoc.avatarUrl),
          allowRing: true,
        });
        return;
      }

      const [b1, b2, doc] = await Promise.all([
        firestoreGetDoc(`blocks/${caller.uid}_${uid}`, caller.idToken).catch(() => null),
        firestoreGetDoc(`blocks/${uid}_${caller.uid}`, caller.idToken).catch(() => null),
        firestoreGetDoc(`users/${uid}`, caller.idToken).catch(() => null),
      ]);

      if (b1 || b2 || !doc || doc.accountStatus !== 'active') {
        return;
      }

      const callPerm = normalizeCallPermission(doc.callPermission);
      peerProfiles.set(uid, {
        displayName: String(doc.displayName ?? doc.username ?? 'Member').slice(0, 60) || 'Member',
        username: String(doc.username ?? 'member').slice(0, 24) || 'member',
        avatarUrl: sanitizeImageRef(doc.avatarUrl),
        allowRing: callPerm !== 'nobody',
      });
    })
  );

  const eligibleUids = activeMemberUids.filter((uid) => peerProfiles.has(uid)).slice(0, 50);
  if (conversationType === 'direct' && eligibleUids.length < 2) {
    throw new CallServiceError(403, 'Recipient is unavailable for calling.');
  }

  const callId = makeId('call');
  const provider: CallProviderKind =
    conversationType === 'group' || capabilities.sfuConfigured ? 'livekit' : 'webrtc_p2p';
  const maxParticipants = conversationType === 'group' ? getMaxGroupParticipants() : 2;
  const roomName = `riven_${callId}`;
  const conversationTitle =
    conversationType === 'group'
      ? String(convDoc.title ?? 'Group Call').slice(0, 80) || 'Group Call'
      : String(
          peerProfiles.get(eligibleUids.find((u) => u !== caller.uid) ?? '')?.displayName ??
            'Direct Call'
        ).slice(0, 80) || 'Direct Call';

  const callData: Record<string, unknown> = {
    id: callId,
    conversationId,
    conversationType,
    conversationTitle,
    callType: input.callType,
    provider,
    roomName,
    initiatedBy: caller.uid,
    hostUid: caller.uid,
    status: 'ringing',
    participantUids: eligibleUids,
    activeParticipantUids: [caller.uid],
    maxParticipants,
    endedReason: '',
    durationSec: 0,
    createdAt: SERVER_TIMESTAMP,
    updatedAt: SERVER_TIMESTAMP,
  };

  const ops: FirestoreBatchOp[] = [
    {
      type: 'set',
      docPath: `calls/${callId}`,
      data: callData,
    },
  ];

  const participantRecords: CallParticipantRecord[] = [];
  const ringTargetUids: string[] = [];

  for (const uid of eligibleUids) {
    const info = peerProfiles.get(uid)!;
    const isCaller = uid === caller.uid;
    const status: CallParticipantStatus = isCaller
      ? 'connecting'
      : info.allowRing
        ? 'ringing'
        : 'invited';
    if (!isCaller && info.allowRing) {
      ringTargetUids.push(uid);
    }

    const participantDoc: Record<string, unknown> = {
      callId,
      uid,
      displayName: info.displayName,
      username: info.username,
      avatarUrl: info.avatarUrl,
      role: isCaller ? 'host' : 'participant',
      status,
      audioMuted: false,
      videoEnabled: isCaller ? input.callType === 'video' : false,
      invitedAt: SERVER_TIMESTAMP,
      lastHeartbeatAt: SERVER_TIMESTAMP,
      updatedAt: SERVER_TIMESTAMP,
    };
    if (isCaller) {
      participantDoc.joinedAt = SERVER_TIMESTAMP;
    }

    ops.push({
      type: 'set',
      docPath: `calls/${callId}/participants/${uid}`,
      data: participantDoc,
    });

    participantRecords.push({
      callId,
      uid,
      displayName: info.displayName,
      username: info.username,
      avatarUrl: info.avatarUrl,
      role: isCaller ? 'host' : 'participant',
      status,
      audioMuted: false,
      videoEnabled: isCaller ? input.callType === 'video' : false,
    });
  }

  await firestoreCommitWrites(ops, caller.idToken);

  setUserActiveRegistry(caller.uid, callId, conversationId);
  for (const targetUid of ringTargetUids) {
    setUserActiveRegistry(targetUid, callId, conversationId);
  }

  const callRecord: CallRecord = {
    id: callId,
    conversationId,
    conversationType,
    conversationTitle,
    callType: input.callType,
    provider,
    roomName,
    initiatedBy: caller.uid,
    hostUid: caller.uid,
    status: 'ringing',
    participantUids: eligibleUids,
    activeParticipantUids: [caller.uid],
    maxParticipants,
    endedReason: '',
    durationSec: 0,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };

  const callerInfo = peerProfiles.get(caller.uid)!;
  const credentials = await buildJoinCredentials({
    call: callRecord,
    participantUid: caller.uid,
    participantName: callerInfo.displayName,
    isHost: true,
  });

  emitCallEventToUsers(ringTargetUids, {
    eventType: 'incoming_call',
    call: callRecord,
    caller: {
      uid: caller.uid,
      displayName: callerInfo.displayName,
      username: callerInfo.username,
      avatarUrl: callerInfo.avatarUrl,
    },
  });

  return {
    call: callRecord,
    participants: participantRecords,
    credentials,
    joinExisting: false,
  };
}

export async function joinCallSession(
  caller: AuthenticatedCaller,
  callId: string,
  options?: { audioMuted?: boolean; videoEnabled?: boolean }
): Promise<{
  call: CallRecord;
  participants: CallParticipantRecord[];
  credentials: CallJoinCredentials;
}> {
  const [callerDoc, rawCall, existingParticipantDoc] = await Promise.all([
    firestoreGetDoc(`users/${caller.uid}`, caller.idToken),
    firestoreGetDoc(`calls/${callId}`, caller.idToken),
    firestoreGetDoc(`calls/${callId}/participants/${caller.uid}`, caller.idToken).catch(() => null),
  ]);

  if (!callerDoc || callerDoc.accountStatus !== 'active') {
    throw new CallServiceError(403, 'Your account must be active to join a call.');
  }
  if (!rawCall) {
    throw new CallServiceError(404, 'Call session not found.');
  }

  const call = mapCallRecord(rawCall, callId);
  if (isTerminalStatus(call.status)) {
    throw new CallServiceError(410, `This call has already ${call.status}.`, 'CALL_ENDED');
  }

  const convMember = await firestoreGetDoc(
    `conversationMembers/${call.conversationId}_${caller.uid}`,
    caller.idToken
  );
  if (!convMember || convMember.membershipStatus !== 'active') {
    throw new CallServiceError(403, 'You must be an active member of this conversation to join.');
  }

  if (call.conversationType === 'direct') {
    const otherUid = call.participantUids.find((u) => u !== caller.uid);
    if (otherUid) {
      const [b1, b2] = await Promise.all([
        firestoreGetDoc(`blocks/${caller.uid}_${otherUid}`, caller.idToken).catch(() => null),
        firestoreGetDoc(`blocks/${otherUid}_${caller.uid}`, caller.idToken).catch(() => null),
      ]);
      if (b1 || b2) {
        throw new CallServiceError(403, 'Calling is blocked with this user.');
      }
    }
  }

  const nextActiveUids = Array.from(new Set([...call.activeParticipantUids, caller.uid]));
  if (nextActiveUids.length > call.maxParticipants) {
    throw new CallServiceError(
      403,
      `This call has reached its maximum capacity of ${call.maxParticipants} participants.`,
      'CALL_FULL'
    );
  }

  const callerName = String(callerDoc.displayName ?? callerDoc.username ?? 'Member').slice(0, 60) || 'Member';
  const callerUsername = String(callerDoc.username ?? 'member').slice(0, 24) || 'member';
  const callerAvatar = sanitizeImageRef(callerDoc.avatarUrl);
  const videoEnabled =
    options?.videoEnabled !== undefined ? options.videoEnabled : call.callType === 'video';
  const audioMuted = Boolean(options?.audioMuted);

  const shouldBecomeActive =
    nextActiveUids.length >= 2 || call.conversationType === 'group' || call.status === 'active';
  const keepRingingForInitiator =
    !shouldBecomeActive &&
    call.conversationType === 'direct' &&
    call.status === 'ringing' &&
    call.initiatedBy === caller.uid;
  const nextCallStatus: CallStatus = shouldBecomeActive
    ? 'active'
    : keepRingingForInitiator
      ? 'ringing'
      : 'connecting';

  const callUpdateData: Record<string, unknown> = {
    status: nextCallStatus,
    activeParticipantUids: nextActiveUids,
    updatedAt: SERVER_TIMESTAMP,
  };
  if (shouldBecomeActive && !call.startedAt) {
    callUpdateData.startedAt = SERVER_TIMESTAMP;
  }

  const ops: FirestoreBatchOp[] = [
    {
      type: 'update',
      docPath: `calls/${callId}`,
      data: callUpdateData,
    },
  ];

  if (existingParticipantDoc) {
    ops.push({
      type: 'update',
      docPath: `calls/${callId}/participants/${caller.uid}`,
      data: {
        status: 'connected',
        audioMuted,
        videoEnabled,
        joinedAt: existingParticipantDoc.joinedAt ? undefined : SERVER_TIMESTAMP,
        lastHeartbeatAt: SERVER_TIMESTAMP,
        updatedAt: SERVER_TIMESTAMP,
      },
    });
  } else {
    ops.push({
      type: 'set',
      docPath: `calls/${callId}/participants/${caller.uid}`,
      data: {
        callId,
        uid: caller.uid,
        displayName: callerName,
        username: callerUsername,
        avatarUrl: callerAvatar,
        role: 'participant',
        status: 'connected',
        audioMuted,
        videoEnabled,
        invitedAt: SERVER_TIMESTAMP,
        joinedAt: SERVER_TIMESTAMP,
        lastHeartbeatAt: SERVER_TIMESTAMP,
        updatedAt: SERVER_TIMESTAMP,
      },
    });
  }

  await firestoreCommitWrites(ops, caller.idToken);
  setUserActiveRegistry(caller.uid, callId, call.conversationId);

  const participants = await fetchCallParticipants(callId, caller.idToken);
  const updatedCall: CallRecord = {
    ...call,
    status: nextCallStatus,
    activeParticipantUids: nextActiveUids,
    startedAt: call.startedAt || (shouldBecomeActive ? new Date().toISOString() : null),
    updatedAt: new Date().toISOString(),
  };

  const credentials = await buildJoinCredentials({
    call: updatedCall,
    participantUid: caller.uid,
    participantName: callerName,
    isHost: call.hostUid === caller.uid,
  });

  emitCallEventToUsers(
    updatedCall.participantUids.filter((u) => u !== caller.uid),
    {
      eventType: 'participant_joined',
      callId,
      conversationId: updatedCall.conversationId,
      uid: caller.uid,
      displayName: callerName,
      status: nextCallStatus,
      activeParticipantUids: nextActiveUids,
    }
  );

  return { call: updatedCall, participants, credentials };
}

export async function declineCallSession(
  caller: AuthenticatedCaller,
  callId: string
): Promise<{ call: CallRecord }> {
  const [callerDoc, rawCall] = await Promise.all([
    firestoreGetDoc(`users/${caller.uid}`, caller.idToken),
    firestoreGetDoc(`calls/${callId}`, caller.idToken),
  ]);

  if (!rawCall) {
    throw new CallServiceError(404, 'Call not found.');
  }

  const call = mapCallRecord(rawCall, callId);
  if (!call.participantUids.includes(caller.uid)) {
    throw new CallServiceError(403, 'Not authorized for this call.');
  }

  const participants = await fetchCallParticipants(callId, caller.idToken);
  clearUserActiveRegistry(caller.uid, callId);

  if (call.conversationType === 'direct' && isLiveStatus(call.status)) {
    const finalized = await finalizeCallDoc({
      call,
      participants,
      nextStatus: 'declined',
      endedReason: 'Call declined',
      actorUid: caller.uid,
      actorName: String(callerDoc?.displayName ?? 'Member'),
      idToken: caller.idToken,
    });
    return { call: finalized };
  }

  // Group call decline only marks caller declined
  await firestoreCommitWrites(
    [
      {
        type: 'update',
        docPath: `calls/${callId}/participants/${caller.uid}`,
        data: {
          status: 'declined',
          leftAt: SERVER_TIMESTAMP,
          updatedAt: SERVER_TIMESTAMP,
        },
      },
    ],
    caller.idToken
  );

  emitCallEventToUsers(
    call.participantUids.filter((u) => u !== caller.uid),
    {
      eventType: 'participant_declined',
      callId,
      uid: caller.uid,
    }
  );

  return { call };
}

export async function leaveCallSession(
  caller: AuthenticatedCaller,
  callId: string,
  reason = 'Left call'
): Promise<{ call: CallRecord }> {
  const [callerDoc, rawCall] = await Promise.all([
    firestoreGetDoc(`users/${caller.uid}`, caller.idToken).catch(() => null),
    firestoreGetDoc(`calls/${callId}`, caller.idToken),
  ]);

  if (!rawCall) {
    throw new CallServiceError(404, 'Call session not found.');
  }

  const call = mapCallRecord(rawCall, callId);
  const participants = await fetchCallParticipants(callId, caller.idToken);
  clearUserActiveRegistry(caller.uid, callId);

  if (isTerminalStatus(call.status)) {
    return { call };
  }

  const remainingActive = call.activeParticipantUids.filter((u) => u !== caller.uid);
  const callerName = String(callerDoc?.displayName ?? callerDoc?.username ?? 'Member');

  // If 1:1 call: leaving terminates the call cleanly
  if (call.conversationType === 'direct') {
    const neverConnected = !call.startedAt && call.status === 'ringing';
    const nextStatus =
      neverConnected && call.initiatedBy === caller.uid ? 'cancelled' : 'ended';
    const finalized = await finalizeCallDoc({
      call,
      participants,
      nextStatus,
      endedReason: nextStatus === 'cancelled' ? 'Cancelled by caller' : reason,
      actorUid: caller.uid,
      actorName: callerName,
      idToken: caller.idToken,
    });
    return { call: finalized };
  }

  // Group call: if last active participant leaves, finalize the session
  if (remainingActive.length === 0) {
    const nextStatus = !call.startedAt ? 'cancelled' : 'ended';
    const finalized = await finalizeCallDoc({
      call,
      participants,
      nextStatus,
      endedReason: reason,
      actorUid: caller.uid,
      actorName: callerName,
      idToken: caller.idToken,
    });
    return { call: finalized };
  }

  await firestoreCommitWrites(
    [
      {
        type: 'update',
        docPath: `calls/${callId}`,
        data: {
          activeParticipantUids: remainingActive,
          updatedAt: SERVER_TIMESTAMP,
        },
      },
      {
        type: 'update',
        docPath: `calls/${callId}/participants/${caller.uid}`,
        data: {
          status: 'left',
          leftAt: SERVER_TIMESTAMP,
          updatedAt: SERVER_TIMESTAMP,
        },
      },
    ],
    caller.idToken
  );

  emitCallEventToUsers(
    call.participantUids.filter((u) => u !== caller.uid),
    {
      eventType: 'participant_left',
      callId,
      uid: caller.uid,
      activeParticipantUids: remainingActive,
    }
  );

  return {
    call: {
      ...call,
      activeParticipantUids: remainingActive,
      updatedAt: new Date().toISOString(),
    },
  };
}

export async function endCallForAllSession(
  caller: AuthenticatedCaller,
  callId: string,
  reason = 'Call ended'
): Promise<{ call: CallRecord }> {
  const [callerDoc, rawCall] = await Promise.all([
    firestoreGetDoc(`users/${caller.uid}`, caller.idToken).catch(() => null),
    firestoreGetDoc(`calls/${callId}`, caller.idToken),
  ]);

  if (!rawCall) {
    throw new CallServiceError(404, 'Call session not found.');
  }

  const call = mapCallRecord(rawCall, callId);
  if (isTerminalStatus(call.status)) {
    return { call };
  }

  if (call.conversationType === 'group' && call.hostUid !== caller.uid) {
    const member = await firestoreGetDoc(
      `conversationMembers/${call.conversationId}_${caller.uid}`,
      caller.idToken
    ).catch(() => null);
    if (!member || (member.role !== 'owner' && member.role !== 'admin')) {
      throw new CallServiceError(403, 'Only the call host or group admins can end this group call for everyone.');
    }
  } else if (!call.participantUids.includes(caller.uid)) {
    throw new CallServiceError(403, 'You are not a participant of this call.');
  }

  const participants = await fetchCallParticipants(callId, caller.idToken);
  const nextStatus = !call.startedAt && call.status === 'ringing' ? 'cancelled' : 'ended';
  const finalized = await finalizeCallDoc({
    call,
    participants,
    nextStatus,
    endedReason: reason,
    actorUid: caller.uid,
    actorName: String(callerDoc?.displayName ?? 'Member'),
    idToken: caller.idToken,
  });

  return { call: finalized };
}

export async function relayCallSignal(
  caller: AuthenticatedCaller,
  callId: string,
  input: { toUid: string; kind: CallSignalKind; payloadJson: string }
): Promise<{ signalId: string }> {
  if (input.toUid === caller.uid) {
    throw new CallServiceError(400, 'Cannot send call signal to yourself.');
  }

  const rawCall = await firestoreGetDoc(`calls/${callId}`, caller.idToken);
  if (!rawCall) {
    throw new CallServiceError(404, 'Call session not found.');
  }

  const call = mapCallRecord(rawCall, callId);
  if (isTerminalStatus(call.status)) {
    throw new CallServiceError(410, 'Call has already ended.');
  }

  if (!call.participantUids.includes(caller.uid) || !call.participantUids.includes(input.toUid)) {
    throw new CallServiceError(403, 'Both sender and recipient must belong to this call.');
  }

  const signalId = makeId('sig');
  await firestoreCommitWrites(
    [
      {
        type: 'set',
        docPath: `calls/${callId}/signals/${signalId}`,
        data: {
          id: signalId,
          callId,
          fromUid: caller.uid,
          toUid: input.toUid,
          kind: input.kind,
          payloadJson: input.payloadJson,
          createdAt: SERVER_TIMESTAMP,
        },
      },
    ],
    caller.idToken
  );

  emitCallEventToUsers([input.toUid], {
    eventType: 'signal',
    signal: {
      id: signalId,
      callId,
      fromUid: caller.uid,
      toUid: input.toUid,
      kind: input.kind,
      payloadJson: input.payloadJson,
      createdAt: new Date().toISOString(),
    },
  });

  return { signalId };
}

export async function updateCallMediaState(
  caller: AuthenticatedCaller,
  callId: string,
  state: { audioMuted: boolean; videoEnabled: boolean }
): Promise<void> {
  const rawCall = await firestoreGetDoc(`calls/${callId}`, caller.idToken);
  if (!rawCall) {
    throw new CallServiceError(404, 'Call session not found.');
  }
  const call = mapCallRecord(rawCall, callId);
  if (isTerminalStatus(call.status)) return;

  await firestoreCommitWrites(
    [
      {
        type: 'update',
        docPath: `calls/${callId}/participants/${caller.uid}`,
        data: {
          audioMuted: state.audioMuted,
          videoEnabled: state.videoEnabled,
          lastHeartbeatAt: SERVER_TIMESTAMP,
          updatedAt: SERVER_TIMESTAMP,
        },
      },
    ],
    caller.idToken
  );

  emitCallEventToUsers(
    call.participantUids.filter((u) => u !== caller.uid),
    {
      eventType: 'media_state',
      callId,
      uid: caller.uid,
      audioMuted: state.audioMuted,
      videoEnabled: state.videoEnabled,
    }
  );
}

export async function heartbeatCallParticipant(
  caller: AuthenticatedCaller,
  callId: string
): Promise<{ status: CallStatus }> {
  const rawCall = await firestoreGetDoc(`calls/${callId}`, caller.idToken);
  if (!rawCall) {
    throw new CallServiceError(404, 'Call session not found.');
  }
  const call = mapCallRecord(rawCall, callId);
  if (isTerminalStatus(call.status)) {
    clearUserActiveRegistry(caller.uid, callId);
    return { status: call.status };
  }

  setUserActiveRegistry(caller.uid, callId, call.conversationId);
  await firestoreCommitWrites(
    [
      {
        type: 'update',
        docPath: `calls/${callId}/participants/${caller.uid}`,
        data: {
          lastHeartbeatAt: SERVER_TIMESTAMP,
          updatedAt: SERVER_TIMESTAMP,
        },
      },
    ],
    caller.idToken
  ).catch(() => undefined);

  return { status: call.status };
}

export async function getIceServersForParticipant(
  caller: AuthenticatedCaller,
  callId: string
): Promise<{ iceServers: CallIceServerConfig[] }> {
  const rawCall = await firestoreGetDoc(`calls/${callId}`, caller.idToken);
  if (!rawCall) {
    throw new CallServiceError(404, 'Call not found.');
  }
  const call = mapCallRecord(rawCall, callId);
  if (!call.participantUids.includes(caller.uid)) {
    throw new CallServiceError(403, 'Not authorized for this call.');
  }
  return { iceServers: getWebRtcIceServers() };
}

export async function getCallHistoryForUser(caller: AuthenticatedCaller): Promise<{
  history: CallHistoryItem[];
}> {
  await sweepStaleCallsForUser(caller).catch(() => undefined);

  const [calls, hiddenRows] = await Promise.all([
    queryUserCalls(caller.uid, caller.idToken, 50),
    firestoreRunQuery(
      { from: [{ collectionId: 'items' }], limit: 100 },
      caller.idToken,
      `userCallHistory/${caller.uid}`
    ).catch(() => []),
  ]);

  const hiddenSet = new Set<string>(
    hiddenRows.filter((row) => row.hidden === true).map((row) => String(row.callId ?? row._id ?? ''))
  );

  const visibleCalls = calls.filter((c) => !hiddenSet.has(c.id));
  const peerUids = new Set<string>();
  for (const call of visibleCalls) {
    if (call.conversationType === 'direct') {
      const peerUid = call.participantUids.find((u) => u !== caller.uid);
      if (peerUid) peerUids.add(peerUid);
    }
  }

  const userProfileMap = new Map<string, { displayName: string; avatarUrl: string }>();
  await Promise.all(
    Array.from(peerUids).map(async (uid) => {
      const doc = await firestoreGetDoc(`users/${uid}`, caller.idToken).catch(() => null);
      if (doc) {
        userProfileMap.set(uid, {
          displayName: String(doc.displayName ?? doc.username ?? 'Member'),
          avatarUrl: sanitizeImageRef(doc.avatarUrl),
        });
      }
    })
  );

  const history: CallHistoryItem[] = visibleCalls.map((call) => {
    const isOutgoing = call.initiatedBy === caller.uid;
    const peerUid =
      call.conversationType === 'direct'
        ? call.participantUids.find((u) => u !== caller.uid) ?? ''
        : '';
    const peerInfo = peerUid ? userProfileMap.get(peerUid) : undefined;

    let outcome: CallHistoryItem['outcome'] = 'answered';
    if (call.status === 'missed') outcome = 'missed';
    else if (call.status === 'declined') outcome = 'declined';
    else if (call.status === 'cancelled') outcome = isOutgoing ? 'cancelled' : 'missed';
    else if (call.status === 'failed') outcome = 'failed';
    else if (call.status === 'ended' && !call.startedAt) {
      outcome = isOutgoing ? 'cancelled' : 'missed';
    }

    const startedAtIso =
      typeof call.startedAt === 'string' && call.startedAt
        ? call.startedAt
        : typeof call.createdAt === 'string' && call.createdAt
          ? call.createdAt
          : new Date().toISOString();

    return {
      callId: call.id,
      conversationId: call.conversationId,
      conversationType: call.conversationType,
      conversationTitle:
        call.conversationType === 'direct' && peerInfo
          ? peerInfo.displayName
          : call.conversationTitle || 'RIVEN Call',
      callType: call.callType,
      provider: call.provider,
      direction: isOutgoing ? 'outgoing' : 'incoming',
      outcome,
      durationSec: call.durationSec,
      peerUid,
      peerName: peerInfo?.displayName ?? call.conversationTitle,
      peerAvatarUrl: peerInfo?.avatarUrl ?? '',
      participantCount: call.participantUids.length,
      startedAtIso,
      endedAtIso: typeof call.endedAt === 'string' ? call.endedAt : null,
    };
  });

  return { history };
}

export async function hideCallHistoryEntryForUser(
  caller: AuthenticatedCaller,
  callId: string
): Promise<void> {
  await firestoreCommitWrites(
    [
      {
        type: 'set',
        docPath: `userCallHistory/${caller.uid}/items/${callId}`,
        data: {
          callId,
          uid: caller.uid,
          hidden: true,
          updatedAt: SERVER_TIMESTAMP,
        },
      },
    ],
    caller.idToken
  );
}
