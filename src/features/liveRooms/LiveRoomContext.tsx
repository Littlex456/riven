import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { useFirebase } from '../../app/providers/FirebaseProvider';
import { LiveRoomAudioEngine, type LiveRoomAudioState } from '../../services/callMedia/liveRoomAudioEngine';
import {
  endLiveRoomApi,
  heartbeatLiveRoomApi,
  joinLiveRoomApi,
  leaveLiveRoomApi,
  refreshLiveRoomCredentialsApi,
  sendLiveRoomLeaveBeacon,
  sendLiveRoomSignalApi,
  updateLiveRoomMediaStateApi,
} from '../../services/liveRoomService';
import { realtimeManager } from '../../services/realtimeService';
import type { LiveRoomRecord, LiveRoomRole, LiveRoomSignalKind } from '../../types/domain';

interface LiveRoomContextValue {
  activeRoom: LiveRoomRecord | null;
  activeRole: LiveRoomRole | null;
  audioState: LiveRoomAudioState;
  isJoining: boolean;
  sessionError: string | null;
  sessionNotice: string | null;
  joinRoom: (roomId: string) => Promise<void>;
  leaveRoom: () => Promise<void>;
  endActiveRoom: (reason?: string) => Promise<void>;
  toggleMute: () => Promise<void>;
  syncPeerUids: (uids: string[]) => void;
  setActiveRoomSnapshot: (room: LiveRoomRecord) => void;
  setActiveRoleSnapshot: (role: LiveRoomRole) => void;
  clearNotices: () => void;
}

const DEFAULT_AUDIO_STATE: LiveRoomAudioState = {
  status: 'idle',
  provider: 'webrtc_p2p',
  canPublish: false,
  audioMuted: true,
  isLocalSpeaking: false,
  activeSpeakerUids: [],
  remoteStreams: {},
  quality: 'unknown',
  error: null,
  warning: null,
  micUnavailable: false,
};

const LiveRoomContext = createContext<LiveRoomContextValue | null>(null);

function RemoteAudioSink({ stream }: { stream: MediaStream }) {
  const ref = useRef<HTMLAudioElement | null>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.srcObject = stream;
    void el.play().catch(() => undefined);
  }, [stream]);

  return <audio ref={ref} autoPlay playsInline className="hidden" />;
}

export function LiveRoomProvider({ children }: { children: ReactNode }) {
  const { user } = useFirebase();
  const engineRef = useRef<LiveRoomAudioEngine | null>(null);
  const activeRoomRef = useRef<LiveRoomRecord | null>(null);
  const activeRoleRef = useRef<LiveRoomRole | null>(null);

  const [activeRoom, setActiveRoom] = useState<LiveRoomRecord | null>(null);
  const [activeRole, setActiveRole] = useState<LiveRoomRole | null>(null);
  const [audioState, setAudioState] = useState<LiveRoomAudioState>(DEFAULT_AUDIO_STATE);
  const [isJoining, setIsJoining] = useState(false);
  const [sessionError, setSessionError] = useState<string | null>(null);
  const [sessionNotice, setSessionNotice] = useState<string | null>(null);

  activeRoomRef.current = activeRoom;
  activeRoleRef.current = activeRole;

  const ensureEngine = useCallback(() => {
    if (!engineRef.current) {
      engineRef.current = new LiveRoomAudioEngine();
    }
    return engineRef.current;
  }, []);

  const clearSessionState = useCallback(() => {
    setActiveRoom(null);
    setActiveRole(null);
    setAudioState(DEFAULT_AUDIO_STATE);
  }, []);

  const leaveRoom = useCallback(async () => {
    const room = activeRoomRef.current;
    if (engineRef.current) {
      await engineRef.current.disconnect().catch(() => undefined);
    }
    clearSessionState();
    if (room) {
      await leaveLiveRoomApi(room.id).catch(() => undefined);
    }
  }, [clearSessionState]);

  const joinRoom = useCallback(
    async (roomId: string) => {
      if (!user) return;
      if (activeRoomRef.current?.id === roomId && audioState.status === 'connected') {
        return;
      }

      setIsJoining(true);
      setSessionError(null);
      setSessionNotice(null);

      try {
        if (activeRoomRef.current && activeRoomRef.current.id !== roomId) {
          await leaveRoom();
        }

        const result = await joinLiveRoomApi(roomId);
        setActiveRoom(result.room);
        setActiveRole(result.participant.role);

        const engine = ensureEngine();
        const peerUids = result.room.activeParticipantUids.filter((id) => id !== user.uid);
        await engine.connect({
          roomId,
          myUid: user.uid,
          credentials: result.credentials,
          initialMuted: true,
          peerUids,
          onSendSignal: async (toUid: string, kind: LiveRoomSignalKind, payload: Record<string, unknown>) => {
            await sendLiveRoomSignalApi(roomId, {
              toUid,
              kind,
              payloadJson: JSON.stringify(payload),
            }).catch(() => undefined);
          },
          onLocalSpeakingChange: (speaking) => {
            void updateLiveRoomMediaStateApi(roomId, false, speaking).catch(() => undefined);
          },
          onStateChange: (next) => {
            setAudioState(next);
          },
        });
      } catch (err) {
        setSessionError(err instanceof Error ? err.message : 'Unable to join this live room.');
      } finally {
        setIsJoining(false);
      }
    },
    [audioState.status, ensureEngine, leaveRoom, user]
  );

  const endActiveRoom = useCallback(
    async (reason?: string) => {
      const room = activeRoomRef.current;
      if (!room) return;
      try {
        await endLiveRoomApi(room.id, reason);
      } finally {
        if (engineRef.current) {
          await engineRef.current.disconnect().catch(() => undefined);
        }
        clearSessionState();
      }
    },
    [clearSessionState]
  );

  const toggleMute = useCallback(async () => {
    const room = activeRoomRef.current;
    const engine = engineRef.current;
    if (!room || !engine) return;
    const nextMuted = await engine.setMuted(!audioState.audioMuted);
    await updateLiveRoomMediaStateApi(room.id, nextMuted, nextMuted ? false : undefined).catch(() => undefined);
  }, [audioState.audioMuted]);

  const syncPeerUids = useCallback((uids: string[]) => {
    engineRef.current?.syncPeers(uids);
  }, []);

  const setActiveRoomSnapshot = useCallback((room: LiveRoomRecord) => {
    if (activeRoomRef.current?.id === room.id) {
      setActiveRoom(room);
    }
  }, []);

  const setActiveRoleSnapshot = useCallback((role: LiveRoomRole) => {
    setActiveRole(role);
  }, []);

  const clearNotices = useCallback(() => {
    setSessionError(null);
    setSessionNotice(null);
  }, []);

  // Heartbeat + host disconnect recovery polling
  useEffect(() => {
    if (!activeRoom?.id || !user) return;
    const roomId = activeRoom.id;

    const timer = window.setInterval(() => {
      void heartbeatLiveRoomApi(roomId)
        .then((res) => {
          if (res.status === 'ended' || res.status === 'cancelled') {
            setSessionNotice('This room has ended.');
            void engineRef.current?.disconnect().catch(() => undefined);
            clearSessionState();
          } else if (res.hostTransferredTo === user.uid) {
            setActiveRole('host');
            setSessionNotice('You are now the host because the previous host disconnected.');
          }
        })
        .catch(() => undefined);
    }, 25_000);

    const handlePageHide = () => {
      void sendLiveRoomLeaveBeacon(roomId);
    };
    window.addEventListener('pagehide', handlePageHide);

    return () => {
      window.clearInterval(timer);
      window.removeEventListener('pagehide', handlePageHide);
    };
  }, [activeRoom?.id, clearSessionState, user]);

  // SSE event handler for live room updates & WebRTC audio signals
  useEffect(() => {
    if (!user) return;
    return realtimeManager.subscribeLiveRoomEvents((payload) => {
      const current = activeRoomRef.current;
      const roomId = typeof payload.roomId === 'string' ? payload.roomId : '';
      if (!current || roomId !== current.id) return;

      const action = typeof payload.action === 'string' ? payload.action : '';
      const targetUid = typeof payload.uid === 'string' ? payload.uid : '';

      if (action === 'signal') {
        const signalId = typeof payload.signalId === 'string' ? payload.signalId : '';
        const fromUid = typeof payload.fromUid === 'string' ? payload.fromUid : '';
        const kind = payload.kind as LiveRoomSignalKind;
        const payloadJson = typeof payload.payloadJson === 'string' ? payload.payloadJson : '';
        if (signalId && fromUid && kind && payloadJson) {
          void engineRef.current?.handleRemoteSignal({
            id: signalId,
            fromUid,
            kind,
            payloadJson,
          });
        }
      } else if (action === 'role_changed' && targetUid === user.uid) {
        const nextRole = payload.role as LiveRoomRole;
        const canPublish = payload.canPublish === true;
        setActiveRole(nextRole);
        if (canPublish) {
          setSessionNotice(`You can now speak as a ${nextRole.replace('_', '-')}. Unmute when ready.`);
          void refreshLiveRoomCredentialsApi(roomId)
            .then((res) => engineRef.current?.updateCanPublish(true, res.credentials))
            .catch(() => engineRef.current?.updateCanPublish(true));
        } else {
          setSessionNotice('Your role changed to listener. Your microphone has been turned off.');
          void engineRef.current?.updateCanPublish(false);
        }
      } else if (action === 'force_mute' && targetUid === user.uid) {
        setSessionNotice('A moderator muted your microphone.');
        void engineRef.current?.setMuted(true);
      } else if (action === 'participant_removed' && targetUid === user.uid) {
        setSessionError('You were removed from this room by a moderator.');
        void engineRef.current?.disconnect().catch(() => undefined);
        clearSessionState();
      } else if (action === 'room_ended') {
        setSessionNotice(
          typeof payload.reason === 'string' && payload.reason
            ? `Room ended: ${payload.reason}`
            : 'This room has ended.'
        );
        void engineRef.current?.disconnect().catch(() => undefined);
        clearSessionState();
      } else if (action === 'host_transferred' && payload.hostUid === user.uid) {
        setActiveRole('host');
        setSessionNotice('You are now hosting this room.');
      }
    });
  }, [clearSessionState, user]);

  // Disconnect on unmount / logout
  useEffect(() => {
    if (!user && activeRoomRef.current) {
      void engineRef.current?.disconnect().catch(() => undefined);
      clearSessionState();
    }
  }, [clearSessionState, user]);

  const value = useMemo<LiveRoomContextValue>(
    () => ({
      activeRoom,
      activeRole,
      audioState,
      isJoining,
      sessionError,
      sessionNotice,
      joinRoom,
      leaveRoom,
      endActiveRoom,
      toggleMute,
      syncPeerUids,
      setActiveRoomSnapshot,
      setActiveRoleSnapshot,
      clearNotices,
    }),
    [
      activeRoom,
      activeRole,
      audioState,
      clearNotices,
      endActiveRoom,
      isJoining,
      joinRoom,
      leaveRoom,
      sessionError,
      sessionNotice,
      setActiveRoleSnapshot,
      setActiveRoomSnapshot,
      syncPeerUids,
      toggleMute,
    ]
  );

  const remoteEntries = Object.entries(audioState.remoteStreams);

  return (
    <LiveRoomContext.Provider value={value}>
      {children}
      {/* Persistent audio sinks so sound continues smoothly while navigating across RIVEN */}
      {remoteEntries.map(([peerUid, stream]) => (
        <RemoteAudioSink key={peerUid} stream={stream} />
      ))}
    </LiveRoomContext.Provider>
  );
}

export function useLiveRoom() {
  const ctx = useContext(LiveRoomContext);
  if (!ctx) {
    throw new Error('useLiveRoom must be used within LiveRoomProvider');
  }
  return ctx;
}
