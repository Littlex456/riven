import { collection, doc, limit, onSnapshot, query, type Unsubscribe } from 'firebase/firestore';
import { apiRequest } from '../lib/api/client';
import { auth, db } from '../lib/firebase/client';
import { handleFirestoreError, OperationType } from '../lib/firebase/errorHandler';
import type {
  LiveRoomCapabilities,
  LiveRoomInvitationRecord,
  LiveRoomJoinCredentials,
  LiveRoomModerationLog,
  LiveRoomParticipantRecord,
  LiveRoomRecord,
  LiveRoomRole,
  LiveRoomSignalKind,
  LiveRoomSpeakingPolicy,
  LiveRoomSummary,
  LiveRoomVisibility,
  SpeakingRequestRecord,
} from '../types/domain';

export interface LiveRoomDetailResponse {
  room: LiveRoomRecord;
  hostSummary: {
    uid: string;
    username: string;
    displayName: string;
    avatarUrl: string;
  };
  participants: LiveRoomParticipantRecord[];
  speakingRequests: SpeakingRequestRecord[];
  invitations: LiveRoomInvitationRecord[];
  moderationLogs: LiveRoomModerationLog[];
  callerRole: LiveRoomRole;
  canManage: boolean;
  isCommunityMember: boolean;
  capabilities: LiveRoomCapabilities;
}

export async function fetchLiveRoomCapabilities(): Promise<LiveRoomCapabilities> {
  const res = await apiRequest<{ capabilities: LiveRoomCapabilities }>('/api/live-rooms/capabilities');
  return res.capabilities;
}

export async function fetchLiveRooms(params: {
  tab?: 'all' | 'public' | 'community' | 'invited';
  search?: string;
  category?: string;
  communityId?: string;
}): Promise<{ rooms: LiveRoomSummary[]; capabilities: LiveRoomCapabilities }> {
  const qs = new URLSearchParams();
  if (params.tab) qs.set('tab', params.tab);
  if (params.search) qs.set('search', params.search);
  if (params.category && params.category !== 'All') qs.set('category', params.category);
  if (params.communityId) qs.set('communityId', params.communityId);
  return apiRequest<{ rooms: LiveRoomSummary[]; capabilities: LiveRoomCapabilities }>(
    `/api/live-rooms?${qs.toString()}`
  );
}

export async function createLiveRoomApi(payload: {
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
}): Promise<{ room: LiveRoomRecord; capabilities: LiveRoomCapabilities }> {
  return apiRequest('/api/live-rooms', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function fetchLiveRoomDetailApi(roomId: string): Promise<LiveRoomDetailResponse> {
  return apiRequest<LiveRoomDetailResponse>(`/api/live-rooms/${encodeURIComponent(roomId)}`);
}

export async function updateLiveRoomApi(
  roomId: string,
  payload: Partial<{
    title: string;
    description: string;
    coverImageUrl: string;
    category: string;
    speakingPolicy: LiveRoomSpeakingPolicy;
    participantLimit: number;
    scheduledAtIso: string | null;
  }>
): Promise<{ room: LiveRoomRecord }> {
  return apiRequest(`/api/live-rooms/${encodeURIComponent(roomId)}`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
}

export async function startLiveRoomApi(roomId: string): Promise<{ room: LiveRoomRecord }> {
  return apiRequest(`/api/live-rooms/${encodeURIComponent(roomId)}/start`, { method: 'POST' });
}

export async function joinLiveRoomApi(roomId: string): Promise<{
  room: LiveRoomRecord;
  participant: LiveRoomParticipantRecord;
  credentials: LiveRoomJoinCredentials;
}> {
  return apiRequest(`/api/live-rooms/${encodeURIComponent(roomId)}/join`, { method: 'POST' });
}

export async function refreshLiveRoomCredentialsApi(
  roomId: string
): Promise<{ credentials: LiveRoomJoinCredentials }> {
  return apiRequest(`/api/live-rooms/${encodeURIComponent(roomId)}/credentials`, { method: 'POST' });
}

export async function leaveLiveRoomApi(roomId: string): Promise<void> {
  await apiRequest(`/api/live-rooms/${encodeURIComponent(roomId)}/leave`, { method: 'POST' });
}

export async function sendLiveRoomLeaveBeacon(roomId: string): Promise<void> {
  if (typeof navigator === 'undefined' || !auth.currentUser) return;
  try {
    const token = await auth.currentUser.getIdToken();
    const blob = new Blob([JSON.stringify({ token })], { type: 'application/json' });
    navigator.sendBeacon?.(`/api/live-rooms/${encodeURIComponent(roomId)}/leave-beacon`, blob);
  } catch {
    // Best-effort unload
  }
}

export async function heartbeatLiveRoomApi(
  roomId: string
): Promise<{ ok: true; status: string; hostTransferredTo?: string }> {
  return apiRequest(`/api/live-rooms/${encodeURIComponent(roomId)}/heartbeat`, { method: 'POST' });
}

export async function endLiveRoomApi(roomId: string, reason?: string): Promise<void> {
  await apiRequest(`/api/live-rooms/${encodeURIComponent(roomId)}/end`, {
    method: 'POST',
    body: JSON.stringify({ reason }),
  });
}

export async function updateLiveRoomRoleApi(
  roomId: string,
  targetUid: string,
  role: 'co_host' | 'moderator' | 'speaker' | 'listener'
): Promise<void> {
  await apiRequest(`/api/live-rooms/${encodeURIComponent(roomId)}/roles`, {
    method: 'POST',
    body: JSON.stringify({ targetUid, role }),
  });
}

export async function raiseHandApi(roomId: string, note = ''): Promise<void> {
  await apiRequest(`/api/live-rooms/${encodeURIComponent(roomId)}/speaking-requests`, {
    method: 'POST',
    body: JSON.stringify({ note }),
  });
}

export async function cancelSpeakingRequestApi(roomId: string): Promise<void> {
  await apiRequest(`/api/live-rooms/${encodeURIComponent(roomId)}/speaking-requests/me`, {
    method: 'DELETE',
  });
}

export async function reviewSpeakingRequestApi(
  roomId: string,
  targetUid: string,
  decision: 'approve' | 'reject'
): Promise<void> {
  await apiRequest(`/api/live-rooms/${encodeURIComponent(roomId)}/speaking-requests/review`, {
    method: 'POST',
    body: JSON.stringify({ targetUid, decision }),
  });
}

export async function leaveSpeakerStageApi(roomId: string): Promise<void> {
  await apiRequest(`/api/live-rooms/${encodeURIComponent(roomId)}/leave-stage`, { method: 'POST' });
}

export async function moderateParticipantApi(
  roomId: string,
  targetUid: string,
  action: 'mute' | 'remove' | 'revoke_speaker',
  reason?: string
): Promise<void> {
  await apiRequest(`/api/live-rooms/${encodeURIComponent(roomId)}/moderate`, {
    method: 'POST',
    body: JSON.stringify({ targetUid, action, reason }),
  });
}

export async function createLiveRoomInvitationsApi(
  roomId: string,
  payload: {
    targetUids?: string[];
    createShareLink?: boolean;
    suggestedRole?: 'listener' | 'speaker' | 'co_host' | 'moderator';
    maxUses?: number;
    expiresInHours?: number;
  }
): Promise<{ invitations: LiveRoomInvitationRecord[]; shareUrl?: string; shareInviteId?: string }> {
  return apiRequest(`/api/live-rooms/${encodeURIComponent(roomId)}/invitations`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function respondLiveRoomInvitationApi(
  roomId: string,
  inviteId: string,
  decision: 'accept' | 'decline',
  token?: string
): Promise<{ status: string; roomId: string }> {
  return apiRequest(
    `/api/live-rooms/${encodeURIComponent(roomId)}/invitations/${encodeURIComponent(inviteId)}/respond`,
    {
      method: 'POST',
      body: JSON.stringify({ decision, token }),
    }
  );
}

export async function revokeLiveRoomInvitationApi(roomId: string, inviteId: string): Promise<void> {
  await apiRequest(
    `/api/live-rooms/${encodeURIComponent(roomId)}/invitations/${encodeURIComponent(inviteId)}`,
    { method: 'DELETE' }
  );
}

export async function sendLiveRoomSignalApi(
  roomId: string,
  payload: { toUid: string; kind: LiveRoomSignalKind; payloadJson: string }
): Promise<void> {
  await apiRequest(`/api/live-rooms/${encodeURIComponent(roomId)}/signal`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function updateLiveRoomMediaStateApi(
  roomId: string,
  audioMuted: boolean,
  isSpeaking?: boolean
): Promise<void> {
  await apiRequest(`/api/live-rooms/${encodeURIComponent(roomId)}/media-state`, {
    method: 'POST',
    body: JSON.stringify({ audioMuted, isSpeaking }),
  });
}

export function subscribeLiveRoomDoc(
  roomId: string,
  onData: (room: LiveRoomRecord | null) => void
): Unsubscribe {
  return onSnapshot(
    doc(db, 'liveRooms', roomId),
    (snap) => {
      onData(snap.exists() ? (snap.data() as LiveRoomRecord) : null);
    },
    (err) => {
      handleFirestoreError(err, OperationType.GET, `liveRooms/${roomId}`);
    }
  );
}

export function subscribeLiveRoomParticipants(
  roomId: string,
  onData: (participants: LiveRoomParticipantRecord[]) => void
): Unsubscribe {
  return onSnapshot(
    query(collection(db, 'liveRooms', roomId, 'participants'), limit(120)),
    (snap) => {
      onData(snap.docs.map((d) => d.data() as LiveRoomParticipantRecord));
    },
    (err) => {
      handleFirestoreError(err, OperationType.LIST, `liveRooms/${roomId}/participants`);
    }
  );
}
