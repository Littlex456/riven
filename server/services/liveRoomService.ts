import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import type {
  CommunityVisibility,
  LiveRoomCapabilities,
  LiveRoomInvitationRecord,
  LiveRoomJoinCredentials,
  LiveRoomModerationAction,
  LiveRoomModerationLog,
  LiveRoomParticipantRecord,
  LiveRoomRecord,
  LiveRoomRole,
  LiveRoomSpeakingPolicy,
  LiveRoomStatus,
  LiveRoomSummary,
  LiveRoomVisibility,
  SpeakingRequestRecord,
} from '../../src/types/domain.ts';
import type { AuthenticatedCaller as VerifiedCaller } from '../middleware/auth.ts';
import {
  getLiveRoomCapabilities,
  getMaxLiveRoomParticipants,
  getWebRtcIceServers,
  mintLiveKitLiveRoomToken,
} from './callProvider.ts';
import {
  SERVER_TIMESTAMP,
  firestoreCommitWrites,
  firestoreGetDoc,
  firestoreRunQuery,
  type FirestoreBatchOp,
} from './firestoreRest.ts';
import { emitLiveRoomEventToUsers } from './realtimeHub.ts';

const HOST_STALE_TRANSFER_MS = 95_000;
const HOST_STALE_END_MS = 300_000;

export class LiveRoomServiceError extends Error {
  readonly statusCode: number;
  readonly code: string;

  constructor(statusCode: number, code: string, message: string) {
    super(message);
    this.statusCode = statusCode;
    this.code = code;
  }
}

function makeId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${randomBytes(6).toString('hex')}`;
}

function hashToken(rawToken: string): string {
  return createHash('sha256').update(rawToken).digest('hex');
}

function safeHashEqual(expectedHex: string, actualHex: string): boolean {
  if (!expectedHex || !actualHex || expectedHex.length !== actualHex.length) return false;
  try {
    return timingSafeEqual(Buffer.from(expectedHex, 'hex'), Buffer.from(actualHex, 'hex'));
  } catch {
    return false;
  }
}

function asString(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : fallback;
}

function asNumber(value: unknown, fallback = 0): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function asBool(value: unknown, fallback = false): boolean {
  return typeof value === 'boolean' ? value : fallback;
}

function asStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === 'string' && item.length > 0);
}

function toMs(value: unknown): number {
  if (typeof value === 'string') {
    const ms = Date.parse(value);
    return Number.isFinite(ms) ? ms : 0;
  }
  if (value instanceof Date) return value.getTime();
  return 0;
}

function canPublishForRole(role: LiveRoomRole): boolean {
  return role === 'host' || role === 'co_host' || role === 'speaker';
}

function mapRoom(raw: Record<string, unknown>, fallbackId = ''): LiveRoomRecord {
  return {
    id: asString(raw.id, asString(raw._id, fallbackId)),
    title: asString(raw.title),
    description: asString(raw.description),
    coverImageUrl: asString(raw.coverImageUrl),
    category: asString(raw.category, 'General'),
    visibility: (asString(raw.visibility, 'public') as LiveRoomVisibility),
    communityId: asString(raw.communityId),
    communityName: asString(raw.communityName),
    communityVisibility: (asString(raw.communityVisibility, '') as '' | CommunityVisibility),
    status: (asString(raw.status, 'scheduled') as LiveRoomStatus),
    speakingPolicy: (asString(raw.speakingPolicy, 'request') as LiveRoomSpeakingPolicy),
    hostUid: asString(raw.hostUid),
    coHostUids: asStringArray(raw.coHostUids),
    moderatorUids: asStringArray(raw.moderatorUids),
    speakerUids: asStringArray(raw.speakerUids),
    activeParticipantUids: asStringArray(raw.activeParticipantUids),
    invitedUids: asStringArray(raw.invitedUids),
    removedUids: asStringArray(raw.removedUids),
    provider: asString(raw.provider, 'webrtc_p2p') === 'livekit' ? 'livekit' : 'webrtc_p2p',
    roomName: asString(raw.roomName),
    participantLimit: asNumber(raw.participantLimit, 8),
    scheduledAt: raw.scheduledAt,
    startedAt: raw.startedAt,
    endedAt: raw.endedAt,
    endedReason: asString(raw.endedReason),
    hostLastHeartbeatAt: raw.hostLastHeartbeatAt,
    createdAt: raw.createdAt,
    updatedAt: raw.updatedAt,
  };
}

function mapParticipant(raw: Record<string, unknown>, roomId: string): LiveRoomParticipantRecord {
  return {
    roomId: asString(raw.roomId, roomId),
    uid: asString(raw.uid, asString(raw._id)),
    displayName: asString(raw.displayName, 'Member'),
    username: asString(raw.username, 'member'),
    avatarUrl: asString(raw.avatarUrl),
    role: asString(raw.role, 'listener') as LiveRoomRole,
    status: asString(raw.status, 'joined') as LiveRoomParticipantRecord['status'],
    audioMuted: asBool(raw.audioMuted, true),
    isSpeaking: asBool(raw.isSpeaking, false),
    handRaised: asBool(raw.handRaised, false),
    joinedAt: raw.joinedAt,
    leftAt: raw.leftAt,
    lastHeartbeatAt: raw.lastHeartbeatAt,
    updatedAt: raw.updatedAt,
  };
}

function mapSpeakingRequest(raw: Record<string, unknown>, roomId: string): SpeakingRequestRecord {
  return {
    id: asString(raw.id, asString(raw._id)),
    roomId: asString(raw.roomId, roomId),
    uid: asString(raw.uid, asString(raw._id)),
    displayName: asString(raw.displayName, 'Member'),
    username: asString(raw.username, 'member'),
    avatarUrl: asString(raw.avatarUrl),
    status: asString(raw.status, 'pending') as SpeakingRequestRecord['status'],
    reviewedBy: asString(raw.reviewedBy),
    note: asString(raw.note),
    requestedAt: raw.requestedAt,
    reviewedAt: raw.reviewedAt,
    updatedAt: raw.updatedAt,
  };
}

function mapInvitation(
  raw: Record<string, unknown>,
  roomId: string,
  stripTokenHash = true
): LiveRoomInvitationRecord {
  return {
    id: asString(raw.id, asString(raw._id)),
    roomId: asString(raw.roomId, roomId),
    roomTitle: asString(raw.roomTitle),
    roomVisibility: asString(raw.roomVisibility, 'public') as LiveRoomVisibility,
    communityId: asString(raw.communityId),
    inviterUid: asString(raw.inviterUid),
    inviterName: asString(raw.inviterName, 'Member'),
    inviteeUid: asString(raw.inviteeUid),
    tokenHash: stripTokenHash ? '' : asString(raw.tokenHash),
    ...(typeof raw.sourceInviteId === 'string' && raw.sourceInviteId
      ? { sourceInviteId: raw.sourceInviteId }
      : {}),
    suggestedRole: asString(raw.suggestedRole, 'listener') as LiveRoomInvitationRecord['suggestedRole'],
    status: asString(raw.status, 'pending') as LiveRoomInvitationRecord['status'],
    maxUses: asNumber(raw.maxUses, 1),
    usageCount: asNumber(raw.usageCount, 0),
    expiresAt: raw.expiresAt,
    createdAt: raw.createdAt,
    updatedAt: raw.updatedAt,
  };
}

function mapModerationLog(raw: Record<string, unknown>, roomId: string): LiveRoomModerationLog {
  return {
    id: asString(raw.id, asString(raw._id)),
    roomId: asString(raw.roomId, roomId),
    actorUid: asString(raw.actorUid),
    targetUid: asString(raw.targetUid),
    action: asString(raw.action, 'edit_room') as LiveRoomModerationAction,
    detail: asString(raw.detail),
    createdAt: raw.createdAt,
  };
}

interface UserSummary {
  uid: string;
  username: string;
  displayName: string;
  avatarUrl: string;
}

async function getUserSummary(uid: string, idToken: string): Promise<UserSummary> {
  const doc = await firestoreGetDoc(`users/${uid}`, idToken).catch(() => null);
  return {
    uid,
    username: asString(doc?.username, 'member').slice(0, 24) || 'member',
    displayName: asString(doc?.displayName, 'RIVEN Member').slice(0, 60) || 'RIVEN Member',
    avatarUrl: asString(doc?.avatarUrl, ''),
  };
}

async function isBlockedEitherWay(uidA: string, uidB: string, idToken: string): Promise<boolean> {
  if (!uidA || !uidB || uidA === uidB) return false;
  const [ab, ba] = await Promise.all([
    firestoreGetDoc(`blocks/${uidA}_${uidB}`, idToken).catch(() => null),
    firestoreGetDoc(`blocks/${uidB}_${uidA}`, idToken).catch(() => null),
  ]);
  return Boolean(ab || ba);
}

async function getCommunityMembership(
  communityId: string,
  uid: string,
  idToken: string
): Promise<{ exists: boolean; role: string; communityName: string; communityVisibility: CommunityVisibility }> {
  const [comm, member] = await Promise.all([
    firestoreGetDoc(`communities/${communityId}`, idToken).catch(() => null),
    firestoreGetDoc(`communities/${communityId}/members/${uid}`, idToken).catch(() => null),
  ]);
  if (!comm) {
    return { exists: false, role: '', communityName: '', communityVisibility: 'public' };
  }
  return {
    exists: Boolean(member),
    role: asString(member?.role),
    communityName: asString(comm.name, 'Community').slice(0, 80),
    communityVisibility: asString(comm.visibility, 'public') === 'private' ? 'private' : 'public',
  };
}

function getEffectiveRoomRole(
  room: LiveRoomRecord,
  uid: string,
  isCommunityMod: boolean
): LiveRoomRole {
  if (room.hostUid === uid) return 'host';
  if (room.coHostUids.includes(uid)) return 'co_host';
  if (room.moderatorUids.includes(uid) || isCommunityMod) return 'moderator';
  if (room.speakerUids.includes(uid)) return 'speaker';
  return 'listener';
}

function isRoleManager(role: LiveRoomRole): boolean {
  return role === 'host' || role === 'co_host' || role === 'moderator';
}

function buildModLogOp(
  roomId: string,
  actorUid: string,
  targetUid: string,
  action: LiveRoomModerationAction,
  detail: string
): FirestoreBatchOp {
  const logId = makeId('mlog');
  return {
    type: 'set',
    docPath: `liveRooms/${roomId}/moderationLogs/${logId}`,
    data: {
      id: logId,
      roomId,
      actorUid,
      targetUid: targetUid.slice(0, 128),
      action,
      detail: detail.slice(0, 280),
      createdAt: SERVER_TIMESTAMP,
    },
  };
}

async function shouldNotifyUserForLiveRooms(recipientUid: string, idToken: string): Promise<boolean> {
  // Note: userSettings is owner-only under security rules, so if caller cannot read recipient's settings
  // we allow the notification write (security rules already enforce blocks & verified auth).
  const settings = await firestoreGetDoc(`userSettings/${recipientUid}`, idToken).catch(() => null);
  if (!settings) return true;
  if (settings.notify_in_app === false) return false;
  if (settings.notify_live_rooms === false) return false;
  return true;
}

function buildNotificationOp(params: {
  recipientUid: string;
  senderUid: string;
  type: 'live_room_invite' | 'live_room_speaker';
  title: string;
  body: string;
  roomId: string;
}): FirestoreBatchOp {
  const notifId = makeId('ntf');
  return {
    type: 'set',
    docPath: `users/${params.recipientUid}/notifications/${notifId}`,
    data: {
      id: notifId,
      recipientUid: params.recipientUid,
      senderUid: params.senderUid,
      type: params.type,
      title: params.title.slice(0, 120),
      body: params.body.slice(0, 240),
      conversationId: '',
      referenceId: params.roomId,
      read: false,
      createdAt: SERVER_TIMESTAMP,
    },
  };
}

async function getRoomOrThrow(roomId: string, idToken: string): Promise<LiveRoomRecord> {
  const raw = await firestoreGetDoc(`liveRooms/${roomId}`, idToken);
  if (!raw) {
    throw new LiveRoomServiceError(404, 'ROOM_NOT_FOUND', 'Live room not found or you do not have access.');
  }
  return mapRoom(raw, roomId);
}

async function getCallerRoomContext(
  room: LiveRoomRecord,
  caller: VerifiedCaller
): Promise<{
  isCommunityMember: boolean;
  isCommunityMod: boolean;
  isInvited: boolean;
  role: LiveRoomRole;
  canManage: boolean;
  accessible: boolean;
}> {
  let isCommunityMember = false;
  let isCommunityMod = false;
  if (room.visibility === 'community' && room.communityId) {
    const cm = await getCommunityMembership(room.communityId, caller.uid, caller.idToken);
    isCommunityMember = cm.exists;
    isCommunityMod = cm.role === 'owner' || cm.role === 'moderator';
  }

  const acceptedInvite =
    !room.invitedUids.includes(caller.uid) && room.visibility === 'private'
      ? await firestoreGetDoc(`liveRooms/${room.id}/invitations/accepted_${caller.uid}`, caller.idToken).catch(
          () => null
        )
      : null;

  const isInvited =
    room.invitedUids.includes(caller.uid) ||
    Boolean(acceptedInvite && asString(acceptedInvite.status) === 'accepted');

  const role = getEffectiveRoomRole(room, caller.uid, isCommunityMod);
  const canManage = isRoleManager(role);
  const isRemoved = room.removedUids.includes(caller.uid);

  const accessible =
    canManage ||
    isInvited ||
    room.activeParticipantUids.includes(caller.uid) ||
    (room.visibility === 'public' && !isRemoved) ||
    (room.visibility === 'community' && isCommunityMember && !isRemoved);

  return {
    isCommunityMember,
    isCommunityMod,
    isInvited,
    role,
    canManage,
    accessible,
  };
}

export function getLiveRoomCapabilitiesForClient(): LiveRoomCapabilities {
  return getLiveRoomCapabilities();
}

export async function listDiscoverableLiveRooms(
  caller: VerifiedCaller,
  params: { tab?: string; search?: string; category?: string; communityId?: string }
): Promise<{ rooms: LiveRoomSummary[]; capabilities: LiveRoomCapabilities }> {
  const capabilities = getLiveRoomCapabilities();
  const tab = params.tab || 'all';
  const searchLower = (params.search ?? '').trim().toLowerCase();
  const categoryFilter = (params.category ?? '').trim().toLowerCase();
  const communityFilter = (params.communityId ?? '').trim();

  const roomMap = new Map<string, LiveRoomRecord>();

  const collectRooms = (rows: Array<Record<string, unknown>>) => {
    for (const row of rows) {
      const room = mapRoom(row);
      if (room.id && !roomMap.has(room.id)) {
        roomMap.set(room.id, room);
      }
    }
  };

  // Single-field queries only to avoid requiring composite Firestore indexes
  if (tab === 'all' || tab === 'public') {
    const publicRows = await firestoreRunQuery(
      {
        from: [{ collectionId: 'liveRooms' }],
        where: {
          fieldFilter: {
            field: { fieldPath: 'visibility' },
            op: 'EQUAL',
            value: { stringValue: 'public' },
          },
        },
        limit: 80,
      },
      caller.idToken
    ).catch(() => []);
    collectRooms(publicRows);
  }

  if (tab === 'all' || tab === 'community') {
    if (communityFilter) {
      const commRows = await firestoreRunQuery(
        {
          from: [{ collectionId: 'liveRooms' }],
          where: {
            fieldFilter: {
              field: { fieldPath: 'communityId' },
              op: 'EQUAL',
              value: { stringValue: communityFilter },
            },
          },
          limit: 50,
        },
        caller.idToken
      ).catch(() => []);
      collectRooms(commRows);
    } else {
      const myComms = await firestoreRunQuery(
        {
          from: [{ collectionId: 'userCommunities' }],
          where: {
            fieldFilter: {
              field: { fieldPath: 'uid' },
              op: 'EQUAL',
              value: { stringValue: caller.uid },
            },
          },
          limit: 20,
        },
        caller.idToken
      ).catch(() => []);

      const commIds = myComms
        .map((c) => asString(c.communityId))
        .filter((id) => id.length > 0)
        .slice(0, 10);

      await Promise.all(
        commIds.map(async (cid) => {
          const rows = await firestoreRunQuery(
            {
              from: [{ collectionId: 'liveRooms' }],
              where: {
                fieldFilter: {
                  field: { fieldPath: 'communityId' },
                  op: 'EQUAL',
                  value: { stringValue: cid },
                },
              },
              limit: 20,
            },
            caller.idToken
          ).catch(() => []);
          collectRooms(rows);
        })
      );
    }
  }

  if (tab === 'all' || tab === 'invited') {
    const [hostedRows, invitedRows, coHostRows, modRows] = await Promise.all([
      firestoreRunQuery(
        {
          from: [{ collectionId: 'liveRooms' }],
          where: {
            fieldFilter: {
              field: { fieldPath: 'hostUid' },
              op: 'EQUAL',
              value: { stringValue: caller.uid },
            },
          },
          limit: 40,
        },
        caller.idToken
      ).catch(() => []),
      firestoreRunQuery(
        {
          from: [{ collectionId: 'liveRooms' }],
          where: {
            fieldFilter: {
              field: { fieldPath: 'invitedUids' },
              op: 'ARRAY_CONTAINS',
              value: { stringValue: caller.uid },
            },
          },
          limit: 40,
        },
        caller.idToken
      ).catch(() => []),
      firestoreRunQuery(
        {
          from: [{ collectionId: 'liveRooms' }],
          where: {
            fieldFilter: {
              field: { fieldPath: 'coHostUids' },
              op: 'ARRAY_CONTAINS',
              value: { stringValue: caller.uid },
            },
          },
          limit: 20,
        },
        caller.idToken
      ).catch(() => []),
      firestoreRunQuery(
        {
          from: [{ collectionId: 'liveRooms' }],
          where: {
            fieldFilter: {
              field: { fieldPath: 'moderatorUids' },
              op: 'ARRAY_CONTAINS',
              value: { stringValue: caller.uid },
            },
          },
          limit: 20,
        },
        caller.idToken
      ).catch(() => []),
    ]);
    collectRooms(hostedRows);
    collectRooms(invitedRows);
    collectRooms(coHostRows);
    collectRooms(modRows);
  }

  const hostCache = new Map<string, UserSummary>();
  const filtered: LiveRoomSummary[] = [];

  for (const room of roomMap.values()) {
    if (room.status === 'cancelled') continue;
    if (tab === 'public' && room.visibility !== 'public') continue;
    if (tab === 'community' && room.visibility !== 'community') continue;
    if (communityFilter && room.communityId !== communityFilter) continue;
    if (
      tab === 'invited' &&
      room.hostUid !== caller.uid &&
      !room.coHostUids.includes(caller.uid) &&
      !room.moderatorUids.includes(caller.uid) &&
      !room.invitedUids.includes(caller.uid)
    ) {
      continue;
    }

    // Never expose ended rooms older than 24h in discovery except in invited/hosting tab
    if (room.status === 'ended' && tab !== 'invited') {
      const endedMs = toMs(room.endedAt ?? room.updatedAt);
      if (endedMs > 0 && Date.now() - endedMs > 24 * 3600_000) continue;
    }

    if (categoryFilter && categoryFilter !== 'all' && room.category.toLowerCase() !== categoryFilter) {
      continue;
    }

    if (searchLower) {
      const haystack = `${room.title} ${room.description} ${room.category} ${room.communityName}`.toLowerCase();
      if (!haystack.includes(searchLower)) continue;
    }

    // Hide rooms hosted by users we have a block relationship with (unless we explicitly manage it)
    const isMine = room.hostUid === caller.uid;
    if (!isMine && (await isBlockedEitherWay(caller.uid, room.hostUid, caller.idToken))) {
      continue;
    }

    let hostSummary = hostCache.get(room.hostUid);
    if (!hostSummary) {
      hostSummary = await getUserSummary(room.hostUid, caller.idToken);
      hostCache.set(room.hostUid, hostSummary);
    }

    const isInvited = room.invitedUids.includes(caller.uid);
    const isCommunityMember =
      room.visibility === 'community' && room.communityId
        ? (await getCommunityMembership(room.communityId, caller.uid, caller.idToken)).exists
        : false;
    const isCommunityMod =
      room.visibility === 'community' && room.communityId
        ? ['owner', 'moderator'].includes(
            (await getCommunityMembership(room.communityId, caller.uid, caller.idToken)).role
          )
        : false;
    const role = getEffectiveRoomRole(room, caller.uid, isCommunityMod);

    filtered.push({
      room,
      hostSummary,
      callerRole: isMine || room.activeParticipantUids.includes(caller.uid) || isRoleManager(role) ? role : null,
      isInvited,
      isCommunityMember,
      canManage: isRoleManager(role),
    });
  }

  filtered.sort((a, b) => {
    const rank = (s: LiveRoomStatus) => (s === 'live' ? 0 : s === 'scheduled' ? 1 : 2);
    const rDiff = rank(a.room.status) - rank(b.room.status);
    if (rDiff !== 0) return rDiff;
    if (a.room.status === 'live') {
      return b.room.activeParticipantUids.length - a.room.activeParticipantUids.length;
    }
    if (a.room.status === 'scheduled') {
      return toMs(a.room.scheduledAt) - toMs(b.room.scheduledAt);
    }
    return toMs(b.room.endedAt ?? b.room.updatedAt) - toMs(a.room.endedAt ?? a.room.updatedAt);
  });

  return { rooms: filtered.slice(0, 60), capabilities };
}

export async function createLiveRoom(
  caller: VerifiedCaller,
  input: {
    title: string;
    description: string;
    coverImageUrl: string;
    category: string;
    visibility: LiveRoomVisibility;
    communityId?: string;
    speakingPolicy: LiveRoomSpeakingPolicy;
    participantLimit?: number;
    scheduledAtIso?: string | null;
    startImmediately: boolean;
    invitedUids: string[];
  }
): Promise<{ room: LiveRoomRecord; capabilities: LiveRoomCapabilities }> {
  const capabilities = getLiveRoomCapabilities();
  const maxAllowed = getMaxLiveRoomParticipants();

  let communityId = '';
  let communityName = '';
  let communityVisibility: '' | CommunityVisibility = '';

  if (input.visibility === 'community') {
    const cid = (input.communityId ?? '').trim();
    if (!cid) {
      throw new LiveRoomServiceError(400, 'COMMUNITY_REQUIRED', 'Please choose a community for this room.');
    }
    const cm = await getCommunityMembership(cid, caller.uid, caller.idToken);
    if (!cm.exists) {
      throw new LiveRoomServiceError(403, 'NOT_COMMUNITY_MEMBER', 'You must be a member of this community to create a room.');
    }
    if (cm.communityVisibility === 'private' && cm.role !== 'owner' && cm.role !== 'moderator') {
      throw new LiveRoomServiceError(
        403,
        'COMMUNITY_PERMISSION_DENIED',
        'Only community owners or moderators can create rooms in a private community.'
      );
    }
    communityId = cid;
    communityName = cm.communityName;
    communityVisibility = cm.communityVisibility;
  }

  let scheduledAtDate: Date | null = null;
  if (!input.startImmediately) {
    if (!input.scheduledAtIso) {
      throw new LiveRoomServiceError(400, 'SCHEDULE_REQUIRED', 'Select a start date and time for a scheduled room.');
    }
    const parsed = new Date(input.scheduledAtIso);
    if (Number.isNaN(parsed.getTime()) || parsed.getTime() < Date.now() - 60_000) {
      throw new LiveRoomServiceError(400, 'INVALID_SCHEDULE', 'Scheduled time must be in the future.');
    }
    scheduledAtDate = parsed;
  }

  const effectiveLimit = Math.min(
    maxAllowed,
    Math.max(2, input.participantLimit ?? capabilities.defaultParticipantLimit)
  );

  // Deduplicate and drop blocked invitees
  const cleanInvited: string[] = [];
  for (const uid of new Set(input.invitedUids)) {
    if (!uid || uid === caller.uid) continue;
    const blocked = await isBlockedEitherWay(caller.uid, uid, caller.idToken);
    if (!blocked) cleanInvited.push(uid);
  }

  const roomId = makeId('room');
  const roomName = `riven_room_${roomId}`;
  const status: LiveRoomStatus = input.startImmediately ? 'live' : 'scheduled';
  const hostProfile = await getUserSummary(caller.uid, caller.idToken);

  const docData: Record<string, unknown> = {
    id: roomId,
    title: input.title,
    description: input.description,
    coverImageUrl: input.coverImageUrl,
    category: input.category,
    visibility: input.visibility,
    communityId,
    communityName,
    communityVisibility,
    status,
    speakingPolicy: input.speakingPolicy,
    hostUid: caller.uid,
    coHostUids: [],
    moderatorUids: [],
    speakerUids: [caller.uid],
    activeParticipantUids: [],
    invitedUids: cleanInvited,
    removedUids: [],
    provider: capabilities.provider,
    roomName,
    participantLimit: effectiveLimit,
    endedReason: '',
    createdAt: SERVER_TIMESTAMP,
    updatedAt: SERVER_TIMESTAMP,
    ...(scheduledAtDate ? { scheduledAt: scheduledAtDate } : {}),
    ...(input.startImmediately
      ? { startedAt: SERVER_TIMESTAMP, hostLastHeartbeatAt: SERVER_TIMESTAMP }
      : {}),
  };

  const ops: FirestoreBatchOp[] = [
    {
      type: 'set',
      docPath: `liveRooms/${roomId}`,
      data: docData,
    },
  ];

  const notifyExpires = new Date(Date.now() + 7 * 24 * 3600_000);
  for (const targetUid of cleanInvited) {
    const invId = makeId('rinv');
    ops.push({
      type: 'set',
      docPath: `liveRooms/${roomId}/invitations/${invId}`,
      data: {
        id: invId,
        roomId,
        roomTitle: input.title,
        roomVisibility: input.visibility,
        communityId,
        inviterUid: caller.uid,
        inviterName: hostProfile.displayName,
        inviteeUid: targetUid,
        tokenHash: '',
        suggestedRole: 'listener',
        status: 'pending',
        maxUses: 1,
        usageCount: 0,
        expiresAt: notifyExpires,
        createdAt: SERVER_TIMESTAMP,
        updatedAt: SERVER_TIMESTAMP,
      },
    });
    if (await shouldNotifyUserForLiveRooms(targetUid, caller.idToken)) {
      ops.push(
        buildNotificationOp({
          recipientUid: targetUid,
          senderUid: caller.uid,
          type: 'live_room_invite',
          title: status === 'live' ? `${hostProfile.displayName} invited you to a live room` : `${hostProfile.displayName} invited you to an upcoming room`,
          body: input.title,
          roomId,
        })
      );
    }
  }

  await firestoreCommitWrites(ops, caller.idToken);

  if (cleanInvited.length > 0) {
    emitLiveRoomEventToUsers(cleanInvited, {
      roomId,
      action: 'invited',
      title: input.title,
      status,
    });
  }

  const created = await getRoomOrThrow(roomId, caller.idToken);
  return { room: created, capabilities };
}

export async function getLiveRoomDetail(
  caller: VerifiedCaller,
  roomId: string
): Promise<{
  room: LiveRoomRecord;
  hostSummary: UserSummary;
  participants: LiveRoomParticipantRecord[];
  speakingRequests: SpeakingRequestRecord[];
  invitations: LiveRoomInvitationRecord[];
  moderationLogs: LiveRoomModerationLog[];
  callerRole: LiveRoomRole;
  canManage: boolean;
  isCommunityMember: boolean;
  capabilities: LiveRoomCapabilities;
}> {
  const room = await getRoomOrThrow(roomId, caller.idToken);
  const ctx = await getCallerRoomContext(room, caller);
  if (!ctx.accessible) {
    throw new LiveRoomServiceError(403, 'ROOM_ACCESS_DENIED', 'You do not have permission to view this room.');
  }

  const [hostSummary, participantRows] = await Promise.all([
    getUserSummary(room.hostUid, caller.idToken),
    firestoreRunQuery(
      {
        from: [{ collectionId: 'participants' }],
        limit: 120,
      },
      caller.idToken,
      `liveRooms/${roomId}`
    ).catch(() => []),
  ]);

  const participants = participantRows
    .map((r) => mapParticipant(r, roomId))
    .sort((a, b) => {
      const rank = (role: LiveRoomRole) =>
        role === 'host' ? 0 : role === 'co_host' ? 1 : role === 'moderator' ? 2 : role === 'speaker' ? 3 : 4;
      return rank(a.role) - rank(b.role);
    });

  let speakingRequests: SpeakingRequestRecord[] = [];
  let invitations: LiveRoomInvitationRecord[] = [];
  let moderationLogs: LiveRoomModerationLog[] = [];

  if (ctx.canManage) {
    const [reqRows, invRows, logRows] = await Promise.all([
      firestoreRunQuery({ from: [{ collectionId: 'speakingRequests' }], limit: 60 }, caller.idToken, `liveRooms/${roomId}`).catch(
        () => []
      ),
      firestoreRunQuery({ from: [{ collectionId: 'invitations' }], limit: 60 }, caller.idToken, `liveRooms/${roomId}`).catch(
        () => []
      ),
      firestoreRunQuery({ from: [{ collectionId: 'moderationLogs' }], limit: 50 }, caller.idToken, `liveRooms/${roomId}`).catch(
        () => []
      ),
    ]);
    speakingRequests = reqRows
      .map((r) => mapSpeakingRequest(r, roomId))
      .sort((a, b) => toMs(a.requestedAt) - toMs(b.requestedAt));
    invitations = invRows
      .map((r) => mapInvitation(r, roomId, true))
      .sort((a, b) => toMs(b.createdAt) - toMs(a.createdAt));
    moderationLogs = logRows
      .map((r) => mapModerationLog(r, roomId))
      .sort((a, b) => toMs(b.createdAt) - toMs(a.createdAt));
  } else {
    const [ownReq, ownInvRows] = await Promise.all([
      firestoreGetDoc(`liveRooms/${roomId}/speakingRequests/${caller.uid}`, caller.idToken).catch(() => null),
      firestoreRunQuery(
        {
          from: [{ collectionId: 'invitations' }],
          where: {
            fieldFilter: {
              field: { fieldPath: 'inviteeUid' },
              op: 'EQUAL',
              value: { stringValue: caller.uid },
            },
          },
          limit: 5,
        },
        caller.idToken,
        `liveRooms/${roomId}`
      ).catch(() => []),
    ]);
    if (ownReq) speakingRequests = [mapSpeakingRequest(ownReq, roomId)];
    invitations = ownInvRows.map((r) => mapInvitation(r, roomId, true));
  }

  return {
    room,
    hostSummary,
    participants,
    speakingRequests,
    invitations,
    moderationLogs,
    callerRole: ctx.role,
    canManage: ctx.canManage,
    isCommunityMember: ctx.isCommunityMember,
    capabilities: getLiveRoomCapabilities(),
  };
}

export async function updateLiveRoom(
  caller: VerifiedCaller,
  roomId: string,
  input: {
    title?: string;
    description?: string;
    coverImageUrl?: string;
    category?: string;
    speakingPolicy?: LiveRoomSpeakingPolicy;
    participantLimit?: number;
    scheduledAtIso?: string | null;
  }
): Promise<LiveRoomRecord> {
  const room = await getRoomOrThrow(roomId, caller.idToken);
  const ctx = await getCallerRoomContext(room, caller);
  if (!ctx.canManage) {
    throw new LiveRoomServiceError(403, 'ROOM_PERMISSION_DENIED', 'Only room hosts or moderators can edit this room.');
  }
  if (room.status === 'ended' || room.status === 'cancelled') {
    throw new LiveRoomServiceError(409, 'ROOM_ENDED', 'Ended rooms can no longer be edited.');
  }

  const maxAllowed = getMaxLiveRoomParticipants();
  const patch: Record<string, unknown> = { updatedAt: SERVER_TIMESTAMP };
  if (input.title !== undefined) patch.title = input.title;
  if (input.description !== undefined) patch.description = input.description;
  if (input.coverImageUrl !== undefined) patch.coverImageUrl = input.coverImageUrl;
  if (input.category !== undefined) patch.category = input.category;
  if (input.speakingPolicy !== undefined) patch.speakingPolicy = input.speakingPolicy;
  if (input.participantLimit !== undefined) {
    patch.participantLimit = Math.min(maxAllowed, Math.max(2, input.participantLimit));
  }
  if (input.scheduledAtIso && room.status === 'scheduled') {
    const parsed = new Date(input.scheduledAtIso);
    if (!Number.isNaN(parsed.getTime())) patch.scheduledAt = parsed;
  }

  await firestoreCommitWrites(
    [
      { type: 'update', docPath: `liveRooms/${roomId}`, data: patch },
      buildModLogOp(roomId, caller.uid, '', 'edit_room', 'Updated room details.'),
    ],
    caller.idToken
  );

  emitLiveRoomEventToUsers(room.activeParticipantUids, { roomId, action: 'room_updated' });
  return getRoomOrThrow(roomId, caller.idToken);
}

export async function startScheduledLiveRoom(caller: VerifiedCaller, roomId: string): Promise<LiveRoomRecord> {
  const room = await getRoomOrThrow(roomId, caller.idToken);
  const ctx = await getCallerRoomContext(room, caller);
  if (!ctx.canManage) {
    throw new LiveRoomServiceError(403, 'ROOM_PERMISSION_DENIED', 'Only room hosts or moderators can start this room.');
  }
  if (room.status !== 'scheduled') {
    return room;
  }

  await firestoreCommitWrites(
    [
      {
        type: 'update',
        docPath: `liveRooms/${roomId}`,
        data: {
          status: 'live',
          startedAt: SERVER_TIMESTAMP,
          hostLastHeartbeatAt: SERVER_TIMESTAMP,
          updatedAt: SERVER_TIMESTAMP,
        },
      },
      buildModLogOp(roomId, caller.uid, '', 'edit_room', 'Started scheduled room live.'),
    ],
    caller.idToken
  );

  emitLiveRoomEventToUsers([...room.invitedUids, ...room.activeParticipantUids], {
    roomId,
    action: 'room_started',
    title: room.title,
  });

  return getRoomOrThrow(roomId, caller.idToken);
}

export async function joinLiveRoom(
  caller: VerifiedCaller,
  roomId: string
): Promise<{
  room: LiveRoomRecord;
  participant: LiveRoomParticipantRecord;
  credentials: LiveRoomJoinCredentials;
}> {
  const room = await getRoomOrThrow(roomId, caller.idToken);
  if (room.status === 'ended' || room.status === 'cancelled') {
    throw new LiveRoomServiceError(409, 'ROOM_ENDED', 'This live room has already ended.');
  }
  if (room.status === 'scheduled') {
    throw new LiveRoomServiceError(409, 'ROOM_NOT_LIVE', 'This room is scheduled and has not started yet.');
  }
  if (room.removedUids.includes(caller.uid)) {
    throw new LiveRoomServiceError(403, 'REMOVED_FROM_ROOM', 'You were removed from this room by a moderator.');
  }

  const ctx = await getCallerRoomContext(room, caller);
  if (!ctx.accessible) {
    throw new LiveRoomServiceError(403, 'ROOM_ACCESS_DENIED', 'You do not have permission to join this room.');
  }

  if (await isBlockedEitherWay(caller.uid, room.hostUid, caller.idToken)) {
    throw new LiveRoomServiceError(403, 'USER_BLOCKED', 'You cannot join this room due to a block setting.');
  }

  const alreadyActive = room.activeParticipantUids.includes(caller.uid);
  if (!alreadyActive && room.activeParticipantUids.length >= room.participantLimit) {
    throw new LiveRoomServiceError(409, 'ROOM_FULL', `This room has reached its limit of ${room.participantLimit} participants.`);
  }

  const role: LiveRoomRole =
    room.visibility === 'community' &&
    room.speakingPolicy === 'open_community' &&
    ctx.isCommunityMember &&
    ctx.role === 'listener'
      ? 'speaker'
      : ctx.role;

  const canPublish = canPublishForRole(role);
  const profile = await getUserSummary(caller.uid, caller.idToken);
  const existingPart = await firestoreGetDoc(
    `liveRooms/${roomId}/participants/${caller.uid}`,
    caller.idToken
  ).catch(() => null);

  const ops: FirestoreBatchOp[] = [
    {
      type: 'set',
      docPath: `liveRooms/${roomId}/participants/${caller.uid}`,
      data: {
        roomId,
        uid: caller.uid,
        displayName: profile.displayName,
        username: profile.username,
        avatarUrl: profile.avatarUrl,
        role,
        status: 'joined',
        audioMuted: existingPart ? asBool(existingPart.audioMuted, true) : true,
        isSpeaking: false,
        handRaised: false,
        joinedAt: SERVER_TIMESTAMP,
        lastHeartbeatAt: SERVER_TIMESTAMP,
        updatedAt: SERVER_TIMESTAMP,
      },
    },
    {
      type: 'update',
      docPath: `liveRooms/${roomId}`,
      data: {
        updatedAt: SERVER_TIMESTAMP,
        ...(room.hostUid === caller.uid ? { hostLastHeartbeatAt: SERVER_TIMESTAMP } : {}),
      },
      arrayUnion: {
        activeParticipantUids: [caller.uid],
        ...(role === 'speaker' && !room.speakerUids.includes(caller.uid) ? { speakerUids: [caller.uid] } : {}),
      },
    },
  ];

  await firestoreCommitWrites(ops, caller.idToken);

  const credentials = await mintRoomCredentials(room, caller.uid, profile.displayName, canPublish);

  emitLiveRoomEventToUsers(
    [...room.activeParticipantUids, caller.uid],
    {
      roomId,
      action: 'participant_joined',
      uid: caller.uid,
      role,
    }
  );

  const updatedRoom = await getRoomOrThrow(roomId, caller.idToken);
  const partDoc = await firestoreGetDoc(`liveRooms/${roomId}/participants/${caller.uid}`, caller.idToken);
  const participant = partDoc
    ? mapParticipant(partDoc, roomId)
    : {
        roomId,
        uid: caller.uid,
        displayName: profile.displayName,
        username: profile.username,
        avatarUrl: profile.avatarUrl,
        role,
        status: 'joined' as const,
        audioMuted: true,
        isSpeaking: false,
        handRaised: false,
      };

  return { room: updatedRoom, participant, credentials };
}

async function mintRoomCredentials(
  room: LiveRoomRecord,
  uid: string,
  displayName: string,
  canPublish: boolean
): Promise<LiveRoomJoinCredentials> {
  const iceServers = getWebRtcIceServers();
  const expiresAtIso = new Date(Date.now() + 30 * 60_000).toISOString();

  if (room.provider === 'livekit') {
    try {
      const lk = await mintLiveKitLiveRoomToken({
        roomName: room.roomName,
        participantUid: uid,
        participantName: displayName,
        canPublish,
      });
      return {
        provider: 'livekit',
        roomName: room.roomName,
        canPublish,
        livekitUrl: lk.livekitUrl,
        livekitToken: lk.token,
        iceServers,
        expiresAtIso: lk.expiresAtIso,
      };
    } catch {
      // Fallback transparently to WebRTC mesh if LiveKit env vars disappeared after room creation
    }
  }

  return {
    provider: 'webrtc_p2p',
    roomName: room.roomName,
    canPublish,
    iceServers,
    expiresAtIso,
  };
}

export async function refreshRoomCredentials(
  caller: VerifiedCaller,
  roomId: string
): Promise<LiveRoomJoinCredentials> {
  const room = await getRoomOrThrow(roomId, caller.idToken);
  if (room.status !== 'live') {
    throw new LiveRoomServiceError(409, 'ROOM_NOT_LIVE', 'Room is not live.');
  }
  const ctx = await getCallerRoomContext(room, caller);
  if (!ctx.accessible || room.removedUids.includes(caller.uid)) {
    throw new LiveRoomServiceError(403, 'ROOM_ACCESS_DENIED', 'Access denied.');
  }
  const profile = await getUserSummary(caller.uid, caller.idToken);
  return mintRoomCredentials(room, caller.uid, profile.displayName, canPublishForRole(ctx.role));
}

export async function leaveLiveRoom(caller: VerifiedCaller, roomId: string): Promise<{ left: true }> {
  const room = await firestoreGetDoc(`liveRooms/${roomId}`, caller.idToken).catch(() => null);
  if (!room) return { left: true };
  const mapped = mapRoom(room, roomId);

  const ops: FirestoreBatchOp[] = [
    {
      type: 'update',
      docPath: `liveRooms/${roomId}/participants/${caller.uid}`,
      data: {
        status: 'left',
        audioMuted: true,
        isSpeaking: false,
        handRaised: false,
        leftAt: SERVER_TIMESTAMP,
        updatedAt: SERVER_TIMESTAMP,
      },
    },
  ];

  if (mapped.status === 'live') {
    ops.push({
      type: 'update',
      docPath: `liveRooms/${roomId}`,
      data: { updatedAt: SERVER_TIMESTAMP },
      arrayRemove: {
        activeParticipantUids: [caller.uid],
      },
    });
  }

  await firestoreCommitWrites(ops, caller.idToken).catch(() => undefined);

  emitLiveRoomEventToUsers(
    mapped.activeParticipantUids.filter((id) => id !== caller.uid),
    {
      roomId,
      action: 'participant_left',
      uid: caller.uid,
    }
  );

  return { left: true };
}

export async function heartbeatLiveRoom(
  caller: VerifiedCaller,
  roomId: string
): Promise<{ ok: true; status: LiveRoomStatus; hostTransferredTo?: string }> {
  const room = await getRoomOrThrow(roomId, caller.idToken);
  if (room.status !== 'live') {
    return { ok: true, status: room.status };
  }

  const isHost = room.hostUid === caller.uid;
  const ops: FirestoreBatchOp[] = [
    {
      type: 'update',
      docPath: `liveRooms/${roomId}/participants/${caller.uid}`,
      data: {
        lastHeartbeatAt: SERVER_TIMESTAMP,
        updatedAt: SERVER_TIMESTAMP,
      },
    },
  ];

  let hostTransferredTo: string | undefined;

  if (isHost) {
    ops.push({
      type: 'update',
      docPath: `liveRooms/${roomId}`,
      data: {
        hostLastHeartbeatAt: SERVER_TIMESTAMP,
        updatedAt: SERVER_TIMESTAMP,
      },
    });
  } else {
    const lastHostMs = toMs(room.hostLastHeartbeatAt ?? room.startedAt);
    const staleMs = lastHostMs > 0 ? Date.now() - lastHostMs : 0;

    if (
      staleMs > HOST_STALE_TRANSFER_MS &&
      room.coHostUids.includes(caller.uid) &&
      room.activeParticipantUids.includes(caller.uid)
    ) {
      hostTransferredTo = caller.uid;
      ops.push(
        {
          type: 'update',
          docPath: `liveRooms/${roomId}`,
          data: {
            hostUid: caller.uid,
            hostLastHeartbeatAt: SERVER_TIMESTAMP,
            updatedAt: SERVER_TIMESTAMP,
          },
          arrayRemove: {
            coHostUids: [caller.uid],
          },
        },
        {
          type: 'update',
          docPath: `liveRooms/${roomId}/participants/${caller.uid}`,
          data: {
            role: 'host',
            updatedAt: SERVER_TIMESTAMP,
          },
        },
        buildModLogOp(
          roomId,
          caller.uid,
          caller.uid,
          'host_transferred',
          'Auto-transferred host role after host heartbeat timed out.'
        )
      );
    } else if (
      staleMs > HOST_STALE_END_MS &&
      room.coHostUids.every((id) => !room.activeParticipantUids.includes(id)) &&
      room.activeParticipantUids.includes(caller.uid)
    ) {
      ops.push(
        {
          type: 'update',
          docPath: `liveRooms/${roomId}`,
          data: {
            status: 'ended',
            activeParticipantUids: [],
            endedAt: SERVER_TIMESTAMP,
            endedReason: 'Host disconnected',
            updatedAt: SERVER_TIMESTAMP,
          },
        },
        buildModLogOp(roomId, caller.uid, '', 'end_room', 'Room ended automatically after host disconnect.')
      );
    }
  }

  await firestoreCommitWrites(ops, caller.idToken);

  if (hostTransferredTo) {
    emitLiveRoomEventToUsers(room.activeParticipantUids, {
      roomId,
      action: 'host_transferred',
      hostUid: hostTransferredTo,
    });
  }

  const finalStatus: LiveRoomStatus =
    ops.some((op) => op.data && op.data.status === 'ended') ? 'ended' : room.status;
  return { ok: true, status: finalStatus, ...(hostTransferredTo ? { hostTransferredTo } : {}) };
}

export async function endLiveRoom(
  caller: VerifiedCaller,
  roomId: string,
  reason?: string
): Promise<{ ended: true }> {
  const room = await getRoomOrThrow(roomId, caller.idToken);
  const ctx = await getCallerRoomContext(room, caller);
  if (!ctx.canManage) {
    throw new LiveRoomServiceError(403, 'ROOM_PERMISSION_DENIED', 'Only the host or moderators can end this room.');
  }
  if (room.status === 'ended' || room.status === 'cancelled') {
    return { ended: true };
  }

  const nextStatus: LiveRoomStatus = room.status === 'scheduled' ? 'cancelled' : 'ended';
  const endedReason = (reason ?? (nextStatus === 'cancelled' ? 'Cancelled by host' : 'Ended by host')).slice(0, 140);

  const ops: FirestoreBatchOp[] = [
    {
      type: 'update',
      docPath: `liveRooms/${roomId}`,
      data: {
        status: nextStatus,
        activeParticipantUids: [],
        endedAt: SERVER_TIMESTAMP,
        endedReason,
        updatedAt: SERVER_TIMESTAMP,
      },
    },
    buildModLogOp(roomId, caller.uid, '', 'end_room', endedReason),
  ];

  for (const uid of room.activeParticipantUids) {
    ops.push({
      type: 'update',
      docPath: `liveRooms/${roomId}/participants/${uid}`,
      data: {
        status: 'left',
        audioMuted: true,
        isSpeaking: false,
        handRaised: false,
        leftAt: SERVER_TIMESTAMP,
        updatedAt: SERVER_TIMESTAMP,
      },
    });
  }

  // Purge ephemeral signals (manager can delete any signal)
  const signalRows = await firestoreRunQuery(
    { from: [{ collectionId: 'signals' }], limit: 200 },
    caller.idToken,
    `liveRooms/${roomId}`
  ).catch(() => []);
  for (const s of signalRows) {
    const sid = asString(s.id, asString(s._id));
    if (sid) {
      ops.push({ type: 'delete', docPath: `liveRooms/${roomId}/signals/${sid}` });
    }
  }

  await firestoreCommitWrites(ops, caller.idToken);

  emitLiveRoomEventToUsers(
    [...room.activeParticipantUids, ...room.invitedUids],
    {
      roomId,
      action: 'room_ended',
      reason: endedReason,
      status: nextStatus,
    }
  );

  return { ended: true };
}

export async function updateRoomRole(
  caller: VerifiedCaller,
  roomId: string,
  targetUid: string,
  nextRole: 'co_host' | 'moderator' | 'speaker' | 'listener'
): Promise<{ ok: true; role: LiveRoomRole }> {
  const room = await getRoomOrThrow(roomId, caller.idToken);
  const ctx = await getCallerRoomContext(room, caller);
  if (!ctx.canManage) {
    throw new LiveRoomServiceError(403, 'ROOM_PERMISSION_DENIED', 'Only hosts or moderators can change roles.');
  }
  if (targetUid === room.hostUid) {
    throw new LiveRoomServiceError(409, 'CANNOT_DEMOTE_HOST', 'The room host role cannot be modified here.');
  }
  if ((nextRole === 'co_host' || nextRole === 'moderator') && ctx.role !== 'host' && ctx.role !== 'co_host') {
    throw new LiveRoomServiceError(
      403,
      'HOST_ONLY_PROMOTION',
      'Only the host or a co-host can assign co-hosts or moderators.'
    );
  }
  if (ctx.role === 'moderator' && (room.coHostUids.includes(targetUid) || room.moderatorUids.includes(targetUid))) {
    throw new LiveRoomServiceError(403, 'INSUFFICIENT_ROLE', 'Moderators cannot change co-host or moderator roles.');
  }

  const coHostUids = room.coHostUids.filter((u) => u !== targetUid);
  const moderatorUids = room.moderatorUids.filter((u) => u !== targetUid);
  const speakerUids = room.speakerUids.filter((u) => u !== targetUid);

  if (nextRole === 'co_host') coHostUids.push(targetUid);
  if (nextRole === 'moderator') moderatorUids.push(targetUid);
  if (nextRole === 'speaker') speakerUids.push(targetUid);

  const action: LiveRoomModerationAction =
    nextRole === 'co_host'
      ? 'promote_co_host'
      : nextRole === 'moderator'
      ? 'promote_moderator'
      : nextRole === 'speaker'
      ? 'approve_speaker'
      : 'demote_role';

  const ops: FirestoreBatchOp[] = [
    {
      type: 'update',
      docPath: `liveRooms/${roomId}`,
      data: {
        coHostUids,
        moderatorUids,
        speakerUids,
        updatedAt: SERVER_TIMESTAMP,
      },
    },
    {
      type: 'update',
      docPath: `liveRooms/${roomId}/participants/${targetUid}`,
      data: {
        role: nextRole,
        ...(canPublishForRole(nextRole) ? { handRaised: false } : { audioMuted: true, isSpeaking: false }),
        updatedAt: SERVER_TIMESTAMP,
      },
    },
    buildModLogOp(roomId, caller.uid, targetUid, action, `Set role to ${nextRole}.`),
  ];

  if (nextRole !== 'listener' && (await shouldNotifyUserForLiveRooms(targetUid, caller.idToken))) {
    ops.push(
      buildNotificationOp({
        recipientUid: targetUid,
        senderUid: caller.uid,
        type: 'live_room_speaker',
        title: `Room role updated in ${room.title}`,
        body: `You are now a ${nextRole.replace('_', '-')} in this room.`,
        roomId,
      })
    );
  }

  await firestoreCommitWrites(ops, caller.idToken);

  emitLiveRoomEventToUsers([...room.activeParticipantUids, targetUid], {
    roomId,
    action: 'role_changed',
    uid: targetUid,
    role: nextRole,
    canPublish: canPublishForRole(nextRole),
  });

  return { ok: true, role: nextRole };
}

export async function raiseHand(
  caller: VerifiedCaller,
  roomId: string,
  note = ''
): Promise<{ request: SpeakingRequestRecord }> {
  const room = await getRoomOrThrow(roomId, caller.idToken);
  if (room.status !== 'live') {
    throw new LiveRoomServiceError(409, 'ROOM_NOT_LIVE', 'Room is not currently live.');
  }
  const ctx = await getCallerRoomContext(room, caller);
  if (!ctx.accessible || room.removedUids.includes(caller.uid)) {
    throw new LiveRoomServiceError(403, 'ROOM_ACCESS_DENIED', 'Access denied.');
  }
  if (room.speakingPolicy === 'invited_only' && !ctx.canManage) {
    throw new LiveRoomServiceError(403, 'INVITED_SPEAKERS_ONLY', 'This room only allows invited speakers.');
  }
  if (canPublishForRole(ctx.role)) {
    throw new LiveRoomServiceError(409, 'ALREADY_SPEAKER', 'You already have permission to speak.');
  }

  const profile = await getUserSummary(caller.uid, caller.idToken);
  const existing = await firestoreGetDoc(
    `liveRooms/${roomId}/speakingRequests/${caller.uid}`,
    caller.idToken
  ).catch(() => null);

  if (existing && asString(existing.status) === 'pending') {
    return { request: mapSpeakingRequest(existing, roomId) };
  }

  const ops: FirestoreBatchOp[] = [
    existing
      ? {
          type: 'update',
          docPath: `liveRooms/${roomId}/speakingRequests/${caller.uid}`,
          data: {
            status: 'pending',
            note: note.slice(0, 160),
            reviewedBy: '',
            requestedAt: SERVER_TIMESTAMP,
            updatedAt: SERVER_TIMESTAMP,
          },
        }
      : {
          type: 'set',
          docPath: `liveRooms/${roomId}/speakingRequests/${caller.uid}`,
          data: {
            id: caller.uid,
            roomId,
            uid: caller.uid,
            displayName: profile.displayName,
            username: profile.username,
            avatarUrl: profile.avatarUrl,
            status: 'pending',
            reviewedBy: '',
            note: note.slice(0, 160),
            requestedAt: SERVER_TIMESTAMP,
            updatedAt: SERVER_TIMESTAMP,
          },
        },
    {
      type: 'update',
      docPath: `liveRooms/${roomId}/participants/${caller.uid}`,
      data: { handRaised: true, updatedAt: SERVER_TIMESTAMP },
    },
  ];

  await firestoreCommitWrites(ops, caller.idToken);

  emitLiveRoomEventToUsers([room.hostUid, ...room.coHostUids, ...room.moderatorUids, caller.uid], {
    roomId,
    action: 'hand_raised',
    uid: caller.uid,
    displayName: profile.displayName,
  });

  const saved = await firestoreGetDoc(`liveRooms/${roomId}/speakingRequests/${caller.uid}`, caller.idToken);
  return {
    request: saved
      ? mapSpeakingRequest(saved, roomId)
      : {
          id: caller.uid,
          roomId,
          uid: caller.uid,
          displayName: profile.displayName,
          username: profile.username,
          avatarUrl: profile.avatarUrl,
          status: 'pending',
          reviewedBy: '',
          note,
        },
  };
}

export async function cancelSpeakingRequest(caller: VerifiedCaller, roomId: string): Promise<{ ok: true }> {
  const room = await getRoomOrThrow(roomId, caller.idToken);
  const existing = await firestoreGetDoc(
    `liveRooms/${roomId}/speakingRequests/${caller.uid}`,
    caller.idToken
  ).catch(() => null);

  const ops: FirestoreBatchOp[] = [
    {
      type: 'update',
      docPath: `liveRooms/${roomId}/participants/${caller.uid}`,
      data: { handRaised: false, updatedAt: SERVER_TIMESTAMP },
    },
  ];

  if (existing && asString(existing.status) === 'pending') {
    ops.push({
      type: 'update',
      docPath: `liveRooms/${roomId}/speakingRequests/${caller.uid}`,
      data: { status: 'cancelled', updatedAt: SERVER_TIMESTAMP },
    });
  }

  await firestoreCommitWrites(ops, caller.idToken);
  emitLiveRoomEventToUsers([room.hostUid, ...room.coHostUids, ...room.moderatorUids, caller.uid], {
    roomId,
    action: 'hand_lowered',
    uid: caller.uid,
  });
  return { ok: true };
}

export async function reviewSpeakingRequest(
  caller: VerifiedCaller,
  roomId: string,
  targetUid: string,
  decision: 'approve' | 'reject'
): Promise<{ ok: true }> {
  const room = await getRoomOrThrow(roomId, caller.idToken);
  const ctx = await getCallerRoomContext(room, caller);
  if (!ctx.canManage) {
    throw new LiveRoomServiceError(403, 'ROOM_PERMISSION_DENIED', 'Only hosts or moderators can review speaking requests.');
  }

  const ops: FirestoreBatchOp[] = [
    {
      type: 'update',
      docPath: `liveRooms/${roomId}/speakingRequests/${targetUid}`,
      data: {
        status: decision === 'approve' ? 'approved' : 'rejected',
        reviewedBy: caller.uid,
        reviewedAt: SERVER_TIMESTAMP,
        updatedAt: SERVER_TIMESTAMP,
      },
    },
    {
      type: 'update',
      docPath: `liveRooms/${roomId}/participants/${targetUid}`,
      data: {
        handRaised: false,
        ...(decision === 'approve' ? { role: 'speaker' } : {}),
        updatedAt: SERVER_TIMESTAMP,
      },
    },
    buildModLogOp(
      roomId,
      caller.uid,
      targetUid,
      decision === 'approve' ? 'approve_speaker' : 'reject_speaker',
      decision === 'approve' ? 'Approved speaking request.' : 'Declined speaking request.'
    ),
  ];

  if (decision === 'approve') {
    ops.push({
      type: 'update',
      docPath: `liveRooms/${roomId}`,
      data: { updatedAt: SERVER_TIMESTAMP },
      arrayUnion: { speakerUids: [targetUid] },
    });
  }

  if (await shouldNotifyUserForLiveRooms(targetUid, caller.idToken)) {
    ops.push(
      buildNotificationOp({
        recipientUid: targetUid,
        senderUid: caller.uid,
        type: 'live_room_speaker',
        title: decision === 'approve' ? 'You were invited to speak' : 'Speaking request declined',
        body:
          decision === 'approve'
            ? `You can now unmute and speak in "${room.title}".`
            : `Your request to speak in "${room.title}" was declined.`,
        roomId,
      })
    );
  }

  await firestoreCommitWrites(ops, caller.idToken);

  emitLiveRoomEventToUsers([...room.activeParticipantUids, targetUid], {
    roomId,
    action: decision === 'approve' ? 'role_changed' : 'speaking_rejected',
    uid: targetUid,
    role: decision === 'approve' ? 'speaker' : 'listener',
    canPublish: decision === 'approve',
  });

  return { ok: true };
}

export async function leaveSpeakerStage(caller: VerifiedCaller, roomId: string): Promise<{ ok: true }> {
  const room = await getRoomOrThrow(roomId, caller.idToken);
  if (room.hostUid === caller.uid) {
    throw new LiveRoomServiceError(409, 'HOST_CANNOT_STEP_DOWN', 'The host stays on stage until ending the room.');
  }
  await firestoreCommitWrites(
    [
      {
        type: 'update',
        docPath: `liveRooms/${roomId}`,
        data: { updatedAt: SERVER_TIMESTAMP },
        arrayRemove: { speakerUids: [caller.uid] },
      },
      {
        type: 'update',
        docPath: `liveRooms/${roomId}/participants/${caller.uid}`,
        data: {
          role: 'listener',
          audioMuted: true,
          isSpeaking: false,
          handRaised: false,
          updatedAt: SERVER_TIMESTAMP,
        },
      },
    ],
    caller.idToken
  );

  emitLiveRoomEventToUsers([...room.activeParticipantUids, caller.uid], {
    roomId,
    action: 'role_changed',
    uid: caller.uid,
    role: 'listener',
    canPublish: false,
  });
  return { ok: true };
}

export async function moderateParticipant(
  caller: VerifiedCaller,
  roomId: string,
  targetUid: string,
  action: 'mute' | 'remove' | 'revoke_speaker',
  reason = ''
): Promise<{ ok: true }> {
  const room = await getRoomOrThrow(roomId, caller.idToken);
  const ctx = await getCallerRoomContext(room, caller);
  if (!ctx.canManage) {
    throw new LiveRoomServiceError(403, 'ROOM_PERMISSION_DENIED', 'Only hosts or moderators can moderate participants.');
  }
  if (targetUid === room.hostUid) {
    throw new LiveRoomServiceError(409, 'CANNOT_MODERATE_HOST', 'Moderators cannot moderate the room host.');
  }
  if (ctx.role === 'moderator' && room.coHostUids.includes(targetUid)) {
    throw new LiveRoomServiceError(403, 'INSUFFICIENT_ROLE', 'Moderators cannot moderate a co-host.');
  }

  const ops: FirestoreBatchOp[] = [];
  if (action === 'mute') {
    ops.push(
      {
        type: 'update',
        docPath: `liveRooms/${roomId}/participants/${targetUid}`,
        data: { audioMuted: true, isSpeaking: false, updatedAt: SERVER_TIMESTAMP },
      },
      buildModLogOp(roomId, caller.uid, targetUid, 'mute_participant', reason || 'Muted participant mic.')
    );
    emitLiveRoomEventToUsers([...room.activeParticipantUids, targetUid], {
      roomId,
      action: 'force_mute',
      uid: targetUid,
    });
  } else if (action === 'revoke_speaker') {
    ops.push(
      {
        type: 'update',
        docPath: `liveRooms/${roomId}`,
        data: { updatedAt: SERVER_TIMESTAMP },
        arrayRemove: { speakerUids: [targetUid] },
      },
      {
        type: 'update',
        docPath: `liveRooms/${roomId}/participants/${targetUid}`,
        data: { role: 'listener', audioMuted: true, isSpeaking: false, handRaised: false, updatedAt: SERVER_TIMESTAMP },
      },
      buildModLogOp(roomId, caller.uid, targetUid, 'revoke_speaker', reason || 'Moved back to listeners.')
    );
    emitLiveRoomEventToUsers([...room.activeParticipantUids, targetUid], {
      roomId,
      action: 'role_changed',
      uid: targetUid,
      role: 'listener',
      canPublish: false,
    });
  } else {
    ops.push(
      {
        type: 'update',
        docPath: `liveRooms/${roomId}`,
        data: { updatedAt: SERVER_TIMESTAMP },
        arrayRemove: {
          activeParticipantUids: [targetUid],
          speakerUids: [targetUid],
          coHostUids: [targetUid],
          moderatorUids: [targetUid],
        },
        arrayUnion: { removedUids: [targetUid] },
      },
      {
        type: 'update',
        docPath: `liveRooms/${roomId}/participants/${targetUid}`,
        data: {
          status: 'removed',
          role: 'listener',
          audioMuted: true,
          isSpeaking: false,
          handRaised: false,
          leftAt: SERVER_TIMESTAMP,
          updatedAt: SERVER_TIMESTAMP,
        },
      },
      buildModLogOp(roomId, caller.uid, targetUid, 'remove_participant', reason || 'Removed from room.')
    );
    emitLiveRoomEventToUsers([...room.activeParticipantUids, targetUid], {
      roomId,
      action: 'participant_removed',
      uid: targetUid,
    });
  }

  await firestoreCommitWrites(ops, caller.idToken);
  return { ok: true };
}

export async function createRoomInvitations(
  caller: VerifiedCaller,
  roomId: string,
  input: {
    targetUids: string[];
    createShareLink: boolean;
    suggestedRole: 'listener' | 'speaker' | 'co_host' | 'moderator';
    maxUses: number;
    expiresInHours: number;
  }
): Promise<{ invitations: LiveRoomInvitationRecord[]; shareUrl?: string; shareInviteId?: string }> {
  const room = await getRoomOrThrow(roomId, caller.idToken);
  const ctx = await getCallerRoomContext(room, caller);
  const canInviteAsPublicParticipant =
    room.visibility === 'public' &&
    room.activeParticipantUids.includes(caller.uid) &&
    input.suggestedRole === 'listener' &&
    !input.createShareLink;

  if (!ctx.canManage && !canInviteAsPublicParticipant) {
    throw new LiveRoomServiceError(403, 'INVITE_PERMISSION_DENIED', 'You do not have permission to invite people to this room.');
  }

  const profile = await getUserSummary(caller.uid, caller.idToken);
  const expiresAt = new Date(Date.now() + input.expiresInHours * 3600_000);
  const ops: FirestoreBatchOp[] = [];
  const createdIds: string[] = [];
  const notifiedUids: string[] = [];

  for (const targetUid of new Set(input.targetUids)) {
    if (!targetUid || targetUid === caller.uid) continue;
    if (await isBlockedEitherWay(caller.uid, targetUid, caller.idToken)) continue;
    const invId = makeId('rinv');
    createdIds.push(invId);
    notifiedUids.push(targetUid);
    ops.push({
      type: 'set',
      docPath: `liveRooms/${roomId}/invitations/${invId}`,
      data: {
        id: invId,
        roomId,
        roomTitle: room.title,
        roomVisibility: room.visibility,
        communityId: room.communityId,
        inviterUid: caller.uid,
        inviterName: profile.displayName,
        inviteeUid: targetUid,
        tokenHash: '',
        suggestedRole: ctx.canManage ? input.suggestedRole : 'listener',
        status: 'pending',
        maxUses: 1,
        usageCount: 0,
        expiresAt,
        createdAt: SERVER_TIMESTAMP,
        updatedAt: SERVER_TIMESTAMP,
      },
    });
    if (await shouldNotifyUserForLiveRooms(targetUid, caller.idToken)) {
      ops.push(
        buildNotificationOp({
          recipientUid: targetUid,
          senderUid: caller.uid,
          type: 'live_room_invite',
          title: `${profile.displayName} invited you to a live room`,
          body: room.title,
          roomId,
        })
      );
    }
  }

  if (ctx.canManage && notifiedUids.length > 0) {
    ops.push({
      type: 'update',
      docPath: `liveRooms/${roomId}`,
      data: { updatedAt: SERVER_TIMESTAMP },
      arrayUnion: {
        invitedUids: notifiedUids,
      },
    });
  }

  let shareUrl: string | undefined;
  let shareInviteId: string | undefined;
  if (input.createShareLink && ctx.canManage) {
    const rawToken = randomBytes(20).toString('base64url');
    const tokenHash = hashToken(rawToken);
    shareInviteId = makeId('rlnk');
    createdIds.push(shareInviteId);
    ops.push({
      type: 'set',
      docPath: `liveRooms/${roomId}/invitations/${shareInviteId}`,
      data: {
        id: shareInviteId,
        roomId,
        roomTitle: room.title,
        roomVisibility: room.visibility,
        communityId: room.communityId,
        inviterUid: caller.uid,
        inviterName: profile.displayName,
        inviteeUid: '',
        tokenHash,
        suggestedRole: input.suggestedRole,
        status: 'pending',
        maxUses: input.maxUses,
        usageCount: 0,
        expiresAt,
        createdAt: SERVER_TIMESTAMP,
        updatedAt: SERVER_TIMESTAMP,
      },
    });
    shareUrl = `/rooms/${roomId}?invite=${encodeURIComponent(shareInviteId)}&t=${encodeURIComponent(rawToken)}`;
  }

  await firestoreCommitWrites(ops, caller.idToken);

  if (notifiedUids.length > 0) {
    emitLiveRoomEventToUsers(notifiedUids, {
      roomId,
      action: 'invited',
      title: room.title,
      status: room.status,
    });
  }

  const invitations: LiveRoomInvitationRecord[] = [];
  for (const id of createdIds) {
    const doc = await firestoreGetDoc(`liveRooms/${roomId}/invitations/${id}`, caller.idToken).catch(() => null);
    if (doc) invitations.push(mapInvitation(doc, roomId, true));
  }

  return { invitations, ...(shareUrl ? { shareUrl, shareInviteId } : {}) };
}

export async function respondToInvitation(
  caller: VerifiedCaller,
  roomId: string,
  inviteId: string,
  decision: 'accept' | 'decline',
  rawToken?: string
): Promise<{ status: string; roomId: string }> {
  const rawInvite = await firestoreGetDoc(`liveRooms/${roomId}/invitations/${inviteId}`, caller.idToken);
  if (!rawInvite) {
    throw new LiveRoomServiceError(404, 'INVITE_NOT_FOUND', 'Invitation not found or expired.');
  }
  const invite = mapInvitation(rawInvite, roomId, false);

  if (invite.status !== 'pending') {
    throw new LiveRoomServiceError(409, 'INVITE_INACTIVE', `This invitation is ${invite.status}.`);
  }
  if (toMs(invite.expiresAt) > 0 && toMs(invite.expiresAt) <= Date.now()) {
    throw new LiveRoomServiceError(410, 'INVITE_EXPIRED', 'This invitation has expired.');
  }

  if (invite.tokenHash) {
    // Shareable token invite
    if (!rawToken) {
      throw new LiveRoomServiceError(403, 'INVITE_TOKEN_REQUIRED', 'Missing invitation link token.');
    }
    if (!safeHashEqual(invite.tokenHash, hashToken(rawToken))) {
      throw new LiveRoomServiceError(403, 'INVITE_TOKEN_INVALID', 'Invalid invitation link.');
    }
    if (invite.usageCount >= invite.maxUses) {
      throw new LiveRoomServiceError(410, 'INVITE_EXHAUSTED', 'This invitation link has reached its maximum uses.');
    }
    if (decision === 'decline') {
      return { status: 'declined', roomId };
    }

    await firestoreCommitWrites(
      [
        {
          type: 'update',
          docPath: `liveRooms/${roomId}/invitations/${inviteId}`,
          data: {
            usageCount: invite.usageCount + 1,
            updatedAt: SERVER_TIMESTAMP,
          },
        },
        {
          type: 'set',
          docPath: `liveRooms/${roomId}/invitations/accepted_${caller.uid}`,
          data: {
            id: `accepted_${caller.uid}`,
            roomId,
            roomTitle: invite.roomTitle,
            roomVisibility: invite.roomVisibility,
            communityId: invite.communityId,
            inviterUid: invite.inviterUid,
            inviterName: invite.inviterName,
            inviteeUid: caller.uid,
            tokenHash: '',
            sourceInviteId: inviteId,
            suggestedRole: invite.suggestedRole,
            status: 'accepted',
            maxUses: 1,
            usageCount: 1,
            expiresAt: invite.expiresAt,
            createdAt: SERVER_TIMESTAMP,
            updatedAt: SERVER_TIMESTAMP,
          },
        },
      ],
      caller.idToken
    );

    return { status: 'accepted', roomId };
  }

  // Direct user invite
  if (invite.inviteeUid !== caller.uid) {
    throw new LiveRoomServiceError(403, 'INVITE_NOT_FOR_YOU', 'This invitation belongs to another user.');
  }

  await firestoreCommitWrites(
    [
      {
        type: 'update',
        docPath: `liveRooms/${roomId}/invitations/${inviteId}`,
        data: {
          status: decision === 'accept' ? 'accepted' : 'declined',
          usageCount: decision === 'accept' ? 1 : 0,
          updatedAt: SERVER_TIMESTAMP,
        },
      },
    ],
    caller.idToken
  );

  return { status: decision === 'accept' ? 'accepted' : 'declined', roomId };
}

export async function revokeInvitation(
  caller: VerifiedCaller,
  roomId: string,
  inviteId: string
): Promise<{ revoked: true }> {
  const room = await getRoomOrThrow(roomId, caller.idToken);
  const ctx = await getCallerRoomContext(room, caller);
  if (!ctx.canManage) {
    throw new LiveRoomServiceError(403, 'ROOM_PERMISSION_DENIED', 'Only hosts or moderators can revoke invitations.');
  }

  await firestoreCommitWrites(
    [
      {
        type: 'update',
        docPath: `liveRooms/${roomId}/invitations/${inviteId}`,
        data: { status: 'revoked', updatedAt: SERVER_TIMESTAMP },
      },
      buildModLogOp(roomId, caller.uid, '', 'revoke_invite', `Revoked invitation ${inviteId}.`),
    ],
    caller.idToken
  );

  return { revoked: true };
}

export async function relayRoomSignal(
  caller: VerifiedCaller,
  roomId: string,
  input: { toUid: string; kind: 'offer' | 'answer' | 'ice' | 'renegotiate' | 'hangup'; payloadJson: string }
): Promise<{ signalId: string }> {
  const room = await getRoomOrThrow(roomId, caller.idToken);
  if (!room.activeParticipantUids.includes(caller.uid) || !room.activeParticipantUids.includes(input.toUid)) {
    throw new LiveRoomServiceError(403, 'SIGNAL_NOT_ALLOWED', 'Both participants must be joined to relay signaling.');
  }
  if (await isBlockedEitherWay(caller.uid, input.toUid, caller.idToken)) {
    throw new LiveRoomServiceError(403, 'USER_BLOCKED', 'Cannot exchange signals with a blocked user.');
  }

  const signalId = makeId('rsig');
  await firestoreCommitWrites(
    [
      {
        type: 'set',
        docPath: `liveRooms/${roomId}/signals/${signalId}`,
        data: {
          id: signalId,
          roomId,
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

  emitLiveRoomEventToUsers([input.toUid], {
    roomId,
    action: 'signal',
    signalId,
    fromUid: caller.uid,
    toUid: input.toUid,
    kind: input.kind,
    payloadJson: input.payloadJson,
  });

  return { signalId };
}

export async function updateRoomMediaState(
  caller: VerifiedCaller,
  roomId: string,
  input: { audioMuted: boolean; isSpeaking?: boolean }
): Promise<void> {
  const room = await getRoomOrThrow(roomId, caller.idToken);
  const ctx = await getCallerRoomContext(room, caller);
  const allowSpeak = canPublishForRole(ctx.role);
  const audioMuted = allowSpeak ? input.audioMuted : true;
  const isSpeaking = allowSpeak && !audioMuted ? Boolean(input.isSpeaking) : false;

  await firestoreCommitWrites(
    [
      {
        type: 'update',
        docPath: `liveRooms/${roomId}/participants/${caller.uid}`,
        data: {
          audioMuted,
          isSpeaking,
          updatedAt: SERVER_TIMESTAMP,
        },
      },
    ],
    caller.idToken
  );

  emitLiveRoomEventToUsers(room.activeParticipantUids, {
    roomId,
    action: 'media_state',
    uid: caller.uid,
    audioMuted,
    isSpeaking,
  });
}
