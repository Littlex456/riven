import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { useFirebase } from '../../app/providers/FirebaseProvider';
import { LiveKitCallEngine } from '../../services/callMedia/livekitEngine';
import type {
  CallMediaAdapter,
  CallMediaEngineState,
  MediaDeviceInventory,
} from '../../services/callMedia/types';
import {
  enumerateCallDevices,
  WebRtcP2pCallEngine,
} from '../../services/callMedia/webrtcP2pEngine';
import {
  declineCallRequest,
  endCallRequest,
  fetchActiveCalls,
  fetchCallCapabilities,
  initiateCallRequest,
  joinCallRequest,
  leaveCallRequest,
  sendCallHeartbeatRequest,
  sendCallLeaveBeacon,
  sendCallSignalRequest,
  subscribeCallParticipants,
  subscribeCallSession,
  subscribeCallSignals,
  subscribeUserLiveCalls,
  sweepStaleCallsRequest,
  updateCallMediaStateRequest,
} from '../../services/callService';
import { realtimeManager } from '../../services/realtimeService';
import type {
  CallCapabilities,
  CallJoinCredentials,
  CallParticipantRecord,
  CallRecord,
  CallSignalRecord,
  CallType,
  ConversationType,
} from '../../types/domain';

export interface CallPreviewDraft {
  conversationId?: string;
  targetUid?: string;
  existingCall?: CallRecord;
  title: string;
  avatarUrl?: string;
  conversationType: ConversationType;
  callType: CallType;
}

export interface IncomingCallInvite {
  call: CallRecord;
  callerName: string;
  callerUsername: string;
  callerAvatarUrl: string;
}

export interface CallNotice {
  kind: 'info' | 'error';
  message: string;
}

const INITIAL_MEDIA_STATE: CallMediaEngineState = {
  status: 'idle',
  localStream: null,
  localScreenStream: null,
  remoteStreams: {},
  remoteScreenStreams: {},
  activeSpeakerUid: null,
  audioMuted: false,
  videoEnabled: false,
  screenSharing: false,
  facingMode: 'user',
  quality: 'unknown',
  error: null,
  warning: null,
  micFallbackOnly: false,
};

const EMPTY_DEVICES: MediaDeviceInventory = {
  audioInputs: [],
  videoInputs: [],
  audioOutputs: [],
  selectedAudioInputId: '',
  selectedVideoInputId: '',
  selectedAudioOutputId: '',
};

interface CallContextValue {
  capabilities: CallCapabilities | null;
  activeCalls: Array<{ call: CallRecord; participants: CallParticipantRecord[] }>;
  activeCall: CallRecord | null;
  participants: CallParticipantRecord[];
  incomingCall: IncomingCallInvite | null;
  mediaState: CallMediaEngineState;
  devices: MediaDeviceInventory;
  selectedAudioOutputId: string;
  minimized: boolean;
  elapsedSec: number;
  previewDraft: CallPreviewDraft | null;
  startingCall: boolean;
  callNotice: CallNotice | null;
  openCallPreview: (draft: CallPreviewDraft) => void;
  closeCallPreview: () => void;
  confirmStartCall: (options: {
    audioMuted: boolean;
    videoEnabled: boolean;
    audioInputId?: string;
    videoInputId?: string;
  }) => Promise<void>;
  joinExistingCall: (
    call: CallRecord,
    options?: {
      audioMuted?: boolean;
      videoEnabled?: boolean;
      audioInputId?: string;
      videoInputId?: string;
    }
  ) => Promise<void>;
  acceptIncomingCall: (asVideo: boolean) => Promise<void>;
  declineIncomingCall: () => Promise<void>;
  leaveCall: () => Promise<void>;
  endCallForAll: () => Promise<void>;
  toggleMute: () => Promise<void>;
  toggleVideo: () => Promise<void>;
  toggleScreenShare: () => Promise<void>;
  switchCamera: () => Promise<void>;
  selectAudioInput: (deviceId: string) => Promise<void>;
  selectVideoInput: (deviceId: string) => Promise<void>;
  selectAudioOutput: (deviceId: string) => void;
  refreshDevices: () => Promise<void>;
  setMinimized: (next: boolean) => void;
  dismissNotice: () => void;
  refreshActiveCalls: () => Promise<void>;
}

const CallContext = createContext<CallContextValue | null>(null);

function isTerminalStatus(status: string): boolean {
  return (
    status === 'ended' ||
    status === 'declined' ||
    status === 'missed' ||
    status === 'cancelled' ||
    status === 'failed'
  );
}

function formatTerminalNotice(call: CallRecord): CallNotice {
  if (call.status === 'declined') {
    return { kind: 'info', message: call.endedReason || 'Call was declined.' };
  }
  if (call.status === 'missed') {
    return { kind: 'info', message: call.endedReason || 'No answer.' };
  }
  if (call.status === 'cancelled') {
    return { kind: 'info', message: call.endedReason || 'Call was cancelled.' };
  }
  if (call.status === 'failed') {
    return { kind: 'error', message: call.endedReason || 'Call connection failed.' };
  }
  return { kind: 'info', message: call.endedReason || 'Call ended.' };
}

function playGentleRingPulse(): void {
  if (typeof window === 'undefined') return;
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return;

  try {
    const ctx = new AudioCtx();
    const now = ctx.currentTime;

    const playTone = (freq: number, start: number, duration: number) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, start);
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(0.05, start + 0.04);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + duration);
    };

    playTone(587.33, now, 0.24);
    playTone(783.99, now + 0.28, 0.34);

    window.setTimeout(() => {
      void ctx.close().catch(() => undefined);
    }, 900);
  } catch {
    // Browser autoplay policies may block audio before user gesture
  }
}

export function CallProvider({ children }: { children: ReactNode }) {
  const { user, settings, accountGate } = useFirebase();
  const uid = user?.uid ?? '';
  const isAccountActive = accountGate === 'active' && Boolean(uid);

  const [capabilities, setCapabilities] = useState<CallCapabilities | null>(null);
  const [activeCalls, setActiveCalls] = useState<
    Array<{ call: CallRecord; participants: CallParticipantRecord[] }>
  >([]);
  const [activeCall, setActiveCall] = useState<CallRecord | null>(null);
  const [participants, setParticipants] = useState<CallParticipantRecord[]>([]);
  const [incomingCall, setIncomingCall] = useState<IncomingCallInvite | null>(null);
  const [mediaState, setMediaState] = useState<CallMediaEngineState>(INITIAL_MEDIA_STATE);
  const [devices, setDevices] = useState<MediaDeviceInventory>(EMPTY_DEVICES);
  const [selectedAudioOutputId, setSelectedAudioOutputId] = useState('');
  const [minimized, setMinimized] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [previewDraft, setPreviewDraft] = useState<CallPreviewDraft | null>(null);
  const [startingCall, setStartingCall] = useState(false);
  const [callNotice, setCallNotice] = useState<CallNotice | null>(null);

  const adapterRef = useRef<CallMediaAdapter | null>(null);
  const adapterCallIdRef = useRef<string>('');
  const pendingSignalsRef = useRef<
    Map<
      string,
      Array<{
        id: string;
        fromUid: string;
        kind: CallSignalRecord['kind'];
        payloadJson: string;
      }>
    >
  >(new Map());
  const activeCallRef = useRef<CallRecord | null>(null);
  activeCallRef.current = activeCall;
  const incomingCallRef = useRef<IncomingCallInvite | null>(null);
  incomingCallRef.current = incomingCall;
  const incomingReceivedAtRef = useRef<number>(0);
  const mediaStateRef = useRef<CallMediaEngineState>(mediaState);
  mediaStateRef.current = mediaState;
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const closingLocallyRef = useRef(false);

  const enqueueOrDispatchSignal = useCallback(
    (
      callId: string,
      signal: {
        id: string;
        fromUid: string;
        kind: CallSignalRecord['kind'];
        payloadJson: string;
      }
    ) => {
      if (adapterRef.current && adapterCallIdRef.current === callId) {
        void adapterRef.current.handleRemoteSignal(signal);
        return;
      }
      const list = pendingSignalsRef.current.get(callId) ?? [];
      if (!list.some((s) => s.id === signal.id)) {
        list.push(signal);
        pendingSignalsRef.current.set(callId, list);
      }
    },
    []
  );

  const stopMediaEngine = useCallback(async () => {
    const adapter = adapterRef.current;
    adapterRef.current = null;
    adapterCallIdRef.current = '';
    pendingSignalsRef.current.clear();
    if (adapter) {
      await adapter.disconnect().catch(() => undefined);
    }
    setMediaState(INITIAL_MEDIA_STATE);
  }, []);

  const refreshDevices = useCallback(async () => {
    const inv = await enumerateCallDevices({
      audioInputId: devices.selectedAudioInputId,
      videoInputId: devices.selectedVideoInputId,
      audioOutputId: selectedAudioOutputId || devices.selectedAudioOutputId,
    });
    setDevices(inv);
    if (!selectedAudioOutputId && inv.selectedAudioOutputId) {
      setSelectedAudioOutputId(inv.selectedAudioOutputId);
    }
  }, [
    devices.selectedAudioInputId,
    devices.selectedVideoInputId,
    devices.selectedAudioOutputId,
    selectedAudioOutputId,
  ]);

  const refreshActiveCalls = useCallback(async () => {
    if (!isAccountActive) {
      setActiveCalls([]);
      return;
    }
    try {
      const res = await fetchActiveCalls();
      setActiveCalls(res.activeCalls);

      // If no active call is open in UI, surface any ringing incoming invite
      if (!activeCallRef.current) {
        const ringingInvite = res.activeCalls.find((entry) => {
          const me = entry.participants.find((p) => p.uid === uid);
          return (
            entry.call.status === 'ringing' &&
            entry.call.initiatedBy !== uid &&
            me?.status === 'ringing'
          );
        });
        if (ringingInvite) {
          const callerParticipant = ringingInvite.participants.find(
            (p) => p.uid === ringingInvite.call.initiatedBy
          );
          incomingReceivedAtRef.current = Date.now();
          setIncomingCall({
            call: ringingInvite.call,
            callerName: callerParticipant?.displayName || ringingInvite.call.conversationTitle || 'RIVEN Member',
            callerUsername: callerParticipant?.username || 'member',
            callerAvatarUrl: callerParticipant?.avatarUrl || '',
          });
        } else if (
          incomingCallRef.current &&
          Date.now() - incomingReceivedAtRef.current > 5000 &&
          !res.activeCalls.some((e) => e.call.id === incomingCallRef.current?.call.id)
        ) {
          setIncomingCall(null);
        }
      }
    } catch {
      // Non-blocking refresh
    }
  }, [isAccountActive, uid]);

  // Load calling capabilities and active calls on login
  useEffect(() => {
    if (!isAccountActive) {
      setCapabilities(null);
      setActiveCalls([]);
      setIncomingCall(null);
      setPreviewDraft(null);
      void stopMediaEngine();
      setActiveCall(null);
      setParticipants([]);
      return;
    }

    let cancelled = false;
    void fetchCallCapabilities()
      .then((res) => {
        if (!cancelled) setCapabilities(res.capabilities);
      })
      .catch(() => undefined);

    void refreshActiveCalls();

    return () => {
      cancelled = true;
    };
  }, [isAccountActive, refreshActiveCalls, stopMediaEngine]);

  // Listen to SSE call_event messages
  useEffect(() => {
    if (!isAccountActive) return;

    return realtimeManager.subscribeCallEvents((payload) => {
      const eventType = typeof payload.eventType === 'string' ? payload.eventType : '';

      if (eventType === 'incoming_call' && payload.call) {
        const call = payload.call as CallRecord;
        const caller = (payload.caller ?? {}) as Record<string, unknown>;
        if (call.initiatedBy === uid) return;

        // Refresh active call list so ConversationThread banners stay synchronized
        void refreshActiveCalls();

        if (!activeCallRef.current) {
          incomingReceivedAtRef.current = Date.now();
          setIncomingCall({
            call,
            callerName:
              typeof caller.displayName === 'string' ? caller.displayName : call.conversationTitle,
            callerUsername: typeof caller.username === 'string' ? caller.username : 'member',
            callerAvatarUrl: typeof caller.avatarUrl === 'string' ? caller.avatarUrl : '',
          });
        }
        return;
      }

      if (eventType === 'signal' && payload.signal) {
        const sig = payload.signal as CallSignalRecord;
        if (activeCallRef.current?.id === sig.callId) {
          enqueueOrDispatchSignal(sig.callId, {
            id: sig.id,
            fromUid: sig.fromUid,
            kind: sig.kind,
            payloadJson: sig.payloadJson,
          });
        }
        return;
      }

      if (eventType === 'call_ended') {
        const endedCallId = typeof payload.callId === 'string' ? payload.callId : '';
        if (incomingCallRef.current?.call.id === endedCallId) {
          setIncomingCall(null);
        }
        if (activeCallRef.current?.id === endedCallId && !closingLocallyRef.current) {
          const reason =
            typeof payload.endedReason === 'string' ? payload.endedReason : 'Call ended.';
          const status = typeof payload.status === 'string' ? payload.status : 'ended';
          void stopMediaEngine();
          setActiveCall(null);
          setParticipants([]);
          setMinimized(false);
          setCallNotice({
            kind: status === 'failed' ? 'error' : 'info',
            message: reason,
          });
        }
        void refreshActiveCalls();
        return;
      }

      if (eventType === 'participant_joined' || eventType === 'participant_left' || eventType === 'participant_declined') {
        void refreshActiveCalls();
      }
    });
  }, [isAccountActive, uid, refreshActiveCalls, stopMediaEngine, enqueueOrDispatchSignal]);

  // Real-time Firestore backup listener for live calls (ensures incoming rings across tabs/instances)
  useEffect(() => {
    if (!isAccountActive || !uid) return;
    return subscribeUserLiveCalls(uid, () => {
      void refreshActiveCalls();
    });
  }, [isAccountActive, uid, refreshActiveCalls]);

  // Firestore real-time listeners while an active call is open
  useEffect(() => {
    if (!isAccountActive || !activeCall?.id) return;
    const callId = activeCall.id;

    const unsubCall = subscribeCallSession(callId, (updated) => {
      if (!updated) {
        void stopMediaEngine();
        setActiveCall(null);
        setParticipants([]);
        setMinimized(false);
        return;
      }

      setActiveCall(updated);
      if (isTerminalStatus(updated.status)) {
        if (!closingLocallyRef.current) {
          setCallNotice(formatTerminalNotice(updated));
        }
        void stopMediaEngine();
        setActiveCall(null);
        setParticipants([]);
        setMinimized(false);
        void refreshActiveCalls();
      }
    });

    const unsubParticipants = subscribeCallParticipants(callId, (rows) => {
      setParticipants(rows);
    });

    const unsubSignals = subscribeCallSignals(callId, uid, (sig) => {
      enqueueOrDispatchSignal(callId, {
        id: sig.id,
        fromUid: sig.fromUid,
        kind: sig.kind,
        payloadJson: sig.payloadJson,
      });
    });

    return () => {
      unsubCall();
      unsubParticipants();
      unsubSignals();
    };
  }, [isAccountActive, activeCall?.id, uid, stopMediaEngine, refreshActiveCalls, enqueueOrDispatchSignal]);

  // Participant heartbeat & pagehide leave beacon while in an active call
  useEffect(() => {
    if (!isAccountActive || !activeCall?.id) return;
    const callId = activeCall.id;

    const heartbeatTimer = window.setInterval(() => {
      void sendCallHeartbeatRequest(callId).catch(() => undefined);
    }, 25_000);

    const handlePageHide = () => {
      void sendCallLeaveBeacon(callId);
    };
    window.addEventListener('pagehide', handlePageHide);

    return () => {
      window.clearInterval(heartbeatTimer);
      window.removeEventListener('pagehide', handlePageHide);
    };
  }, [isAccountActive, activeCall?.id]);

  // Auto-timeout ringing outgoing call after 46s if peer never answers
  useEffect(() => {
    if (!isAccountActive || !activeCall || activeCall.status !== 'ringing') return;
    const timer = window.setTimeout(() => {
      void sweepStaleCallsRequest().catch(() => undefined);
    }, 46_000);
    return () => window.clearTimeout(timer);
  }, [isAccountActive, activeCall?.id, activeCall?.status]);

  // Ringtone interval for incoming call (respects settings & DND)
  useEffect(() => {
    if (!incomingCall || activeCall) return;
    const currentSettings = settingsRef.current;
    const shouldRing =
      currentSettings?.notify_calls !== false &&
      currentSettings?.notify_in_app !== false &&
      currentSettings?.presence_status !== 'dnd';

    if (!shouldRing) return;

    playGentleRingPulse();
    const interval = window.setInterval(() => {
      playGentleRingPulse();
    }, 3200);

    return () => {
      window.clearInterval(interval);
    };
  }, [incomingCall, activeCall]);

  // Also watch Firestore for incoming call cancellation/decline while ringing
  useEffect(() => {
    if (!incomingCall?.call.id || activeCall?.id === incomingCall.call.id) return;
    const unsub = subscribeCallSession(incomingCall.call.id, (updated) => {
      if (!updated || isTerminalStatus(updated.status)) {
        setIncomingCall(null);
      }
    });
    return () => unsub();
  }, [incomingCall?.call.id, activeCall?.id]);

  // Call duration timer when active/connected
  useEffect(() => {
    if (!activeCall) {
      setElapsedSec(0);
      return;
    }
    const baseMs =
      typeof activeCall.startedAt === 'string' && activeCall.startedAt
        ? Date.parse(activeCall.startedAt)
        : mediaState.status === 'connected'
          ? Date.now()
          : 0;

    if (!baseMs || Number.isNaN(baseMs)) {
      setElapsedSec(0);
      return;
    }

    const updateTimer = () => {
      setElapsedSec(Math.max(0, Math.floor((Date.now() - baseMs) / 1000)));
    };
    updateTimer();
    const interval = window.setInterval(updateTimer, 1000);
    return () => window.clearInterval(interval);
  }, [activeCall?.id, activeCall?.startedAt, mediaState.status]);

  // Clear banners automatically
  useEffect(() => {
    if (!callNotice) return;
    const timer = window.setTimeout(() => {
      setCallNotice(null);
    }, 6000);
    return () => window.clearTimeout(timer);
  }, [callNotice]);

  const startMediaEngine = useCallback(
    async (params: {
      call: CallRecord;
      credentials: CallJoinCredentials;
      isInitiator: boolean;
      initialMuted: boolean;
      initialVideoEnabled: boolean;
      audioInputId?: string;
      videoInputId?: string;
    }) => {
      await stopMediaEngine();

      const adapter: CallMediaAdapter =
        params.credentials.provider === 'livekit'
          ? new LiveKitCallEngine()
          : new WebRtcP2pCallEngine();

      adapterRef.current = adapter;
      adapterCallIdRef.current = params.call.id;

      // Flush any signals buffered before this adapter mounted into the adapter's ordered queue
      // BEFORE awaiting start() (which awaits getUserMedia) so arrival order is strictly preserved.
      const buffered = pendingSignalsRef.current.get(params.call.id) ?? [];
      pendingSignalsRef.current.delete(params.call.id);
      for (const sig of buffered) {
        void adapter.handleRemoteSignal(sig);
      }

      const peerUid =
        params.call.conversationType === 'direct'
          ? params.call.participantUids.find((id) => id !== uid)
          : undefined;

      await adapter.start({
        callId: params.call.id,
        myUid: uid,
        peerUid,
        isInitiator: params.isInitiator,
        callType: params.call.callType,
        initialMuted: params.initialMuted,
        initialVideoEnabled: params.initialVideoEnabled,
        credentials: params.credentials,
        audioInputId: params.audioInputId,
        videoInputId: params.videoInputId,
        onSendSignal: async (toUid, kind, payload) => {
          if (adapterRef.current !== adapter) return;
          await sendCallSignalRequest(params.call.id, {
            toUid,
            kind,
            payloadJson: JSON.stringify(payload),
          });
        },
        onRemoteHangup: () => {
          if (adapterRef.current !== adapter) return;
          void stopMediaEngine();
          setActiveCall(null);
          setParticipants([]);
          setMinimized(false);
        },
        onStateChange: (nextState) => {
          if (adapterRef.current !== adapter) return;
          setMediaState(nextState);
          if (nextState.status === 'connected') {
            setCallNotice((prev) => (prev?.kind === 'error' ? null : prev));
          }
        },
      });

      if (adapterRef.current !== adapter) return;

      const inv = await adapter.getDevices().catch(() => EMPTY_DEVICES);
      if (adapterRef.current === adapter) {
        setDevices(inv);
      }
    },
    [uid, stopMediaEngine]
  );

  const openCallPreview = useCallback((draft: CallPreviewDraft) => {
    setCallNotice(null);
    setPreviewDraft(draft);
  }, []);

  const closeCallPreview = useCallback(() => {
    if (!startingCall) {
      setPreviewDraft(null);
    }
  }, [startingCall]);

  const joinExistingCall = useCallback(
    async (
      call: CallRecord,
      options?: {
        audioMuted?: boolean;
        videoEnabled?: boolean;
        audioInputId?: string;
        videoInputId?: string;
      }
    ) => {
      setStartingCall(true);
      setCallNotice(null);
      closingLocallyRef.current = false;
      let joinedCallId: string | null = null;
      try {
        const res = await joinCallRequest(call.id, {
          audioMuted: Boolean(options?.audioMuted),
          videoEnabled:
            options?.videoEnabled !== undefined
              ? options.videoEnabled
              : call.callType === 'video',
        });
        joinedCallId = res.call.id;

        setIncomingCall(null);
        setPreviewDraft(null);
        setMinimized(false);
        setActiveCall(res.call);
        setParticipants(res.participants);

        await startMediaEngine({
          call: res.call,
          credentials: res.credentials,
          isInitiator: false,
          initialMuted: Boolean(options?.audioMuted),
          initialVideoEnabled:
            options?.videoEnabled !== undefined
              ? options.videoEnabled
              : res.call.callType === 'video',
          audioInputId: options?.audioInputId,
          videoInputId: options?.videoInputId,
        });
        void refreshActiveCalls();
      } catch (err) {
        if (joinedCallId) {
          closingLocallyRef.current = true;
          await stopMediaEngine();
          setActiveCall(null);
          setParticipants([]);
          setMinimized(false);
          await leaveCallRequest(joinedCallId, 'Media initialization failed').catch(() => undefined);
          window.setTimeout(() => {
            closingLocallyRef.current = false;
          }, 300);
        }
        const msg = err instanceof Error ? err.message : 'Unable to join call.';
        if (/already ended|already missed|already cancelled|already declined|not found/i.test(msg)) {
          setIncomingCall(null);
          void refreshActiveCalls();
        }
        setCallNotice({
          kind: 'error',
          message: msg,
        });
      } finally {
        setStartingCall(false);
      }
    },
    [startMediaEngine, stopMediaEngine, refreshActiveCalls]
  );

  const confirmStartCall = useCallback(
    async (options: {
      audioMuted: boolean;
      videoEnabled: boolean;
      audioInputId?: string;
      videoInputId?: string;
    }) => {
      if (!previewDraft) return;
      if (previewDraft.existingCall) {
        await joinExistingCall(previewDraft.existingCall, options);
        return;
      }

      setStartingCall(true);
      setCallNotice(null);
      closingLocallyRef.current = false;
      let createdCallId: string | null = null;
      try {
        const res = await initiateCallRequest({
          conversationId: previewDraft.conversationId,
          targetUid: previewDraft.targetUid,
          callType: previewDraft.callType,
        });
        createdCallId = res.call.id;

        setPreviewDraft(null);
        setMinimized(false);
        setActiveCall(res.call);
        setParticipants(res.participants);

        await startMediaEngine({
          call: res.call,
          credentials: res.credentials,
          isInitiator: !res.joinExisting,
          initialMuted: options.audioMuted,
          initialVideoEnabled: options.videoEnabled,
          audioInputId: options.audioInputId,
          videoInputId: options.videoInputId,
        });

        if (options.audioMuted || !options.videoEnabled) {
          void updateCallMediaStateRequest(res.call.id, {
            audioMuted: options.audioMuted,
            videoEnabled: options.videoEnabled,
          }).catch(() => undefined);
        }
        void refreshActiveCalls();
      } catch (err) {
        if (createdCallId) {
          closingLocallyRef.current = true;
          await stopMediaEngine();
          setActiveCall(null);
          setParticipants([]);
          setMinimized(false);
          await leaveCallRequest(createdCallId, 'Media initialization failed').catch(() => undefined);
          window.setTimeout(() => {
            closingLocallyRef.current = false;
          }, 300);
        }
        setCallNotice({
          kind: 'error',
          message: err instanceof Error ? err.message : 'Unable to start call.',
        });
      } finally {
        setStartingCall(false);
      }
    },
    [previewDraft, joinExistingCall, startMediaEngine, stopMediaEngine, refreshActiveCalls]
  );

  const acceptIncomingCall = useCallback(
    async (asVideo: boolean) => {
      const invite = incomingCallRef.current;
      if (!invite) return;
      await joinExistingCall(invite.call, {
        audioMuted: false,
        videoEnabled: asVideo,
      });
    },
    [joinExistingCall]
  );

  const declineIncomingCall = useCallback(async () => {
    const invite = incomingCallRef.current;
    if (!invite) return;
    setIncomingCall(null);
    await declineCallRequest(invite.call.id).catch(() => undefined);
    void refreshActiveCalls();
  }, [refreshActiveCalls]);

  const leaveCall = useCallback(async () => {
    const call = activeCallRef.current;
    closingLocallyRef.current = true;
    await stopMediaEngine();
    setActiveCall(null);
    setParticipants([]);
    setMinimized(false);
    if (call) {
      await leaveCallRequest(call.id, 'Left call').catch(() => undefined);
      void refreshActiveCalls();
    }
    window.setTimeout(() => {
      closingLocallyRef.current = false;
    }, 300);
  }, [stopMediaEngine, refreshActiveCalls]);

  const endCallForAll = useCallback(async () => {
    const call = activeCallRef.current;
    closingLocallyRef.current = true;
    await stopMediaEngine();
    setActiveCall(null);
    setParticipants([]);
    setMinimized(false);
    if (call) {
      await endCallRequest(call.id, 'Call ended by host').catch(() => undefined);
      void refreshActiveCalls();
    }
    window.setTimeout(() => {
      closingLocallyRef.current = false;
    }, 300);
  }, [stopMediaEngine, refreshActiveCalls]);

  const toggleMute = useCallback(async () => {
    if (!adapterRef.current || !activeCallRef.current) return;
    const current = mediaStateRef.current;
    const nextMuted = await adapterRef.current.setMuted(!current.audioMuted);
    void updateCallMediaStateRequest(activeCallRef.current.id, {
      audioMuted: nextMuted,
      videoEnabled: mediaStateRef.current.videoEnabled,
    }).catch(() => undefined);
  }, []);

  const toggleVideo = useCallback(async () => {
    if (!adapterRef.current || !activeCallRef.current) return;
    const current = mediaStateRef.current;
    const nextEnabled = await adapterRef.current.setVideoEnabled(!current.videoEnabled);
    void updateCallMediaStateRequest(activeCallRef.current.id, {
      audioMuted: mediaStateRef.current.audioMuted,
      videoEnabled: nextEnabled,
    }).catch(() => undefined);
  }, []);

  const toggleScreenShare = useCallback(async () => {
    if (!adapterRef.current || !activeCallRef.current) return;
    const current = mediaStateRef.current;
    await adapterRef.current.setScreenShareEnabled(!current.screenSharing);
  }, []);

  const switchCamera = useCallback(async () => {
    if (!adapterRef.current) return;
    await adapterRef.current.switchCamera();
  }, []);

  const selectAudioInput = useCallback(
    async (deviceId: string) => {
      setDevices((prev) => ({ ...prev, selectedAudioInputId: deviceId }));
      if (adapterRef.current) {
        await adapterRef.current.selectAudioInput(deviceId);
        await refreshDevices();
      }
    },
    [refreshDevices]
  );

  const selectVideoInput = useCallback(
    async (deviceId: string) => {
      setDevices((prev) => ({ ...prev, selectedVideoInputId: deviceId }));
      if (adapterRef.current) {
        await adapterRef.current.selectVideoInput(deviceId);
        await refreshDevices();
      }
    },
    [refreshDevices]
  );

  const selectAudioOutput = useCallback((deviceId: string) => {
    setSelectedAudioOutputId(deviceId);
    setDevices((prev) => ({ ...prev, selectedAudioOutputId: deviceId }));
  }, []);

  const dismissNotice = useCallback(() => setCallNotice(null), []);

  return (
    <CallContext.Provider
      value={{
        capabilities,
        activeCalls,
        activeCall,
        participants,
        incomingCall,
        mediaState,
        devices,
        selectedAudioOutputId,
        minimized,
        elapsedSec,
        previewDraft,
        startingCall,
        callNotice,
        openCallPreview,
        closeCallPreview,
        confirmStartCall,
        joinExistingCall,
        acceptIncomingCall,
        declineIncomingCall,
        leaveCall,
        endCallForAll,
        toggleMute,
        toggleVideo,
        toggleScreenShare,
        switchCamera,
        selectAudioInput,
        selectVideoInput,
        selectAudioOutput,
        refreshDevices,
        setMinimized,
        dismissNotice,
        refreshActiveCalls,
      }}
    >
      {children}
    </CallContext.Provider>
  );
}

export function useCalls(): CallContextValue {
  const ctx = useContext(CallContext);
  if (!ctx) throw new Error('useCalls must be used within CallProvider');
  return ctx;
}
