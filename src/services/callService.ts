import {
  collection,
  doc,
  onSnapshot,
  query,
  where,
} from 'firebase/firestore';
import { apiRequest } from '../lib/api/client';
import { auth, db } from '../lib/firebase/client';
import type {
  CallCapabilities,
  CallHistoryItem,
  CallJoinCredentials,
  CallParticipantRecord,
  CallRecord,
  CallSignalKind,
  CallSignalRecord,
  CallType,
} from '../types/domain';

export function fetchCallCapabilities(): Promise<{ capabilities: CallCapabilities }> {
  return apiRequest<{ capabilities: CallCapabilities }>('/api/calls/capabilities');
}

export function fetchActiveCalls(): Promise<{
  activeCalls: Array<{ call: CallRecord; participants: CallParticipantRecord[] }>;
}> {
  return apiRequest('/api/calls/active');
}

export function fetchCallHistory(): Promise<{ history: CallHistoryItem[] }> {
  return apiRequest<{ history: CallHistoryItem[] }>('/api/calls/history');
}

export function deleteCallHistoryEntry(callId: string): Promise<{ removed: boolean }> {
  return apiRequest<{ removed: boolean }>(`/api/calls/history/${encodeURIComponent(callId)}`, {
    method: 'DELETE',
  });
}

export function initiateCallRequest(payload: {
  conversationId?: string;
  targetUid?: string;
  callType: CallType;
}): Promise<{
  call: CallRecord;
  participants: CallParticipantRecord[];
  credentials: CallJoinCredentials;
  joinExisting: boolean;
}> {
  return apiRequest('/api/calls', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function joinCallRequest(
  callId: string,
  payload?: { audioMuted?: boolean; videoEnabled?: boolean }
): Promise<{
  call: CallRecord;
  participants: CallParticipantRecord[];
  credentials: CallJoinCredentials;
}> {
  return apiRequest(`/api/calls/${encodeURIComponent(callId)}/join`, {
    method: 'POST',
    body: JSON.stringify(payload ?? {}),
  });
}

export function declineCallRequest(callId: string): Promise<{ call: CallRecord }> {
  return apiRequest(`/api/calls/${encodeURIComponent(callId)}/decline`, {
    method: 'POST',
  });
}

export function leaveCallRequest(callId: string, reason?: string): Promise<{ call: CallRecord }> {
  return apiRequest(`/api/calls/${encodeURIComponent(callId)}/leave`, {
    method: 'POST',
    body: JSON.stringify(reason ? { reason } : {}),
  });
}

export function endCallRequest(callId: string, reason?: string): Promise<{ call: CallRecord }> {
  return apiRequest(`/api/calls/${encodeURIComponent(callId)}/end`, {
    method: 'POST',
    body: JSON.stringify(reason ? { reason } : {}),
  });
}

export function sendCallSignalRequest(
  callId: string,
  payload: { toUid: string; kind: CallSignalKind; payloadJson: string }
): Promise<{ signalId: string }> {
  return apiRequest(`/api/calls/${encodeURIComponent(callId)}/signal`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function updateCallMediaStateRequest(
  callId: string,
  payload: { audioMuted: boolean; videoEnabled: boolean }
): Promise<{ ok: boolean }> {
  return apiRequest(`/api/calls/${encodeURIComponent(callId)}/media-state`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function sendCallHeartbeatRequest(callId: string): Promise<{ status: string }> {
  return apiRequest(`/api/calls/${encodeURIComponent(callId)}/heartbeat`, {
    method: 'POST',
  });
}

export function sweepStaleCallsRequest(): Promise<{ cleanedCount: number }> {
  return apiRequest('/api/calls/sweep-stale', {
    method: 'POST',
  });
}

export async function sendCallLeaveBeacon(callId: string): Promise<void> {
  if (typeof navigator === 'undefined' || !auth.currentUser || !callId) return;
  try {
    const token = await auth.currentUser.getIdToken();
    const body = JSON.stringify({ token, reason: 'Tab closed' });
    if (navigator.sendBeacon) {
      const blob = new Blob([body], { type: 'application/json' });
      navigator.sendBeacon(`/api/calls/${encodeURIComponent(callId)}/leave-beacon`, blob);
    }
  } catch {
    // Ignore unload errors
  }
}

function timestampLikeToMs(val: unknown): number {
  if (!val) return 0;
  if (typeof val === 'number') return val;
  if (typeof val === 'string') {
    const ms = Date.parse(val);
    return Number.isNaN(ms) ? 0 : ms;
  }
  if (typeof val === 'object') {
    const record = val as { toMillis?: () => number; seconds?: number };
    if (typeof record.toMillis === 'function') {
      return record.toMillis();
    }
    if (typeof record.seconds === 'number') {
      return record.seconds * 1000;
    }
  }
  return 0;
}

export function subscribeUserLiveCalls(
  myUid: string,
  onCallsChanged: (liveCalls: CallRecord[]) => void
): () => void {
  const q = query(
    collection(db, 'calls'),
    where('participantUids', 'array-contains', myUid)
  );
  return onSnapshot(
    q,
    (snap) => {
      const live: CallRecord[] = [];
      for (const docSnap of snap.docs) {
        const data = docSnap.data() as CallRecord;
        if (
          data.status === 'ringing' ||
          data.status === 'connecting' ||
          data.status === 'active'
        ) {
          live.push({ ...data, id: data.id || docSnap.id });
        }
      }
      live.sort((a, b) => timestampLikeToMs(b.createdAt) - timestampLikeToMs(a.createdAt));
      onCallsChanged(live);
    },
    (err) => {
      console.warn('Live calls listener warning:', err);
    }
  );
}

export function subscribeCallSession(
  callId: string,
  onUpdate: (call: CallRecord | null) => void
): () => void {
  return onSnapshot(
    doc(db, 'calls', callId),
    (snap) => {
      if (!snap.exists()) {
        onUpdate(null);
        return;
      }
      const data = snap.data() as CallRecord;
      onUpdate({ ...data, id: data.id || snap.id });
    },
    (err) => {
      console.warn(`Call session listener warning (${callId}):`, err);
    }
  );
}

export function subscribeCallParticipants(
  callId: string,
  onUpdate: (participants: CallParticipantRecord[]) => void
): () => void {
  return onSnapshot(
    collection(db, 'calls', callId, 'participants'),
    (snap) => {
      const list = snap.docs.map((d) => d.data() as CallParticipantRecord);
      onUpdate(list);
    },
    (err) => {
      console.warn(`Call participants listener warning (${callId}):`, err);
    }
  );
}

export function subscribeCallSignals(
  callId: string,
  myUid: string,
  onSignal: (signal: CallSignalRecord) => void
): () => void {
  const q = query(
    collection(db, 'calls', callId, 'signals'),
    where('toUid', '==', myUid)
  );
  return onSnapshot(
    q,
    (snap) => {
      const added = snap
        .docChanges()
        .filter((change) => change.type === 'added')
        .map((change) => {
          const data = change.doc.data() as CallSignalRecord;
          return { ...data, id: data.id || change.doc.id };
        })
        .sort((a, b) => timestampLikeToMs(a.createdAt) - timestampLikeToMs(b.createdAt));

      for (const sig of added) {
        onSignal(sig);
      }
    },
    (err) => {
      console.warn(`Call signals listener warning (${callId}):`, err);
    }
  );
}
