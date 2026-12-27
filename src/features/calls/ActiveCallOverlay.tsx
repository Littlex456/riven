import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Maximize,
  Maximize2,
  Mic,
  MicOff,
  Minimize,
  Minimize2,
  MonitorOff,
  MonitorUp,
  PhoneOff,
  PictureInPicture2,
  RefreshCw,
  SlidersHorizontal,
  Users,
  Video,
  VideoOff,
  X,
} from 'lucide-react';
import { useFirebase } from '../../app/providers/FirebaseProvider';
import { LiveReactionPicker } from '../../components/realtime/LiveReactionPicker';
import { LiveReactionsOverlay } from '../../components/realtime/LiveReactionsOverlay';
import { Avatar } from '../../components/ui/Avatar';
import { cn } from '../../lib/utilities/cn';
import { realtimeManager, type PeerPresenceInfo } from '../../services/realtimeService';
import type { CallParticipantRecord, EffectivePresenceStatus } from '../../types/domain';
import { PresenceDot } from '../messaging/PresenceBadge';
import { useCalls } from './CallContext';

function formatTimer(seconds: number): string {
  const hrs = Math.floor(seconds / 3600);
  const mins = Math.floor((seconds % 3600) / 60);
  const secs = seconds % 60;
  const mm = String(mins).padStart(2, '0');
  const ss = String(secs).padStart(2, '0');
  return hrs > 0 ? `${hrs}:${mm}:${ss}` : `${mm}:${ss}`;
}

function RemoteStreamTile({
  stream,
  participant,
  isSpeaker,
  audioOutputId,
  presenceStatus,
  videoRefCallback,
}: {
  stream: MediaStream | undefined;
  participant: CallParticipantRecord | undefined;
  isSpeaker: boolean;
  audioOutputId: string;
  presenceStatus?: EffectivePresenceStatus;
  videoRefCallback?: (el: HTMLVideoElement | null) => void;
}) {
  const videoElRef = useRef<HTMLVideoElement | null>(null);
  const audioElRef = useRef<HTMLAudioElement | null>(null);
  const [autoplayBlocked, setAutoplayBlocked] = useState(false);

  const hasLiveVideoTrack = Boolean(
    stream?.getVideoTracks().some((t) => t.readyState === 'live' && t.enabled)
  );
  const showVideo = hasLiveVideoTrack && participant?.videoEnabled !== false;

  useEffect(() => {
    const vEl = videoElRef.current;
    const aEl = audioElRef.current;
    const tryPlay = (el: HTMLMediaElement) => {
      el.play()
        .then(() => setAutoplayBlocked(false))
        .catch((err) => {
          if (err instanceof DOMException && err.name === 'NotAllowedError') {
            setAutoplayBlocked(true);
          }
        });
    };
    if (vEl && stream) {
      vEl.srcObject = stream;
      tryPlay(vEl);
    }
    if (aEl && stream) {
      aEl.srcObject = stream;
      tryPlay(aEl);
    }
  }, [stream, showVideo]);

  useEffect(() => {
    if (!audioOutputId) return;
    const target = (showVideo ? videoElRef.current : audioElRef.current) as
      | (HTMLMediaElement & { setSinkId?: (id: string) => Promise<void> })
      | null;
    if (target && typeof target.setSinkId === 'function') {
      void target.setSinkId(audioOutputId).catch(() => undefined);
    }
  }, [audioOutputId, showVideo, stream]);

  const name = participant?.displayName || 'Participant';

  return (
    <div
      className={cn(
        'relative rounded-[var(--riven-radius-lg)] overflow-hidden bg-[#151a18] border flex items-center justify-center min-h-[200px] h-full w-full transition-colors',
        isSpeaker ? 'border-[var(--riven-accent)] ring-1 ring-[var(--riven-accent)]' : 'border-white/10'
      )}
    >
      {stream && !showVideo && <audio ref={audioElRef} autoPlay playsInline />}

      {stream && showVideo ? (
        <video
          ref={(el) => {
            videoElRef.current = el;
            videoRefCallback?.(el);
          }}
          autoPlay
          playsInline
          className="size-full object-cover"
        />
      ) : (
        <div className="flex flex-col items-center gap-3 p-6 text-center">
          <Avatar
            name={name}
            src={participant?.avatarUrl || undefined}
            size="lg"
            className="size-20 sm:size-24 text-2xl border-white/20"
          />
          <div>
            <p className="text-sm font-semibold text-[#f1f4f2]">{name}</p>
            <p className="text-xs text-[#9ca6a1] mt-0.5">
              {participant?.status === 'ringing' || participant?.status === 'invited'
                ? 'Ringing...'
                : participant?.status === 'connecting'
                  ? 'Connecting...'
                  : 'Camera off'}
            </p>
          </div>
        </div>
      )}

      {autoplayBlocked && stream && (
        <button
          type="button"
          onClick={() => {
            const target = showVideo ? videoElRef.current : audioElRef.current;
            if (target) {
              void target
                .play()
                .then(() => setAutoplayBlocked(false))
                .catch(() => undefined);
            }
          }}
          className="absolute top-3 left-3 z-10 px-3 py-1.5 rounded-[var(--riven-radius-sm)] bg-[var(--riven-accent)] text-[var(--riven-accent-ink)] text-[11px] font-semibold cursor-pointer shadow"
        >
          Tap to enable audio
        </button>
      )}

      <div className="absolute inset-x-0 bottom-0 p-3 bg-gradient-to-t from-black/80 via-black/35 to-transparent flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0 text-xs text-white font-medium">
          {presenceStatus && (
            <PresenceDot status={presenceStatus} className="ring-black/60 size-2" />
          )}
          <span className="truncate">{name}</span>
          {participant?.username && (
            <span className="text-[#adb6b1] font-mono text-[11px] truncate">
              @{participant.username}
            </span>
          )}
        </div>
        {participant?.audioMuted && (
          <span
            aria-label="Muted"
            className="size-7 rounded-[var(--riven-radius-sm)] bg-black/70 text-[var(--riven-danger)] inline-flex items-center justify-center shrink-0"
          >
            <MicOff className="size-3.5" />
          </span>
        )}
      </div>
    </div>
  );
}

function MinimizedAudioSink({
  stream,
  audioOutputId,
}: {
  stream: MediaStream;
  audioOutputId: string;
}) {
  const audioRef = useRef<HTMLAudioElement | null>(null);

  useEffect(() => {
    const el = audioRef.current as
      | (HTMLAudioElement & { setSinkId?: (id: string) => Promise<void> })
      | null;
    if (!el) return;
    el.srcObject = stream;
    void el.play().catch(() => undefined);
    if (audioOutputId && typeof el.setSinkId === 'function') {
      void el.setSinkId(audioOutputId).catch(() => undefined);
    }
  }, [stream, audioOutputId]);

  return <audio ref={audioRef} autoPlay playsInline className="hidden" />;
}

export function ActiveCallOverlay() {
  const { user } = useFirebase();
  const uid = user?.uid ?? '';
  const {
    activeCall,
    participants,
    mediaState,
    devices,
    selectedAudioOutputId,
    minimized,
    elapsedSec,
    callNotice,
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
  } = useCalls();

  const [drawerMode, setDrawerMode] = useState<'none' | 'participants' | 'devices'>('none');
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [presenceMap, setPresenceMap] = useState<Record<string, PeerPresenceInfo>>({});
  const [reactionNotice, setReactionNotice] = useState<string | null>(null);
  const stageContainerRef = useRef<HTMLDivElement | null>(null);
  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  const primaryRemoteVideoRef = useRef<HTMLVideoElement | null>(null);

  useEffect(() => {
    if (!activeCall) return;
    const otherUids = participants
      .map((p) => p.uid)
      .filter((id) => id && id !== uid);
    if (otherUids.length > 0) {
      realtimeManager.watchPeers(otherUids);
    }
    return realtimeManager.subscribePresence((map) => setPresenceMap(map));
  }, [activeCall, participants, uid]);

  useEffect(() => {
    if (localVideoRef.current) {
      localVideoRef.current.srcObject = mediaState.localStream;
      if (mediaState.localStream && mediaState.videoEnabled) {
        void localVideoRef.current.play().catch(() => undefined);
      }
    }
  }, [activeCall?.id, mediaState.localStream, mediaState.videoEnabled, minimized]);

  useEffect(() => {
    if (drawerMode === 'devices') {
      void refreshDevices();
    }
  }, [drawerMode, refreshDevices]);

  useEffect(() => {
    const onFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  const remoteEntries = useMemo(() => {
    if (!activeCall) return [];

    if (activeCall.conversationType === 'direct') {
      const peer = participants.find((p) => p.uid !== uid);
      const peerUid = peer?.uid || activeCall.participantUids.find((id) => id !== uid) || 'remote';
      const stream = mediaState.remoteStreams[peerUid] || Object.values(mediaState.remoteStreams)[0];
      return [{ uid: peerUid, participant: peer, stream }];
    }

    const otherParticipants = participants.filter(
      (p) => p.uid !== uid && p.status !== 'left' && p.status !== 'declined' && p.status !== 'kicked'
    );
    const knownUids = new Set(otherParticipants.map((p) => p.uid));
    const entries: Array<{
      uid: string;
      participant: CallParticipantRecord | undefined;
      stream: MediaStream | undefined;
    }> = otherParticipants.map((p) => ({
      uid: p.uid,
      participant: p,
      stream: mediaState.remoteStreams[p.uid],
    }));

    for (const [streamUid, stream] of Object.entries(mediaState.remoteStreams)) {
      if (!knownUids.has(streamUid) && streamUid !== uid) {
        entries.push({ uid: streamUid, participant: undefined, stream });
      }
    }
    return entries;
  }, [activeCall, participants, uid, mediaState.remoteStreams]);

  const activeScreenShare = useMemo(() => {
    const remoteEntry = Object.entries(mediaState.remoteScreenStreams).find(
      ([, stream]) => stream.getVideoTracks().some((t) => t.readyState === 'live')
    );
    if (remoteEntry) {
      const [ownerUid, stream] = remoteEntry;
      const participant = participants.find((p) => p.uid === ownerUid);
      return {
        label: `${participant?.displayName || 'Participant'} is sharing their screen`,
        stream,
        isLocal: false,
      };
    }
    if (
      mediaState.localScreenStream &&
      mediaState.localScreenStream.getVideoTracks().some((t) => t.readyState === 'live')
    ) {
      return {
        label: 'You are sharing your screen',
        stream: mediaState.localScreenStream,
        isLocal: true,
      };
    }
    return null;
  }, [mediaState.remoteScreenStreams, mediaState.localScreenStream, participants]);

  const screenShareSupported =
    typeof navigator !== 'undefined' &&
    Boolean(navigator.mediaDevices && typeof navigator.mediaDevices.getDisplayMedia === 'function') &&
    activeCall?.provider === 'livekit';

  const statusText = useMemo(() => {
    if (!activeCall) return '';
    if (mediaState.status === 'failed') return 'Connection failed';
    if (mediaState.status === 'reconnecting') return 'Reconnecting...';
    if (activeCall.status === 'ringing' && remoteEntries.every((e) => !e.stream)) {
      return 'Calling...';
    }
    if (mediaState.status === 'connected' || activeCall.status === 'active') {
      return formatTimer(elapsedSec);
    }
    return 'Connecting...';
  }, [activeCall, mediaState.status, remoteEntries, elapsedSec]);

  const canEndForAll =
    Boolean(activeCall) &&
    (activeCall?.conversationType === 'group' ? activeCall.hostUid === uid : false);

  const toggleFullscreen = async () => {
    try {
      if (!document.fullscreenElement && stageContainerRef.current) {
        await stageContainerRef.current.requestFullscreen();
      } else if (document.fullscreenElement) {
        await document.exitFullscreen();
      }
    } catch {
      // Fullscreen unsupported or blocked
    }
  };

  const toggleNativePip = async () => {
    try {
      if (document.pictureInPictureElement) {
        await document.exitPictureInPicture();
      } else if (
        primaryRemoteVideoRef.current &&
        document.pictureInPictureEnabled &&
        typeof primaryRemoteVideoRef.current.requestPictureInPicture === 'function'
      ) {
        await primaryRemoteVideoRef.current.requestPictureInPicture();
      }
    } catch {
      // PiP unsupported or no active video frame
    }
  };

  return (
    <>
      {/* Call Status / Error Notice Toast */}
      {callNotice && !activeCall && (
        <div
          role={callNotice.kind === 'error' ? 'alert' : 'status'}
          className={cn(
            'fixed bottom-20 lg:bottom-5 right-4 z-50 max-w-sm rounded-[var(--riven-radius-lg)] border px-4 py-3 shadow-[var(--riven-shadow-md)] flex items-start gap-2.5 text-xs',
            callNotice.kind === 'error'
              ? 'border-[var(--riven-danger)]/50 bg-[var(--riven-danger-soft)] text-[var(--riven-danger)]'
              : 'border-[var(--riven-border-strong)] bg-[var(--riven-bg-surface)] text-[var(--riven-text-primary)]'
          )}
        >
          <span className="flex-1 leading-snug">{callNotice.message}</span>
          <button
            type="button"
            onClick={dismissNotice}
            aria-label="Dismiss call notice"
            className="p-0.5 opacity-75 hover:opacity-100 cursor-pointer shrink-0"
          >
            <X className="size-3.5" />
          </button>
        </div>
      )}

      {/* Active Call: Minimized Persistent Floating Bar */}
      {activeCall && minimized && (
        <div
          role="region"
          aria-label="Active call controls"
          className="fixed bottom-20 lg:bottom-5 right-3 sm:right-5 z-50 w-[min(360px,calc(100vw-1.5rem))] rounded-[var(--riven-radius-xl)] border border-[var(--riven-border-strong)] bg-[#141816] text-[#f1f4f2] shadow-[var(--riven-shadow-md)] p-3 flex items-center justify-between gap-3"
        >
          {remoteEntries.map((entry) =>
            entry.stream ? (
              <MinimizedAudioSink
                key={`min-audio-${entry.uid}`}
                stream={entry.stream}
                audioOutputId={selectedAudioOutputId}
              />
            ) : null
          )}
          <button
            type="button"
            onClick={() => setMinimized(false)}
            className="flex items-center gap-2.5 min-w-0 flex-1 text-left cursor-pointer"
          >
            <Avatar name={activeCall.conversationTitle || 'Call'} size="sm" />
            <div className="min-w-0">
              <p className="text-xs font-semibold truncate">{activeCall.conversationTitle || 'Active Call'}</p>
              <p className="text-[11px] font-mono tabular-nums text-[#34c79b] truncate">
                {statusText}
                {mediaState.quality !== 'unknown' ? ` · ${mediaState.quality}` : ''}
              </p>
            </div>
          </button>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => void toggleMute()}
              aria-label={mediaState.audioMuted ? 'Unmute microphone' : 'Mute microphone'}
              className={cn(
                'min-h-[44px] min-w-[44px] rounded-[var(--riven-radius-md)] inline-flex items-center justify-center cursor-pointer transition-colors',
                mediaState.audioMuted
                  ? 'bg-[var(--riven-danger)] text-white'
                  : 'bg-white/10 text-white hover:bg-white/20'
              )}
            >
              {mediaState.audioMuted ? <MicOff className="size-4" /> : <Mic className="size-4" />}
            </button>
            <button
              type="button"
              onClick={() => setMinimized(false)}
              aria-label="Expand call view"
              className="min-h-[44px] min-w-[44px] rounded-[var(--riven-radius-md)] bg-white/10 text-white hover:bg-white/20 inline-flex items-center justify-center cursor-pointer"
            >
              <Maximize2 className="size-4" />
            </button>
            <button
              type="button"
              onClick={() => void leaveCall()}
              aria-label="Leave call"
              className="min-h-[44px] min-w-[44px] rounded-[var(--riven-radius-md)] bg-[var(--riven-danger)] text-white hover:opacity-90 inline-flex items-center justify-center cursor-pointer"
            >
              <PhoneOff className="size-4" />
            </button>
          </div>
        </div>
      )}

      {/* Active Call: Expanded Stage */}
      {activeCall && !minimized && (
        <div
          ref={stageContainerRef}
          role="dialog"
          aria-modal="true"
          aria-label="Active call session"
          className="fixed inset-0 z-50 bg-[#0d1110] text-[#f1f4f2] flex flex-col"
        >
          {/* Top Stage Bar */}
          <header className="px-4 sm:px-6 h-16 border-b border-white/10 flex items-center justify-between gap-3 shrink-0">
            <div className="min-w-0">
              <h2 className="text-sm sm:text-base font-semibold truncate text-[#f1f4f2]">
                {activeCall.conversationTitle || 'RIVEN Call'}
              </h2>
              <div className="flex items-center gap-2 text-xs text-[#9ca6a1] font-mono tabular-nums">
                <span className={cn(mediaState.status === 'connected' && 'text-[#34c79b]')}>
                  {statusText}
                </span>
                <span aria-hidden="true">·</span>
                <span>{activeCall.provider === 'livekit' ? 'Group' : 'Direct'}</span>
                {mediaState.quality !== 'unknown' && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="capitalize">{mediaState.quality}</span>
                  </>
                )}
              </div>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => setDrawerMode((m) => (m === 'participants' ? 'none' : 'participants'))}
                aria-label="Toggle participants list"
                className={cn(
                  'min-h-[44px] px-3 rounded-[var(--riven-radius-md)] text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer transition-colors',
                  drawerMode === 'participants'
                    ? 'bg-[var(--riven-accent)] text-[var(--riven-accent-ink)]'
                    : 'bg-white/10 text-white hover:bg-white/15'
                )}
              >
                <Users className="size-4" />
                <span className="hidden sm:inline tabular-nums">{participants.length}</span>
              </button>

              <button
                type="button"
                onClick={() => setDrawerMode((m) => (m === 'devices' ? 'none' : 'devices'))}
                aria-label="Audio and video devices"
                className={cn(
                  'min-h-[44px] min-w-[44px] rounded-[var(--riven-radius-md)] inline-flex items-center justify-center cursor-pointer transition-colors',
                  drawerMode === 'devices'
                    ? 'bg-[var(--riven-accent)] text-[var(--riven-accent-ink)]'
                    : 'bg-white/10 text-white hover:bg-white/15'
                )}
              >
                <SlidersHorizontal className="size-4" />
              </button>

              {typeof document !== 'undefined' && document.pictureInPictureEnabled && (
                <button
                  type="button"
                  onClick={() => void toggleNativePip()}
                  aria-label="Picture in picture"
                  className="hidden sm:inline-flex min-h-[44px] min-w-[44px] rounded-[var(--riven-radius-md)] bg-white/10 text-white hover:bg-white/15 items-center justify-center cursor-pointer"
                >
                  <PictureInPicture2 className="size-4" />
                </button>
              )}

              <button
                type="button"
                onClick={() => void toggleFullscreen()}
                aria-label={isFullscreen ? 'Exit fullscreen' : 'Fullscreen'}
                className="hidden sm:inline-flex min-h-[44px] min-w-[44px] rounded-[var(--riven-radius-md)] bg-white/10 text-white hover:bg-white/15 items-center justify-center cursor-pointer"
              >
                {isFullscreen ? <Minimize className="size-4" /> : <Maximize className="size-4" />}
              </button>

              <button
                type="button"
                onClick={() => setMinimized(true)}
                aria-label="Minimize call"
                className="min-h-[44px] min-w-[44px] rounded-[var(--riven-radius-md)] bg-white/10 text-white hover:bg-white/15 inline-flex items-center justify-center cursor-pointer"
              >
                <Minimize2 className="size-4" />
              </button>
            </div>
          </header>

          {/* Media Warning / Error Banner */}
          {(mediaState.error || mediaState.warning) && (
            <div
              role="alert"
              className={cn(
                'mx-4 mt-3 px-4 py-2.5 rounded-[var(--riven-radius-md)] border text-xs flex items-center gap-2',
                mediaState.error
                  ? 'border-[var(--riven-danger)]/50 bg-[#2d1414] text-[#fca5a5]'
                  : 'border-[var(--riven-warning)]/40 bg-[#2b200d] text-[#fbbf24]'
              )}
            >
              <AlertTriangle className="size-4 shrink-0" />
              <span className="flex-1">{mediaState.error || mediaState.warning}</span>
              {mediaState.status === 'failed' && (
                <button
                  type="button"
                  onClick={() => void leaveCall()}
                  className="px-2.5 py-1 rounded bg-[var(--riven-danger)] text-white font-semibold cursor-pointer shrink-0"
                >
                  Close
                </button>
              )}
            </div>
          )}

          {/* Main Stage + Optional Side Drawer */}
          <div className="flex-1 min-h-0 flex overflow-hidden p-3 sm:p-5 gap-4 relative">
            <div className="flex-1 min-h-0 flex flex-col gap-3">
              {activeScreenShare && (
                <div className="relative flex-1 min-h-[240px] rounded-[var(--riven-radius-lg)] overflow-hidden bg-black border border-[var(--riven-accent)]/60 flex items-center justify-center">
                  <video
                    ref={(el) => {
                      if (el && el.srcObject !== activeScreenShare.stream) {
                        el.srcObject = activeScreenShare.stream;
                        void el.play().catch(() => undefined);
                      }
                    }}
                    autoPlay
                    muted={activeScreenShare.isLocal}
                    playsInline
                    className="size-full object-contain"
                  />
                  <div className="absolute top-3 left-3 px-2.5 py-1 rounded-[var(--riven-radius-sm)] bg-black/75 border border-white/15 text-[11px] font-medium text-white inline-flex items-center gap-1.5">
                    <MonitorUp className="size-3.5 text-[#34c79b]" />
                    <span>{activeScreenShare.label}</span>
                  </div>
                </div>
              )}

              <div
                className={cn(
                  'min-h-0 grid gap-3',
                  activeScreenShare ? 'h-28 sm:h-36 shrink-0 grid-flow-col auto-cols-[minmax(160px,1fr)] overflow-x-auto' : 'flex-1',
                  !activeScreenShare && (
                    remoteEntries.length <= 1
                      ? 'grid-cols-1'
                      : remoteEntries.length === 2
                        ? 'grid-cols-1 sm:grid-cols-2'
                        : remoteEntries.length <= 4
                          ? 'grid-cols-2'
                          : 'grid-cols-2 lg:grid-cols-3'
                  )
                )}
              >
                {remoteEntries.length === 0 ? (
                  <div className="rounded-[var(--riven-radius-lg)] bg-[#151a18] border border-white/10 flex flex-col items-center justify-center gap-3 p-8 text-center">
                    <Avatar name={activeCall.conversationTitle || 'Call'} size="lg" className="size-24 text-2xl" />
                    <p className="text-sm font-semibold">{activeCall.conversationTitle}</p>
                    <p className="text-xs text-[#9ca6a1]">Waiting for others to join...</p>
                  </div>
                ) : (
                  remoteEntries.map((entry, idx) => (
                    <RemoteStreamTile
                      key={entry.uid}
                      stream={entry.stream}
                      participant={entry.participant}
                      isSpeaker={mediaState.activeSpeakerUid === entry.uid}
                      audioOutputId={selectedAudioOutputId}
                      presenceStatus={presenceMap[entry.uid]?.status}
                      videoRefCallback={
                        idx === 0
                          ? (el) => {
                              primaryRemoteVideoRef.current = el;
                            }
                          : undefined
                      }
                    />
                  ))
                )}
              </div>
            </div>

            {/* Ephemeral Live Reactions Overlay */}
            <LiveReactionsOverlay
              scope="call"
              targetId={activeCall.id}
              className="fixed bottom-24 right-4 sm:right-6 w-48 h-64 z-20"
            />

            {/* Local Self-View PiP Overlay */}
            <div
              className={cn(
                'rounded-[var(--riven-radius-md)] overflow-hidden border border-white/20 bg-[#141816] shadow-lg flex items-center justify-center',
                drawerMode === 'none'
                  ? 'fixed bottom-24 right-5 sm:right-7 w-28 sm:w-44 aspect-video z-10'
                  : 'hidden md:flex fixed bottom-24 right-84 w-36 aspect-video z-10'
              )}
            >
              {mediaState.localStream && mediaState.videoEnabled ? (
                <video
                  ref={localVideoRef}
                  autoPlay
                  muted
                  playsInline
                  className={cn(
                    'size-full object-cover',
                    mediaState.facingMode === 'user' && '-scale-x-100'
                  )}
                />
              ) : (
                <div className="flex flex-col items-center gap-1 text-[10px] text-[#9ca6a1] p-2 text-center">
                  <VideoOff className="size-4 opacity-70" />
                  <span>You</span>
                </div>
              )}
              {mediaState.audioMuted && (
                <span className="absolute top-1.5 right-1.5 size-6 rounded bg-black/75 text-[var(--riven-danger)] inline-flex items-center justify-center">
                  <MicOff className="size-3" />
                </span>
              )}
            </div>

            {/* Side Drawer: Participants or Devices */}
            {drawerMode !== 'none' && (
              <aside className="w-full sm:w-72 shrink-0 rounded-[var(--riven-radius-lg)] border border-white/10 bg-[#141816] p-4 flex flex-col gap-3 overflow-y-auto">
                <div className="flex items-center justify-between pb-2 border-b border-white/10">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-[#9ca6a1]">
                    {drawerMode === 'participants' ? `Participants (${participants.length})` : 'Audio & Video'}
                  </h3>
                  <button
                    type="button"
                    onClick={() => setDrawerMode('none')}
                    aria-label="Close drawer"
                    className="p-1 text-[#9ca6a1] hover:text-white cursor-pointer"
                  >
                    <X className="size-4" />
                  </button>
                </div>

                {drawerMode === 'participants' ? (
                  <ul className="divide-y divide-white/10">
                    {participants.map((p) => (
                      <li key={p.uid} className="py-2.5 flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <div className="relative shrink-0">
                            <Avatar name={p.displayName} src={p.avatarUrl || undefined} size="sm" />
                            {p.uid !== uid && (
                              <PresenceDot
                                status={presenceMap[p.uid]?.status ?? 'offline'}
                                className="absolute -bottom-0.5 -right-0.5 ring-[#141816]"
                              />
                            )}
                          </div>
                          <div className="min-w-0">
                            <p className="text-xs font-medium text-[#f1f4f2] truncate">
                              {p.displayName} {p.uid === uid ? '(You)' : ''}
                            </p>
                            <p className="text-[11px] text-[#9ca6a1] capitalize">{p.status}</p>
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5 text-[#9ca6a1] shrink-0">
                          {p.audioMuted ? <MicOff className="size-3.5 text-[var(--riven-danger)]" /> : <Mic className="size-3.5" />}
                          {p.videoEnabled ? <Video className="size-3.5" /> : <VideoOff className="size-3.5 opacity-50" />}
                        </div>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <div className="flex flex-col gap-3 text-xs">
                    <div className="flex flex-col gap-1">
                      <label className="text-[#9ca6a1] font-medium">Microphone</label>
                      <select
                        value={devices.selectedAudioInputId}
                        onChange={(e) => void selectAudioInput(e.target.value)}
                        className="min-h-[40px] px-2.5 rounded-[var(--riven-radius-sm)] border border-white/15 bg-[#0d1110] text-white"
                      >
                        {devices.audioInputs.map((d) => (
                          <option key={d.deviceId} value={d.deviceId}>
                            {d.label}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="flex flex-col gap-1">
                      <label className="text-[#9ca6a1] font-medium">Camera</label>
                      <select
                        value={devices.selectedVideoInputId}
                        onChange={(e) => void selectVideoInput(e.target.value)}
                        className="min-h-[40px] px-2.5 rounded-[var(--riven-radius-sm)] border border-white/15 bg-[#0d1110] text-white"
                      >
                        {devices.videoInputs.map((d) => (
                          <option key={d.deviceId} value={d.deviceId}>
                            {d.label}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="flex flex-col gap-1">
                      <label className="text-[#9ca6a1] font-medium">Speaker / Output</label>
                      <select
                        value={selectedAudioOutputId || devices.selectedAudioOutputId}
                        onChange={(e) => selectAudioOutput(e.target.value)}
                        className="min-h-[40px] px-2.5 rounded-[var(--riven-radius-sm)] border border-white/15 bg-[#0d1110] text-white"
                      >
                        {devices.audioOutputs.length === 0 ? (
                          <option value="">System default speaker</option>
                        ) : (
                          devices.audioOutputs.map((d) => (
                            <option key={d.deviceId} value={d.deviceId}>
                              {d.label}
                            </option>
                          ))
                        )}
                      </select>
                    </div>
                  </div>
                )}
              </aside>
            )}
          </div>

          {/* Bottom Control Dock */}
          <footer className="px-4 py-4 border-t border-white/10 bg-[#141816] flex flex-wrap items-center justify-center gap-2.5 sm:gap-3 shrink-0 pb-safe">
            <button
              type="button"
              onClick={() => void toggleMute()}
              aria-label={mediaState.audioMuted ? 'Unmute microphone' : 'Mute microphone'}
              className={cn(
                'min-h-[48px] px-4 rounded-[var(--riven-radius-md)] text-xs font-semibold inline-flex items-center gap-2 cursor-pointer transition-colors',
                mediaState.audioMuted
                  ? 'bg-[var(--riven-danger)] text-white'
                  : 'bg-white/10 text-white hover:bg-white/20'
              )}
            >
              {mediaState.audioMuted ? <MicOff className="size-4.5" /> : <Mic className="size-4.5" />}
              <span>{mediaState.audioMuted ? 'Unmute' : 'Mute'}</span>
            </button>

            <button
              type="button"
              onClick={() => void toggleVideo()}
              aria-label={mediaState.videoEnabled ? 'Turn camera off' : 'Turn camera on'}
              className={cn(
                'min-h-[48px] px-4 rounded-[var(--riven-radius-md)] text-xs font-semibold inline-flex items-center gap-2 cursor-pointer transition-colors',
                !mediaState.videoEnabled
                  ? 'bg-white/10 text-[#9ca6a1] hover:bg-white/20'
                  : 'bg-white/15 text-white hover:bg-white/25'
              )}
            >
              {mediaState.videoEnabled ? (
                <Video className="size-4.5" />
              ) : (
                <VideoOff className="size-4.5" />
              )}
              <span>{mediaState.videoEnabled ? 'Camera on' : 'Camera off'}</span>
            </button>

            {screenShareSupported && (
              <button
                type="button"
                onClick={() => void toggleScreenShare()}
                aria-label={mediaState.screenSharing ? 'Stop sharing screen' : 'Share screen'}
                className={cn(
                  'hidden sm:inline-flex min-h-[48px] px-4 rounded-[var(--riven-radius-md)] text-xs font-semibold items-center gap-2 cursor-pointer transition-colors',
                  mediaState.screenSharing
                    ? 'bg-[var(--riven-accent)] text-[var(--riven-accent-ink)]'
                    : 'bg-white/10 text-white hover:bg-white/20'
                )}
              >
                {mediaState.screenSharing ? (
                  <MonitorOff className="size-4.5" />
                ) : (
                  <MonitorUp className="size-4.5" />
                )}
                <span>{mediaState.screenSharing ? 'Stop share' : 'Share screen'}</span>
              </button>
            )}

            {mediaState.videoEnabled && (
              <button
                type="button"
                onClick={() => void switchCamera()}
                aria-label="Flip camera"
                className="min-h-[48px] min-w-[48px] px-3.5 rounded-[var(--riven-radius-md)] bg-white/10 text-white hover:bg-white/20 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <RefreshCw className="size-4" />
                <span className="hidden sm:inline">Flip</span>
              </button>
            )}

            <LiveReactionPicker
              scope="call"
              targetId={activeCall.id}
              surface="dark"
              placement="top"
              onError={(msg) => {
                setReactionNotice(msg);
                window.setTimeout(() => setReactionNotice(null), 2600);
              }}
            />

            <button
              type="button"
              onClick={() => void leaveCall()}
              aria-label="Leave call"
              className="min-h-[48px] px-5 rounded-[var(--riven-radius-md)] bg-[var(--riven-danger)] text-white hover:opacity-90 text-xs font-semibold inline-flex items-center gap-2 cursor-pointer"
            >
              <PhoneOff className="size-4.5" />
              <span>{activeCall.conversationType === 'direct' ? 'End call' : 'Leave'}</span>
            </button>

            {canEndForAll && (
              <button
                type="button"
                onClick={() => void endCallForAll()}
                className="min-h-[48px] px-4 rounded-[var(--riven-radius-md)] border border-[var(--riven-danger)]/50 text-[#f87171] hover:bg-[var(--riven-danger-soft)]/20 text-xs font-semibold cursor-pointer"
              >
                End for all
              </button>
            )}
            {reactionNotice && (
              <span role="status" className="w-full text-center text-[11px] text-[#fbbf24]">
                {reactionNotice}
              </span>
            )}
          </footer>
        </div>
      )}
    </>
  );
}
