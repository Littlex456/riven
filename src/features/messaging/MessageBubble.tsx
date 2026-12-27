import { useEffect, useRef, useState, type CSSProperties } from 'react';
import {
  Bell,
  Bookmark,
  Brain,
  Check,
  CheckCheck,
  Copy,
  Download,
  ExternalLink,
  FileText,
  Flag,
  Forward,
  History,
  Languages,
  MoreHorizontal,
  Pause,
  Pencil,
  Pin,
  Play,
  Reply,
  RotateCcw,
  Share2,
  SmilePlus,
  Sparkles,
  Subtitles,
  Timer,
  Trash2,
} from 'lucide-react';
import { useGestures } from '../../app/providers/GestureProvider';
import { GestureReactionPad } from '../../components/gestures/GestureReactionPad';
import { Avatar } from '../../components/ui/Avatar';
import { useLongPress } from '../../hooks/gestures/useLongPress';
import { voicePlaybackCoordinator } from '../../lib/audio/voicePlaybackCoordinator';
import { decodeWaveformFromUrl } from '../../lib/audio/waveformDecoder';
import { cn } from '../../lib/utilities/cn';
import {
  ALLOWED_REACTION_EMOJIS,
  formatRemainingDuration,
  isSafeHttpUrl,
  isSafeMediaOrDownloadUrl,
  TRANSLATION_LANGUAGES,
} from '../../lib/validation/primitives';
import { formatBytes, loadAttachmentSourceUrl } from '../../services/attachmentService';
import { summarizeVoiceTranscript, type TranscriptSummaryResult } from '../../services/linkPreviewService';
import { timestampToMillis } from '../../services/messagingService';
import { getAccessibleInkColor, hexToRgba } from '../../constants/atmospheres';
import { RevealMessageCard } from './RevealMessageCard';
import { WhisperMessageCard } from './WhisperMessageCard';
import type { ChatAtmosphereConfig } from '../../types/atmosphere';
import type {
  ConversationType,
  Message,
  MessageAttachmentRef,
  MessageReaction,
  MessageTranslationRecord,
  PublicUser,
} from '../../types/domain';

function formatMessageTime(val: unknown): string {
  const ms = timestampToMillis(val);
  if (!ms) return '';
  return new Date(ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

function ImageAttachmentView({
  conversationId,
  attachment,
  onOpenLightbox,
}: {
  conversationId: string;
  attachment: MessageAttachmentRef;
  onOpenLightbox: (src: string, fileName: string) => void;
}) {
  const initialSafeUrl = isSafeMediaOrDownloadUrl(attachment.downloadUrl)
    ? attachment.downloadUrl ?? null
    : null;
  const [fullSrc, setFullSrc] = useState<string | null>(initialSafeUrl);
  const [loading, setLoading] = useState(false);

  const previewSrc =
    fullSrc ||
    (isSafeMediaOrDownloadUrl(attachment.thumbnailDataUrl) ? attachment.thumbnailDataUrl : '') ||
    '';

  const handleOpen = async () => {
    if (fullSrc && isSafeMediaOrDownloadUrl(fullSrc)) {
      onOpenLightbox(fullSrc, attachment.fileName);
      return;
    }
    setLoading(true);
    try {
      const loaded = await loadAttachmentSourceUrl(conversationId, attachment);
      if (isSafeMediaOrDownloadUrl(loaded)) {
        setFullSrc(loaded);
        onOpenLightbox(loaded, attachment.fileName);
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <button
      type="button"
      onClick={() => void handleOpen()}
      className="block rounded-[var(--riven-radius-md)] overflow-hidden border border-black/10 dark:border-white/10 max-w-[260px] cursor-pointer text-left"
    >
      {previewSrc ? (
        <img
          src={previewSrc}
          alt={attachment.fileName}
          className="max-h-60 w-auto object-cover block"
        />
      ) : (
        <div className="px-3 py-4 text-xs">{loading ? 'Loading image...' : attachment.fileName}</div>
      )}
    </button>
  );
}

function DocumentAttachmentView({
  conversationId,
  attachment,
  isMine,
}: {
  conversationId: string;
  attachment: MessageAttachmentRef;
  isMine: boolean;
}) {
  const [downloading, setDownloading] = useState(false);

  const handleDownload = async () => {
    setDownloading(true);
    try {
      const src = await loadAttachmentSourceUrl(conversationId, attachment);
      if (!isSafeMediaOrDownloadUrl(src)) {
        return;
      }
      const anchor = document.createElement('a');
      anchor.href = src;
      anchor.download = attachment.fileName;
      anchor.rel = 'noopener noreferrer';
      document.body.appendChild(anchor);
      anchor.click();
      document.body.removeChild(anchor);
    } finally {
      setDownloading(false);
    }
  };

  return (
    <button
      type="button"
      onClick={() => void handleDownload()}
      disabled={downloading}
      className={cn(
        'w-full max-w-[260px] px-3 py-2.5 rounded-[var(--riven-radius-md)] flex items-center justify-between gap-2.5 border text-left cursor-pointer transition-opacity hover:opacity-90',
        isMine
          ? 'border-white/25 bg-black/15 text-current'
          : 'border-[var(--riven-border)] bg-[var(--riven-bg-subtle)] text-[var(--riven-text-primary)]'
      )}
    >
      <div className="flex items-center gap-2.5 min-w-0">
        <FileText className="size-4 shrink-0" />
        <div className="min-w-0">
          <p className="text-xs font-medium truncate">{attachment.fileName}</p>
          <p className="text-[10px] opacity-75 font-mono">
            {formatBytes(attachment.sizeBytes)} · {attachment.mimeType.split('/')[1] || 'file'}
          </p>
        </div>
      </div>
      <Download className="size-4 shrink-0" />
    </button>
  );
}

function VideoAttachmentView({
  conversationId,
  attachment,
  isMine,
}: {
  conversationId: string;
  attachment: MessageAttachmentRef;
  isMine: boolean;
}) {
  const initialSafeUrl = isSafeMediaOrDownloadUrl(attachment.downloadUrl)
    ? attachment.downloadUrl ?? null
    : null;
  const [src, setSrc] = useState<string | null>(initialSafeUrl);
  const [loading, setLoading] = useState(false);

  const loadVideo = async () => {
    if (src) return;
    setLoading(true);
    try {
      const loaded = await loadAttachmentSourceUrl(conversationId, attachment);
      if (isSafeMediaOrDownloadUrl(loaded)) setSrc(loaded);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      className={cn(
        'max-w-[280px] rounded-[var(--riven-radius-md)] overflow-hidden border',
        isMine
          ? 'border-white/25 bg-black/20'
          : 'border-[var(--riven-border)] bg-[var(--riven-bg-subtle)]'
      )}
    >
      {src ? (
        <video controls src={src} className="max-h-60 w-full block bg-black" preload="metadata" />
      ) : (
        <button
          type="button"
          onClick={() => void loadVideo()}
          disabled={loading}
          className="w-full px-3 py-4 flex items-center justify-center gap-2 text-xs cursor-pointer hover:opacity-90"
        >
          <Play className="size-4" />
          <span>{loading ? 'Loading video...' : `Play ${attachment.fileName}`}</span>
        </button>
      )}
      <div className="px-2.5 py-1.5 flex items-center justify-between gap-2 text-[10px] font-mono opacity-80">
        <span className="truncate">{attachment.fileName}</span>
        <span>{formatBytes(attachment.sizeBytes)}</span>
      </div>
    </div>
  );
}

const FALLBACK_WAVEFORM = [
  0.22, 0.35, 0.58, 0.42, 0.72, 0.85, 0.54, 0.32, 0.64, 0.78, 0.48, 0.36, 0.7, 0.9,
  0.62, 0.4, 0.52, 0.68, 0.45, 0.28, 0.56, 0.74, 0.44, 0.3,
];
const PLAYBACK_SPEEDS = [0.75, 1, 1.25, 1.5, 2] as const;

function dataUrlToBlobUrl(dataUrl: string, fallbackMime = 'audio/webm'): { url: string; created: boolean } {
  if (!dataUrl.startsWith('data:')) {
    return { url: dataUrl, created: false };
  }
  const commaIdx = dataUrl.indexOf(',');
  if (commaIdx < 0) return { url: dataUrl, created: false };
  try {
    const header = dataUrl.slice(0, commaIdx);
    const base64 = dataUrl.slice(commaIdx + 1);
    const mimeMatch = /^data:([^;,]+)/i.exec(header);
    const mime = mimeMatch?.[1]?.trim().toLowerCase() || fallbackMime;
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    const blob = new Blob([bytes], { type: mime });
    return { url: URL.createObjectURL(blob), created: true };
  } catch {
    return { url: dataUrl, created: false };
  }
}

function VoiceAttachmentView({
  conversationId,
  attachment,
  isMine,
  isAudioFile,
}: {
  conversationId: string;
  attachment: MessageAttachmentRef;
  isMine: boolean;
  isAudioFile?: boolean;
}) {
  const [src, setSrc] = useState<string | null>(
    isSafeMediaOrDownloadUrl(attachment.downloadUrl) ? attachment.downloadUrl ?? null : null
  );
  const [decodedBars, setDecodedBars] = useState<number[] | null>(null);
  const [playing, setPlaying] = useState(false);
  const [loadingAudio, setLoadingAudio] = useState(false);
  const [currentTimeSec, setCurrentTimeSec] = useState(0);
  const [totalSec, setTotalSec] = useState(Math.max(0, (attachment.durationMs ?? 0) / 1000));
  const [speedIdx, setSpeedIdx] = useState(1); // default 1x
  const [loadError, setLoadError] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const blobUrlRef = useRef<string | null>(null);
  const inflightLoadRef = useRef<Promise<HTMLAudioElement | null> | null>(null);
  const speedIdxRef = useRef(speedIdx);
  const trackRef = useRef<HTMLDivElement | null>(null);
  const playerId = `voice_${conversationId}_${attachment.attachmentId}`;

  useEffect(() => {
    speedIdxRef.current = speedIdx;
  }, [speedIdx]);

  const hasEmbeddedWaveform = Array.isArray(attachment.waveform) && attachment.waveform.length >= 8;
  const bars = hasEmbeddedWaveform
    ? attachment.waveform!
    : decodedBars && decodedBars.length >= 8
      ? decodedBars
      : FALLBACK_WAVEFORM;

  const createAudioElement = (playableUrl: string) => {
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.src = '';
    }
    const audio = new Audio(playableUrl);
    audio.preload = 'metadata';
    audio.playbackRate = PLAYBACK_SPEEDS[speedIdxRef.current];
    audio.onloadedmetadata = () => {
      if (Number.isFinite(audio.duration) && audio.duration > 0) {
        setTotalSec(audio.duration);
      }
    };
    audio.ondurationchange = () => {
      if (Number.isFinite(audio.duration) && audio.duration > 0) {
        setTotalSec(audio.duration);
      }
    };
    audio.ontimeupdate = () => {
      setCurrentTimeSec(audio.currentTime);
    };
    audio.onpause = () => {
      setPlaying(false);
    };
    audio.onplay = () => {
      setPlaying(true);
      setLoadError(null);
    };
    audio.onended = () => {
      setPlaying(false);
      setCurrentTimeSec(0);
      voicePlaybackCoordinator.release(playerId);
    };
    audio.onerror = () => {
      setPlaying(false);
      setLoadError('Unable to decode or play this audio format.');
      voicePlaybackCoordinator.release(playerId);
    };
    audioRef.current = audio;
    return audio;
  };

  const resolvePlayableSource = async (): Promise<string | null> => {
    if (src) return src;
    const loaded = await loadAttachmentSourceUrl(conversationId, attachment);
    if (!isSafeMediaOrDownloadUrl(loaded)) {
      throw new Error('Audio source is unavailable or unsupported.');
    }
    const converted = dataUrlToBlobUrl(loaded, attachment.mimeType || 'audio/webm');
    if (converted.created) {
      if (blobUrlRef.current && blobUrlRef.current !== converted.url) {
        URL.revokeObjectURL(blobUrlRef.current);
      }
      blobUrlRef.current = converted.url;
    }
    setSrc(converted.url);
    return converted.url;
  };

  // Attempt real audio waveform decode if embedded waveform is absent
  useEffect(() => {
    if (hasEmbeddedWaveform || decodedBars || !src) return;
    let cancelled = false;
    void decodeWaveformFromUrl(playerId, src, 28).then((peaks) => {
      if (!cancelled && peaks && peaks.length >= 8) {
        setDecodedBars(peaks);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [hasEmbeddedWaveform, decodedBars, src, playerId]);

  // Reset and clean up when attachment changes or unmounts
  useEffect(() => {
    const initialSafe = isSafeMediaOrDownloadUrl(attachment.downloadUrl)
      ? attachment.downloadUrl ?? null
      : null;
    setSrc(initialSafe);
    setDecodedBars(null);
    setPlaying(false);
    setCurrentTimeSec(0);
    setTotalSec(Math.max(0, (attachment.durationMs ?? 0) / 1000));
    setLoadError(null);
    inflightLoadRef.current = null;
    if (initialSafe) {
      createAudioElement(initialSafe);
    }

    return () => {
      if (audioRef.current) {
        audioRef.current.pause();
        audioRef.current.onended = null;
        audioRef.current.onpause = null;
        audioRef.current.onplay = null;
        audioRef.current.ontimeupdate = null;
        audioRef.current.onloadedmetadata = null;
        audioRef.current.ondurationchange = null;
        audioRef.current.onerror = null;
        audioRef.current.src = '';
        audioRef.current = null;
      }
      if (blobUrlRef.current) {
        URL.revokeObjectURL(blobUrlRef.current);
        blobUrlRef.current = null;
      }
      voicePlaybackCoordinator.release(playerId);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [conversationId, attachment.attachmentId]);

  // Prefetch visible voice notes so mobile/Safari tap-to-play runs synchronously inside the user gesture
  useEffect(() => {
    if (src && audioRef.current) return;
    const node = containerRef.current;
    if (!node || typeof IntersectionObserver === 'undefined') return;
    let active = true;
    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((e) => e.isIntersecting) || !active) return;
        observer.disconnect();
        if (audioRef.current || inflightLoadRef.current) return;
        const promise = (async () => {
          try {
            const url = await resolvePlayableSource();
            if (!active || !url) return null;
            return audioRef.current ?? createAudioElement(url);
          } catch {
            return null;
          } finally {
            inflightLoadRef.current = null;
          }
        })();
        inflightLoadRef.current = promise;
      },
      { rootMargin: '200px' }
    );
    observer.observe(node);
    return () => {
      active = false;
      observer.disconnect();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [conversationId, attachment.attachmentId, src]);

  const cycleSpeed = () => {
    const nextIdx = (speedIdx + 1) % PLAYBACK_SPEEDS.length;
    setSpeedIdx(nextIdx);
    const audio = audioRef.current;
    if (audio) {
      const savedTime = audio.currentTime;
      audio.playbackRate = PLAYBACK_SPEEDS[nextIdx];
      if (Number.isFinite(savedTime) && Math.abs(audio.currentTime - savedTime) > 0.05) {
        audio.currentTime = savedTime;
      }
    }
  };

  const ensureAudioReady = async (): Promise<HTMLAudioElement | null> => {
    if (audioRef.current) return audioRef.current;
    if (inflightLoadRef.current) return inflightLoadRef.current;
    setLoadingAudio(true);
    const promise = (async () => {
      try {
        const audioUrl = await resolvePlayableSource();
        if (!audioUrl) {
          setLoadError('Audio unavailable.');
          return null;
        }
        return audioRef.current ?? createAudioElement(audioUrl);
      } catch (err) {
        setLoadError(err instanceof Error ? err.message : 'Unable to load audio clip.');
        return null;
      } finally {
        setLoadingAudio(false);
        inflightLoadRef.current = null;
      }
    })();
    inflightLoadRef.current = promise;
    return promise;
  };

  const startPlayback = (audio: HTMLAudioElement) => {
    voicePlaybackCoordinator.claim(playerId, () => {
      audioRef.current?.pause();
      setPlaying(false);
    });
    if (audio.ended) {
      audio.currentTime = 0;
    }
    audio.playbackRate = PLAYBACK_SPEEDS[speedIdxRef.current];
    voicePlaybackCoordinator.updateMediaSession({
      title: isAudioFile ? attachment.fileName : 'Voice message',
      onPlay: () => {
        void audio.play().catch(() => undefined);
      },
      onPause: () => {
        audio.pause();
      },
      onSeekTo: (seconds) => {
        const dur = Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : totalSec;
        if (dur > 0) {
          const clamped = Math.max(0, Math.min(dur, seconds));
          audio.currentTime = clamped;
          setCurrentTimeSec(clamped);
        }
      },
    });
    return audio.play();
  };

  const togglePlay = async () => {
    setLoadError(null);
    // Keep play() synchronous whenever audio is already ready (critical for iOS Safari)
    const readyAudio = audioRef.current;
    if (readyAudio) {
      if (playing) {
        readyAudio.pause();
        setPlaying(false);
        voicePlaybackCoordinator.release(playerId);
      } else {
        try {
          await startPlayback(readyAudio);
          setPlaying(true);
        } catch {
          setPlaying(false);
          setLoadError('Unable to play audio clip.');
        }
      }
      return;
    }

    try {
      const audio = await ensureAudioReady();
      if (!audio) return;
      await startPlayback(audio);
      setPlaying(true);
    } catch {
      setPlaying(false);
      setLoadError('Unable to play audio clip.');
    }
  };

  const seekToRatio = async (ratio: number) => {
    const clampedRatio = Math.max(0, Math.min(1, ratio));
    const audio = audioRef.current ?? (await ensureAudioReady());
    if (!audio) return;
    const duration =
      Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : totalSec;
    if (duration <= 0) return;
    const target = duration * clampedRatio;
    try {
      audio.currentTime = target;
    } catch {
      // Ignore if metadata not loaded yet
    }
    setCurrentTimeSec(target);
  };

  const ratioFromClientX = (clientX: number): number => {
    const el = trackRef.current;
    if (!el) return 0;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0) return 0;
    return Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    setDragging(true);
    void seekToRatio(ratioFromClientX(e.clientX));
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragging) return;
    e.stopPropagation();
    void seekToRatio(ratioFromClientX(e.clientX));
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragging) return;
    e.stopPropagation();
    setDragging(false);
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // Ignore
    }
  };

  const handleTrackKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const step = 0.05;
    if (e.key === 'ArrowRight' || e.key === 'ArrowUp') {
      e.preventDefault();
      void seekToRatio(pct + step);
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') {
      e.preventDefault();
      void seekToRatio(pct - step);
    } else if (e.key === 'Home') {
      e.preventDefault();
      void seekToRatio(0);
    } else if (e.key === 'End') {
      e.preventDefault();
      void seekToRatio(1);
    }
  };

  const fmt = (s: number) => {
    const sec = Math.max(0, Math.floor(s));
    return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
  };
  const pct = totalSec > 0 ? Math.min(1, currentTimeSec / totalSec) : 0;

  return (
    <div
      ref={containerRef}
      className={cn(
        'min-w-[236px] max-w-[292px] px-3 py-2 rounded-[var(--riven-radius-md)] flex flex-col gap-1.5 border',
        isMine
          ? 'border-white/25 bg-black/15'
          : 'border-[var(--riven-border)] bg-[var(--riven-bg-subtle)]'
      )}
    >
      <div className="flex items-center gap-2.5">
        <button
          type="button"
          onClick={() => void togglePlay()}
          disabled={loadingAudio}
          aria-label={playing ? 'Pause audio' : 'Play audio'}
          className="size-8 rounded-full bg-[var(--riven-bg-surface)] text-[var(--riven-text-primary)] inline-flex items-center justify-center shrink-0 cursor-pointer shadow-xs disabled:opacity-70"
        >
          {playing ? <Pause className="size-3.5" /> : <Play className="size-3.5 ml-0.5" />}
        </button>

        <div className="flex-1 min-w-0 flex flex-col gap-1">
          <div
            ref={trackRef}
            role="slider"
            tabIndex={0}
            aria-label="Audio waveform seek bar"
            aria-valuenow={Math.round(pct * 100)}
            aria-valuemin={0}
            aria-valuemax={100}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerUp}
            onKeyDown={handleTrackKeyDown}
            className="flex items-center gap-[2px] h-7 cursor-pointer touch-none select-none focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--riven-accent)] rounded-[var(--riven-radius-sm)]"
          >
            {bars.map((level, idx) => {
              const barPct = (idx + 0.5) / Math.max(1, bars.length);
              const active = barPct <= pct;
              return (
                <span
                  key={idx}
                  aria-hidden="true"
                  className={cn(
                    'flex-1 min-w-[2px] rounded-full transition-colors duration-75',
                    active
                      ? isMine
                        ? 'bg-white'
                        : 'bg-[var(--riven-accent)]'
                      : 'bg-current opacity-28'
                  )}
                  style={{ height: `${Math.max(18, Math.round(level * 100))}%` }}
                />
              );
            })}
          </div>
          <div className="flex items-center justify-between gap-2 text-[10px] font-mono tabular-nums opacity-80">
            <span>
              {fmt(currentTimeSec)} / {fmt(totalSec)}
            </span>
            {isAudioFile && <span className="truncate max-w-[100px]">{attachment.fileName}</span>}
          </div>
        </div>

        <button
          type="button"
          onClick={cycleSpeed}
          aria-label={`Playback speed ${PLAYBACK_SPEEDS[speedIdx]}x. Click to change.`}
          className="px-1.5 py-0.5 rounded-[var(--riven-radius-sm)] bg-current/15 text-[10px] font-mono font-semibold cursor-pointer shrink-0 tabular-nums"
        >
          {PLAYBACK_SPEEDS[speedIdx]}x
        </button>
      </div>
      {loadError && <p className="text-[10px] opacity-85">{loadError}</p>}
    </div>
  );
}

export function MessageBubble({
  message,
  conversationType,
  isMine,
  canModerateGroup,
  canPin,
  isBookmarked,
  senderProfile,
  reactions,
  callerUid,
  receiptLabel,
  isHighlighted,
  isPendingLocal,
  localStatus,
  failedError,
  onRetryFailed,
  onDiscardLocal,
  onReply,
  onJumpToMessage,
  onForward,
  onTogglePin,
  onToggleBookmark,
  onRemindMe,
  onEdit,
  onViewEditHistory,
  onTranslate,
  onTranscribe,
  onShare,
  onDeleteForMe,
  onDeleteForEveryone,
  onToggleReaction,
  onSaveToMemory,
  onReportMessage,
  onOpenLightbox,
  atmosphere,
}: {
  message: Message;
  conversationType: ConversationType;
  isMine: boolean;
  canModerateGroup: boolean;
  canPin?: boolean;
  isBookmarked?: boolean;
  senderProfile: PublicUser | null;
  reactions: MessageReaction[];
  callerUid: string;
  receiptLabel?: 'sent' | 'delivered' | 'read' | null;
  isHighlighted?: boolean;
  isPendingLocal?: boolean;
  localStatus?: 'queued' | 'sending' | 'failed';
  failedError?: string;
  onRetryFailed?: () => void;
  onDiscardLocal?: () => void;
  onReply: (message: Message) => void;
  onJumpToMessage?: (messageId: string) => void;
  onForward?: (message: Message) => void;
  onTogglePin?: (message: Message) => void;
  onToggleBookmark?: (message: Message) => void;
  onRemindMe?: (message: Message) => void;
  onEdit: (message: Message) => void;
  onViewEditHistory?: (message: Message) => void;
  onTranslate?: (message: Message, targetLang: string) => Promise<MessageTranslationRecord>;
  onTranscribe?: (message: Message, forceRetry?: boolean) => Promise<void>;
  onShare?: (message: Message) => void;
  onDeleteForMe: (messageId: string) => void;
  onDeleteForEveryone: (messageId: string, attachmentId?: string) => void;
  onToggleReaction: (messageId: string, emoji: string, currentUserEmojis: string[]) => void;
  onSaveToMemory?: (message: Message) => void;
  onReportMessage: (message: Message) => void;
  onOpenLightbox: (src: string, fileName: string) => void;
  atmosphere?: ChatAtmosphereConfig;
}) {
  const { prefs, thresholds, shouldAnimate, haptic } = useGestures();
  const [menuOpen, setMenuOpen] = useState(false);
  const [menuPos, setMenuPos] = useState<{ top: number; left: number } | null>(null);
  const [reactOpen, setReactOpen] = useState(false);
  const [gesturePadOpen, setGesturePadOpen] = useState(false);
  const [reactionBurst, setReactionBurst] = useState<string | null>(null);
  const [dragX, setDragX] = useState(0);
  const [isDragging, setIsDragging] = useState(false);
  const [translationOpen, setTranslationOpen] = useState(false);
  const [targetLang, setTargetLang] = useState('en');
  const [translation, setTranslation] = useState<MessageTranslationRecord | null>(null);
  const [showOriginal, setShowOriginal] = useState(false);
  const [translating, setTranslating] = useState(false);
  const [translationError, setTranslationError] = useState<string | null>(null);
  const [transcribing, setTranscribing] = useState(false);
  const [transcribeError, setTranscribeError] = useState<string | null>(null);
  const [summaryData, setSummaryData] = useState<TranscriptSummaryResult | null>(null);
  const [summarizing, setSummarizing] = useState(false);
  const [summaryError, setSummaryError] = useState<string | null>(null);
  const [copiedNotice, setCopiedNotice] = useState(false);

  const swipeStartRef = useRef<{ x: number; y: number; locked: 'none' | 'x' | 'y' } | null>(null);
  const lastTapAtRef = useRef<number>(0);
  const swipeHapticRef = useRef(false);

  const gesturesInteractive =
    prefs.enabled && !isPendingLocal && !localStatus && !failedError && !message.deleted;

  const openClampedContextMenu = (clientX: number, clientY: number) => {
    const menuWidth = 212;
    const menuHeight = 320;
    const pad = 12;
    const left = Math.max(pad, Math.min(window.innerWidth - menuWidth - pad, clientX - menuWidth / 2));
    const top = Math.max(pad, Math.min(window.innerHeight - menuHeight - pad, clientY - 24));
    setReactOpen(false);
    setGesturePadOpen(false);
    setMenuPos({ top, left });
    setMenuOpen(true);
    haptic('medium');
  };

  const longPress = useLongPress({
    enabled: gesturesInteractive && prefs.longPressMessageEnabled,
    delayMs: thresholds.longPressMs,
    moveSlopPx: thresholds.moveSlopPx,
    onLongPress: ({ clientX, clientY }) => {
      openClampedContextMenu(clientX, clientY);
    },
  });

  useEffect(() => {
    if (!menuOpen && !reactOpen && !gesturePadOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setMenuOpen(false);
        setMenuPos(null);
        setReactOpen(false);
        setGesturePadOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [gesturePadOpen, menuOpen, reactOpen]);

  if (message.type === 'system') {
    return (
      <div className="py-1.5 flex justify-center">
        <span className="px-3 py-1 rounded-full bg-[var(--riven-bg-subtle)] border border-[var(--riven-border)] text-[11px] text-[var(--riven-text-muted)] text-center">
          {message.text}
        </span>
      </div>
    );
  }

  const userReactionDoc = reactions.find((r) => r.userId === callerUid);
  const currentUserEmojis = userReactionDoc?.emojis ?? [];

  const emojiCounts = new Map<string, number>();
  for (const r of reactions) {
    for (const emoji of r.emojis) {
      emojiCounts.set(emoji, (emojiCounts.get(emoji) ?? 0) + 1);
    }
  }

  const isWhisper = Boolean(message.isWhisper);
  const isReveal = !isWhisper && Boolean(message.isReveal);
  const canDeleteForEveryone = !message.deleted && (isMine || canModerateGroup);
  const canEdit =
    !message.deleted &&
    !isWhisper &&
    isMine &&
    (message.type === 'text' || message.type === 'link');
  const isVoiceOrAudio =
    !message.deleted &&
    !isWhisper &&
    (message.attachment?.kind === 'voice' || message.attachment?.kind === 'audio');
  const canTranslate =
    !message.deleted &&
    !isWhisper &&
    !isReveal &&
    Boolean(onTranslate) &&
    Boolean(message.text.trim() || message.transcriptionText?.trim());
  const expiresMs = message.expiresAt ? timestampToMillis(message.expiresAt) : 0;
  const remainingLabel = expiresMs > 0 && !message.deleted ? formatRemainingDuration(expiresMs - Date.now()) : '';

  const runTranslate = async (lang: string) => {
    if (!onTranslate) return;
    setTranslationOpen(true);
    setTargetLang(lang);
    setTranslating(true);
    setTranslationError(null);
    try {
      const res = await onTranslate(message, lang);
      setTranslation(res);
      setShowOriginal(false);
    } catch (err) {
      setTranslationError(err instanceof Error ? err.message : 'Translation failed.');
    } finally {
      setTranslating(false);
    }
  };

  const runTranscribe = async (forceRetry = false) => {
    if (!onTranscribe) return;
    setTranscribing(true);
    setTranscribeError(null);
    try {
      await onTranscribe(message, forceRetry);
    } catch (err) {
      setTranscribeError(err instanceof Error ? err.message : 'Transcription failed.');
    } finally {
      setTranscribing(false);
    }
  };

  const runSummarizeTranscript = async () => {
    const text = message.transcriptionText?.trim();
    if (!text || summarizing) return;
    setSummarizing(true);
    setSummaryError(null);
    try {
      const result = await summarizeVoiceTranscript(text);
      setSummaryData(result);
    } catch (err) {
      setSummaryError(err instanceof Error ? err.message : 'Summary failed.');
    } finally {
      setSummarizing(false);
    }
  };

  const displayedText =
    translation && !showOriginal && !translation.alreadyInTarget
      ? translation.translatedText
      : message.text;

  const triggerReactionBurst = (emoji: string) => {
    setReactionBurst(emoji);
    haptic('success');
    window.setTimeout(() => setReactionBurst(null), 550);
  };

  const canSaveToMemory =
    !message.deleted &&
    !isWhisper &&
    !isReveal &&
    prefs.memoryGestureEnabled &&
    Boolean(onSaveToMemory) &&
    Boolean(message.text.trim());

  const swipeLeftAction = prefs.swipeLeftMessageAction;
  const swipeLeftAvailable =
    swipeLeftAction === 'react' ||
    swipeLeftAction === 'reply' ||
    (swipeLeftAction === 'save' && Boolean(onToggleBookmark)) ||
    (swipeLeftAction === 'memory' && canSaveToMemory);

  const isInteractiveTarget = (target: EventTarget | null): boolean => {
    if (!(target instanceof Element)) return false;
    return Boolean(target.closest('a, button, input, textarea, select, video, audio, img, [role="slider"]'));
  };

  const handleTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    if (!gesturesInteractive || e.touches.length !== 1) return;
    if (isInteractiveTarget(e.target)) return;
    const t = e.touches[0];
    // Respect native OS back-swipe edge guard
    if (t.clientX < thresholds.edgeGuardPx) return;
    swipeStartRef.current = { x: t.clientX, y: t.clientY, locked: 'none' };
    swipeHapticRef.current = false;
  };

  const handleTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    const state = swipeStartRef.current;
    if (!state || e.touches.length !== 1) return;
    const t = e.touches[0];
    const dx = t.clientX - state.x;
    const dy = t.clientY - state.y;

    if (state.locked === 'none') {
      if (Math.abs(dx) < thresholds.moveSlopPx && Math.abs(dy) < thresholds.moveSlopPx) return;
      if (Math.abs(dy) > Math.abs(dx) * 1.1) {
        state.locked = 'y';
        return;
      }
      state.locked = 'x';
      longPress.cancel();
    }
    if (state.locked !== 'x') return;

    let clamped = 0;
    if (dx > 0 && prefs.swipeReplyEnabled) {
      clamped = Math.min(84, dx * 0.85);
    } else if (dx < 0 && swipeLeftAvailable) {
      clamped = Math.max(-84, dx * 0.85);
    }
    if (clamped !== 0) {
      setIsDragging(true);
      setDragX(clamped);
      if (Math.abs(clamped) >= thresholds.swipeTriggerPx && !swipeHapticRef.current) {
        swipeHapticRef.current = true;
        haptic('light');
      } else if (Math.abs(clamped) < thresholds.swipeTriggerPx) {
        swipeHapticRef.current = false;
      }
    }
  };

  const handleTouchEnd = () => {
    const finalX = dragX;
    swipeStartRef.current = null;
    setIsDragging(false);
    setDragX(0);

    if (finalX >= thresholds.swipeTriggerPx && prefs.swipeReplyEnabled) {
      onReply(message);
    } else if (finalX <= -thresholds.swipeTriggerPx && swipeLeftAvailable) {
      if (swipeLeftAction === 'react') {
        setMenuOpen(false);
        setReactOpen(true);
      } else if (swipeLeftAction === 'reply') {
        onReply(message);
      } else if (swipeLeftAction === 'save') {
        onToggleBookmark?.(message);
      } else if (swipeLeftAction === 'memory') {
        onSaveToMemory?.(message);
      }
    }
  };

  const handleBubbleTap = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!gesturesInteractive || !prefs.doubleTapMessageEnabled) return;
    if (longPress.consumeFired()) return;
    if (isInteractiveTarget(e.target)) return;
    const selection = typeof window !== 'undefined' ? window.getSelection()?.toString() : '';
    if (selection && selection.trim().length > 0) return;

    const now = Date.now();
    if (now - lastTapAtRef.current <= thresholds.doubleTapMs) {
      lastTapAtRef.current = 0;
      const emoji = prefs.quickReactionEmoji || '❤️';
      const alreadyMine = currentUserEmojis.includes(emoji);
      onToggleReaction(message.id, emoji, currentUserEmojis);
      if (!alreadyMine) {
        triggerReactionBurst(emoji);
      } else {
        haptic('light');
      }
    } else {
      lastTapAtRef.current = now;
    }
  };

  const swipeLeftIcon =
    swipeLeftAction === 'reply' ? (
      <Reply className="size-4" />
    ) : swipeLeftAction === 'save' ? (
      <Bookmark className="size-4" />
    ) : swipeLeftAction === 'memory' ? (
      <Brain className="size-4" />
    ) : (
      <SmilePlus className="size-4" />
    );

  return (
    <div
      id={`msg-${message.id}`}
      className={cn(
        'group relative flex items-end gap-2 rounded-xl transition-all duration-300',
        isMine ? 'justify-end' : 'justify-start',
        isHighlighted && 'ring-2 ring-[var(--riven-accent)]/60 bg-[var(--riven-accent-soft)]/50 p-1.5 -m-1.5'
      )}
    >
      {/* Directional Swipe Feedback Badges */}
      {dragX > 10 && (
        <div
          className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 flex size-8 items-center justify-center rounded-full border border-[var(--riven-border)] bg-[var(--riven-bg-surface)] text-[var(--riven-accent)] shadow-sm"
          style={{
            opacity: Math.min(1, dragX / thresholds.swipeTriggerPx),
            transform: `translateY(-50%) scale(${0.8 + Math.min(0.28, (dragX / thresholds.swipeTriggerPx) * 0.25)})`,
          }}
          aria-hidden="true"
        >
          <Reply className="size-4" />
        </div>
      )}
      {dragX < -10 && (
        <div
          className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 flex size-8 items-center justify-center rounded-full border border-[var(--riven-border)] bg-[var(--riven-bg-surface)] text-[var(--riven-accent)] shadow-sm"
          style={{
            opacity: Math.min(1, Math.abs(dragX) / thresholds.swipeTriggerPx),
            transform: `translateY(-50%) scale(${0.8 + Math.min(0.28, (Math.abs(dragX) / thresholds.swipeTriggerPx) * 0.25)})`,
          }}
          aria-hidden="true"
        >
          {swipeLeftIcon}
        </div>
      )}

      {!isMine && conversationType === 'group' && (
        <Avatar
          name={senderProfile?.displayName || 'Member'}
          src={senderProfile?.avatarUrl || undefined}
          size="sm"
          className="mb-1 shrink-0"
        />
      )}

      <div
        className={cn('flex flex-col max-w-[84%] sm:max-w-[72%]', isMine ? 'items-end' : 'items-start')}
        style={{
          transform: dragX !== 0 ? `translateX(${dragX}px)` : undefined,
          transition: isDragging || !shouldAnimate ? 'none' : 'transform 180ms cubic-bezier(0.22, 1, 0.36, 1)',
        }}
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        onTouchCancel={handleTouchEnd}
      >
        {!isMine && conversationType === 'group' && (
          <span className="text-[11px] font-medium text-[var(--riven-text-muted)] px-1 mb-0.5">
            {senderProfile?.displayName || 'Group member'}
          </span>
        )}

        <div className={cn('relative flex items-center gap-1', isMine ? 'flex-row-reverse' : 'flex-row')}>
          {reactionBurst && (
            <span
              className={cn(
                'pointer-events-none absolute -top-5 left-1/2 -translate-x-1/2 z-20 text-xl select-none',
                shouldAnimate && 'animate-bounce'
              )}
              aria-hidden="true"
            >
              {reactionBurst}
            </span>
          )}
          <div
            onClick={handleBubbleTap}
            onPointerDown={longPress.handlers.onPointerDown}
            onPointerMove={longPress.handlers.onPointerMove}
            onPointerUp={longPress.handlers.onPointerUp}
            onPointerCancel={longPress.handlers.onPointerCancel}
            onPointerLeave={longPress.handlers.onPointerLeave}
            onContextMenu={(e) => {
              if (!gesturesInteractive) return;
              if (isInteractiveTarget(e.target)) return;
              e.preventDefault();
              openClampedContextMenu(e.clientX, e.clientY);
            }}
            className={cn(
              'px-3.5 py-2.5 text-sm break-words select-text',
              atmosphere?.bubbleShape === 'sharp'
                ? isMine
                  ? 'rounded-lg rounded-br-none'
                  : 'rounded-lg rounded-bl-none'
                : atmosphere?.bubbleShape === 'soft'
                  ? isMine
                    ? 'rounded-3xl rounded-br-md'
                    : 'rounded-3xl rounded-bl-md'
                  : atmosphere?.bubbleShape === 'pill'
                    ? 'rounded-[26px]'
                    : isMine
                      ? 'rounded-2xl rounded-br-sm'
                      : 'rounded-2xl rounded-bl-sm',
              atmosphere?.bubbleBorder === 'none'
                ? 'border-0'
                : atmosphere?.bubbleBorder === 'solid'
                  ? 'border-2'
                  : 'border',
              isMine
                ? 'bg-[var(--riven-accent)] text-[var(--riven-accent-ink)] border-[var(--riven-accent)]'
                : 'bg-[var(--riven-bg-surface)] text-[var(--riven-text-primary)] border-[var(--riven-border)]',
              atmosphere && atmosphere.bubbleOpacity < 1 && 'backdrop-blur-xs',
              message.deleted && 'opacity-70 italic'
            )}
            style={(() => {
              if (!atmosphere) return undefined;
              const opacity = Math.min(1, Math.max(0.72, atmosphere.bubbleOpacity ?? 1));
              const customHex = isMine
                ? atmosphere.sentBubbleColor || atmosphere.accentColor
                : atmosphere.receivedBubbleColor;
              const style: CSSProperties = {};
              if (customHex) {
                style.backgroundColor = hexToRgba(customHex, opacity);
                style.color = getAccessibleInkColor(
                  customHex,
                  isMine ? 'var(--riven-accent-ink)' : 'var(--riven-text-primary)'
                );
                if (atmosphere.bubbleBorder !== 'none') {
                  style.borderColor =
                    atmosphere.bubbleBorder === 'solid'
                      ? customHex
                      : hexToRgba(customHex, Math.min(0.65, opacity));
                }
              } else if (opacity < 1) {
                const pct = Math.round(opacity * 100);
                style.backgroundColor = isMine
                  ? `color-mix(in srgb, var(--riven-accent) ${pct}%, transparent)`
                  : `color-mix(in srgb, var(--riven-bg-surface) ${pct}%, transparent)`;
              }
              return Object.keys(style).length > 0 ? style : undefined;
            })()}
          >
            {message.deleted ? (
              <p className="text-xs">
                {message.deletionType === 'expired'
                  ? message.isWhisper
                    ? 'This Whisper message has expired.'
                    : 'This disappearing message has expired.'
                  : 'This message was deleted.'}
              </p>
            ) : isWhisper ? (
              <WhisperMessageCard message={message} isMine={isMine} callerUid={callerUid} />
            ) : isReveal ? (
              <RevealMessageCard message={message} isMine={isMine} callerUid={callerUid} />
            ) : (
              <div className="flex flex-col gap-2">
                {(message.forwardedFrom || message.pinned) && (
                  <div className="flex flex-wrap items-center gap-2 text-[10px] opacity-80">
                    {message.forwardedFrom && (
                      <span className="inline-flex items-center gap-1 italic">
                        <Forward className="size-3" />
                        Forwarded from {message.forwardedFrom.senderName}
                      </span>
                    )}
                    {message.pinned && (
                      <span className="inline-flex items-center gap-0.5 font-medium">
                        <Pin className="size-3" />
                        Pinned
                      </span>
                    )}
                  </div>
                )}

                {message.replyPreview && (
                  <button
                    type="button"
                    onClick={() => onJumpToMessage?.(message.replyPreview!.messageId)}
                    className={cn(
                      'w-full text-left px-2.5 py-1.5 rounded-[var(--riven-radius-sm)] border-l-2 text-xs cursor-pointer hover:opacity-90 transition-opacity',
                      isMine
                        ? 'bg-black/15 border-white/60'
                        : 'bg-[var(--riven-bg-subtle)] border-[var(--riven-accent)]'
                    )}
                  >
                    <p className="font-semibold text-[11px]">{message.replyPreview.senderName}</p>
                    <p className="opacity-85 truncate">{message.replyPreview.textSnippet}</p>
                  </button>
                )}

                {message.attachment?.kind === 'image' && (
                  <ImageAttachmentView
                    conversationId={message.conversationId}
                    attachment={message.attachment}
                    onOpenLightbox={onOpenLightbox}
                  />
                )}

                {message.attachment?.kind === 'video' && (
                  <VideoAttachmentView
                    conversationId={message.conversationId}
                    attachment={message.attachment}
                    isMine={isMine}
                  />
                )}

                {message.attachment?.kind === 'document' && (
                  <DocumentAttachmentView
                    conversationId={message.conversationId}
                    attachment={message.attachment}
                    isMine={isMine}
                  />
                )}

                {(message.attachment?.kind === 'voice' || message.attachment?.kind === 'audio') && (
                  <div className="flex flex-col gap-1.5">
                    <VoiceAttachmentView
                      conversationId={message.conversationId}
                      attachment={message.attachment}
                      isMine={isMine}
                      isAudioFile={message.attachment.kind === 'audio'}
                    />

                    {/* Transcription Controls & Result */}
                    {(message.transcriptionText || message.transcriptionStatus === 'failed' || onTranscribe) && (
                      <div
                        className={cn(
                          'px-2.5 py-1.5 rounded-[var(--riven-radius-sm)] border text-[11px] max-w-[280px]',
                          isMine
                            ? 'border-white/20 bg-black/15'
                            : 'border-[var(--riven-border)] bg-[var(--riven-bg-subtle)]'
                        )}
                      >
                        {message.transcriptionText ? (
                          <div className="flex flex-col gap-1">
                            <div className="flex items-center justify-between gap-2 opacity-80">
                              <span className="font-medium inline-flex items-center gap-1">
                                <Subtitles className="size-3" />
                                Transcript{message.transcriptionLanguage ? ` (${message.transcriptionLanguage})` : ''}
                              </span>
                              <button
                                type="button"
                                onClick={() => {
                                  void navigator.clipboard?.writeText(message.transcriptionText || '');
                                  setCopiedNotice(true);
                                  window.setTimeout(() => setCopiedNotice(false), 1500);
                                }}
                                className="hover:underline cursor-pointer"
                              >
                                {copiedNotice ? 'Copied' : 'Copy'}
                              </button>
                            </div>
                            <p className="leading-snug whitespace-pre-wrap">{message.transcriptionText}</p>
                            {summaryData ? (
                              <div className="mt-1 pt-1.5 border-t border-current/15 flex flex-col gap-1">
                                <span className="font-semibold inline-flex items-center gap-1 opacity-90">
                                  <Sparkles className="size-3" />
                                  Quick summary
                                </span>
                                <p className="leading-snug opacity-95">{summaryData.summary}</p>
                                {summaryData.keyPoints.length > 0 && (
                                  <ul className="list-disc pl-4 space-y-0.5 opacity-90">
                                    {summaryData.keyPoints.map((pt, i) => (
                                      <li key={i}>{pt}</li>
                                    ))}
                                  </ul>
                                )}
                              </div>
                            ) : (
                              <div className="mt-1 flex items-center gap-2 flex-wrap">
                                {message.transcriptionText.length >= 60 && (
                                  <button
                                    type="button"
                                    disabled={summarizing}
                                    onClick={() => void runSummarizeTranscript()}
                                    className="inline-flex items-center gap-1 font-medium hover:underline cursor-pointer opacity-85 disabled:opacity-50"
                                  >
                                    <Sparkles className="size-3" />
                                    <span>{summarizing ? 'Summarizing...' : 'Quick summary'}</span>
                                  </button>
                                )}
                                {summaryError && (
                                  <span className="opacity-80 text-[10px]">{summaryError}</span>
                                )}
                              </div>
                            )}
                          </div>
                        ) : transcribing || message.transcriptionStatus === 'processing' ? (
                          <span className="opacity-80">Transcribing audio...</span>
                        ) : transcribeError || message.transcriptionStatus === 'failed' ? (
                          <div className="flex items-center justify-between gap-2">
                            <span className="truncate opacity-85">
                              {transcribeError || message.transcriptionError || 'Transcription failed.'}
                            </span>
                            {onTranscribe && (
                              <button
                                type="button"
                                onClick={() => void runTranscribe(true)}
                                className="underline font-medium shrink-0 cursor-pointer"
                              >
                                Retry
                              </button>
                            )}
                          </div>
                        ) : (
                          onTranscribe && (
                            <button
                              type="button"
                              onClick={() => void runTranscribe(false)}
                              className="inline-flex items-center gap-1 font-medium hover:underline cursor-pointer opacity-85"
                            >
                              <Subtitles className="size-3" />
                              <span>Transcribe audio</span>
                            </button>
                          )
                        )}
                      </div>
                    )}
                  </div>
                )}

                {displayedText && <p className="whitespace-pre-wrap leading-relaxed">{displayedText}</p>}

                {/* Inline Translation Controls */}
                {translationOpen && (
                  <div
                    className={cn(
                      'px-2.5 py-2 rounded-[var(--riven-radius-sm)] border text-[11px] flex flex-col gap-1.5',
                      isMine
                        ? 'border-white/25 bg-black/15'
                        : 'border-[var(--riven-border)] bg-[var(--riven-bg-subtle)]'
                    )}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1 font-medium opacity-85">
                        <Languages className="size-3" />
                        {translating
                          ? 'Translating...'
                          : translation
                            ? translation.alreadyInTarget
                              ? `Already in ${translation.sourceLanguage}`
                              : `Translated from ${translation.sourceLanguage}`
                            : 'Translate message'}
                      </span>
                      <select
                        value={targetLang}
                        disabled={translating}
                        onChange={(e) => void runTranslate(e.target.value)}
                        aria-label="Target language"
                        className="px-1.5 py-0.5 rounded-[var(--riven-radius-sm)] border border-current/25 bg-transparent text-[11px]"
                      >
                        {TRANSLATION_LANGUAGES.map((l) => (
                          <option key={l.code} value={l.code} className="text-black">
                            {l.label}
                          </option>
                        ))}
                      </select>
                    </div>
                    {translationError && <p className="opacity-90">{translationError}</p>}
                    {translation && !translation.alreadyInTarget && (
                      <button
                        type="button"
                        onClick={() => setShowOriginal((p) => !p)}
                        className="self-start underline font-medium cursor-pointer opacity-90"
                      >
                        {showOriginal ? 'Show translation' : 'Show original'}
                      </button>
                    )}
                  </div>
                )}

                {message.linkPreview && isSafeHttpUrl(message.linkPreview.url) && (
                  <a
                    href={message.linkPreview.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className={cn(
                      'block rounded-[var(--riven-radius-md)] border text-left overflow-hidden transition-opacity hover:opacity-90',
                      isMine
                        ? 'border-white/25 bg-black/15 text-current'
                        : 'border-[var(--riven-border)] bg-[var(--riven-bg-subtle)] text-[var(--riven-text-primary)]'
                    )}
                  >
                    {message.linkPreview.thumbnailUrl &&
                      isSafeHttpUrl(message.linkPreview.thumbnailUrl) &&
                      message.linkPreview.thumbnailUrl.startsWith('https://') && (
                        <img
                          src={message.linkPreview.thumbnailUrl}
                          alt={message.linkPreview.title}
                          loading="lazy"
                          className="w-full max-h-36 object-cover block border-b border-current/10"
                        />
                      )}
                    <div className="p-2.5">
                      <div className="flex items-center justify-between gap-2 text-[10px] font-mono opacity-75">
                        <span className="truncate">{message.linkPreview.siteName || message.linkPreview.hostname}</span>
                        <ExternalLink className="size-3 shrink-0" />
                      </div>
                      <p className="mt-0.5 text-xs font-semibold line-clamp-1">
                        {message.linkPreview.title}
                      </p>
                      {message.linkPreview.description && (
                        <p className="mt-0.5 text-[11px] opacity-80 line-clamp-2">
                          {message.linkPreview.description}
                        </p>
                      )}
                    </div>
                  </a>
                )}
              </div>
            )}

            <div className="mt-1 flex items-center justify-end gap-1.5 text-[10px] opacity-75 font-mono tabular-nums">
              {remainingLabel && (
                <span className="inline-flex items-center gap-0.5" title="Disappearing message">
                  <Timer className="size-2.5" />
                  {remainingLabel}
                </span>
              )}
              {message.edited && !message.deleted && (
                <button
                  type="button"
                  onClick={() => onViewEditHistory?.(message)}
                  className="underline decoration-dotted hover:opacity-100 cursor-pointer"
                  title="View edit history"
                >
                  edited
                </button>
              )}
              <span>
                {localStatus === 'queued'
                  ? 'Queued (offline)'
                  : localStatus === 'sending' || isPendingLocal
                    ? 'Sending...'
                    : formatMessageTime(message.createdAt)}
              </span>
              {isMine && !isPendingLocal && !localStatus && !failedError && receiptLabel && (
                <span aria-label={`Status: ${receiptLabel}`} className="inline-flex items-center">
                  {receiptLabel === 'read' ? (
                    <CheckCheck className="size-3.5 text-emerald-200 dark:text-emerald-300" />
                  ) : receiptLabel === 'delivered' ? (
                    <CheckCheck className="size-3.5 opacity-75" />
                  ) : (
                    <Check className="size-3 opacity-75" />
                  )}
                </span>
              )}
            </div>
          </div>

          {/* Hover / Tap Action Trigger */}
          {!isPendingLocal && !localStatus && !failedError && (
            <div className="relative flex items-center gap-0.5 opacity-100 lg:opacity-0 lg:group-hover:opacity-100 transition-opacity">
              {!message.deleted && (
                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    setReactOpen((p) => !p);
                  }}
                  aria-label="React to message"
                  className="p-1.5 rounded-full text-[var(--riven-text-muted)] hover:bg-[var(--riven-bg-subtle)] hover:text-[var(--riven-text-primary)] cursor-pointer"
                >
                  <SmilePlus className="size-3.5" />
                </button>
              )}
              <button
                type="button"
                onClick={(e) => {
                  setReactOpen(false);
                  setGesturePadOpen(false);
                  setMenuPos(null);
                  setMenuOpen((p) => {
                    if (p) return false;
                    const rect = e.currentTarget.getBoundingClientRect();
                    openClampedContextMenu(rect.left + rect.width / 2, rect.top);
                    return true;
                  });
                }}
                aria-label="Message actions"
                className="p-1.5 rounded-full text-[var(--riven-text-muted)] hover:bg-[var(--riven-bg-subtle)] hover:text-[var(--riven-text-primary)] cursor-pointer"
              >
                <MoreHorizontal className="size-3.5" />
              </button>

              {reactOpen && (
                <div
                  className={cn(
                    'absolute bottom-8 z-30 p-1 rounded-full border border-[var(--riven-border)] bg-[var(--riven-bg-surface)] shadow-[var(--riven-shadow-md)] flex items-center gap-0.5',
                    isMine ? 'right-0' : 'left-0'
                  )}
                >
                  {ALLOWED_REACTION_EMOJIS.map((emoji) => (
                    <button
                      key={emoji}
                      type="button"
                      onClick={() => {
                        setReactOpen(false);
                        onToggleReaction(message.id, emoji, currentUserEmojis);
                        haptic('light');
                      }}
                      className={cn(
                        'size-7 rounded-full text-sm hover:bg-[var(--riven-bg-subtle)] cursor-pointer',
                        currentUserEmojis.includes(emoji) && 'bg-[var(--riven-accent-soft)]'
                      )}
                    >
                      {emoji}
                    </button>
                  ))}
                  {prefs.gestureReactionsEnabled && (
                    <button
                      type="button"
                      onClick={() => {
                        setReactOpen(false);
                        setGesturePadOpen(true);
                      }}
                      title="Draw reaction"
                      aria-label="Draw a reaction"
                      className="size-7 rounded-full inline-flex items-center justify-center text-[var(--riven-accent)] hover:bg-[var(--riven-bg-subtle)] cursor-pointer"
                    >
                      <Sparkles className="size-3.5" />
                    </button>
                  )}
                </div>
              )}

              {gesturePadOpen && (
                <div
                  className={cn(
                    'fixed bottom-20 left-1/2 -translate-x-1/2 z-50 w-[min(92vw,320px)]'
                  )}
                  role="dialog"
                  aria-label="Draw a reaction"
                >
                  <GestureReactionPad
                    compact
                    onSelectEmoji={(emoji) => {
                      setGesturePadOpen(false);
                      onToggleReaction(message.id, emoji, currentUserEmojis);
                      triggerReactionBurst(emoji);
                    }}
                    onRequestPicker={() => {
                      setGesturePadOpen(false);
                      setReactOpen(true);
                    }}
                    onClose={() => setGesturePadOpen(false)}
                  />
                </div>
              )}

              {menuOpen && (
                <>
                  <div
                    className="fixed inset-0 z-40"
                    onClick={() => {
                      setMenuOpen(false);
                      setMenuPos(null);
                    }}
                    aria-hidden="true"
                  />
                  <div
                    role="menu"
                    style={
                      menuPos
                        ? { position: 'fixed', top: menuPos.top, left: menuPos.left }
                        : undefined
                    }
                    className={cn(
                      'z-50 w-52 max-h-80 overflow-y-auto p-1.5 rounded-[var(--riven-radius-md)] border border-[var(--riven-border)] bg-[var(--riven-bg-surface)] shadow-xl flex flex-col gap-0.5',
                      !menuPos && (isMine ? 'absolute bottom-8 right-0' : 'absolute bottom-8 left-0')
                    )}
                  >
                  {!message.deleted && (
                    <button
                      type="button"
                      onClick={() => {
                        setMenuOpen(false);
                        onReply(message);
                      }}
                      className="w-full min-h-[34px] px-2.5 rounded-[var(--riven-radius-sm)] flex items-center gap-2 text-xs text-[var(--riven-text-primary)] hover:bg-[var(--riven-bg-subtle)] cursor-pointer text-left"
                    >
                      <Reply className="size-3.5" />
                      <span>Reply</span>
                    </button>
                  )}
                  {!message.deleted && prefs.gestureReactionsEnabled && (
                    <button
                      type="button"
                      onClick={() => {
                        setMenuOpen(false);
                        setMenuPos(null);
                        setGesturePadOpen(true);
                      }}
                      className="w-full min-h-[34px] px-2.5 rounded-[var(--riven-radius-sm)] flex items-center gap-2 text-xs text-[var(--riven-text-primary)] hover:bg-[var(--riven-bg-subtle)] cursor-pointer text-left"
                    >
                      <Sparkles className="size-3.5 text-[var(--riven-accent)]" />
                      <span>Draw reaction</span>
                    </button>
                  )}
                  {!message.deleted && onForward && (
                    <button
                      type="button"
                      onClick={() => {
                        setMenuOpen(false);
                        onForward(message);
                      }}
                      className="w-full min-h-[34px] px-2.5 rounded-[var(--riven-radius-sm)] flex items-center gap-2 text-xs text-[var(--riven-text-primary)] hover:bg-[var(--riven-bg-subtle)] cursor-pointer text-left"
                    >
                      <Forward className="size-3.5" />
                      <span>Forward</span>
                    </button>
                  )}
                  {!message.deleted && canPin && onTogglePin && (
                    <button
                      type="button"
                      onClick={() => {
                        setMenuOpen(false);
                        onTogglePin(message);
                      }}
                      className="w-full min-h-[34px] px-2.5 rounded-[var(--riven-radius-sm)] flex items-center gap-2 text-xs text-[var(--riven-text-primary)] hover:bg-[var(--riven-bg-subtle)] cursor-pointer text-left"
                    >
                      <Pin className="size-3.5" />
                      <span>{message.pinned ? 'Unpin message' : 'Pin message'}</span>
                    </button>
                  )}
                  {!message.deleted && onToggleBookmark && (
                    <button
                      type="button"
                      onClick={() => {
                        setMenuOpen(false);
                        onToggleBookmark(message);
                      }}
                      className="w-full min-h-[34px] px-2.5 rounded-[var(--riven-radius-sm)] flex items-center gap-2 text-xs text-[var(--riven-text-primary)] hover:bg-[var(--riven-bg-subtle)] cursor-pointer text-left"
                    >
                      <Bookmark className="size-3.5" />
                      <span>{isBookmarked ? 'Remove bookmark' : 'Bookmark'}</span>
                    </button>
                  )}
                  {!message.deleted && !isWhisper && onRemindMe && (
                    <button
                      type="button"
                      onClick={() => {
                        setMenuOpen(false);
                        setMenuPos(null);
                        onRemindMe(message);
                      }}
                      className="w-full min-h-[34px] px-2.5 rounded-[var(--riven-radius-sm)] flex items-center gap-2 text-xs text-[var(--riven-text-primary)] hover:bg-[var(--riven-bg-subtle)] cursor-pointer text-left"
                    >
                      <Bell className="size-3.5 text-[var(--riven-accent)]" />
                      <span>Remind me</span>
                    </button>
                  )}
                  {canSaveToMemory && (
                    <button
                      type="button"
                      onClick={() => {
                        setMenuOpen(false);
                        setMenuPos(null);
                        onSaveToMemory?.(message);
                      }}
                      className="w-full min-h-[34px] px-2.5 rounded-[var(--riven-radius-sm)] flex items-center gap-2 text-xs text-[var(--riven-text-primary)] hover:bg-[var(--riven-bg-subtle)] cursor-pointer text-left"
                    >
                      <Brain className="size-3.5 text-[var(--riven-accent)]" />
                      <span>Save to Memory</span>
                    </button>
                  )}
                  {canTranslate && (
                    <button
                      type="button"
                      onClick={() => {
                        setMenuOpen(false);
                        if (translation) {
                          setTranslationOpen(true);
                          setShowOriginal(false);
                        } else {
                          void runTranslate(targetLang);
                        }
                      }}
                      className="w-full min-h-[34px] px-2.5 rounded-[var(--riven-radius-sm)] flex items-center gap-2 text-xs text-[var(--riven-text-primary)] hover:bg-[var(--riven-bg-subtle)] cursor-pointer text-left"
                    >
                      <Languages className="size-3.5" />
                      <span>Translate</span>
                    </button>
                  )}
                  {isVoiceOrAudio && onTranscribe && (
                    <button
                      type="button"
                      onClick={() => {
                        setMenuOpen(false);
                        void runTranscribe(message.transcriptionStatus === 'failed');
                      }}
                      className="w-full min-h-[34px] px-2.5 rounded-[var(--riven-radius-sm)] flex items-center gap-2 text-xs text-[var(--riven-text-primary)] hover:bg-[var(--riven-bg-subtle)] cursor-pointer text-left"
                    >
                      <Subtitles className="size-3.5" />
                      <span>{message.transcriptionStatus === 'failed' ? 'Retry transcribe' : 'Transcribe'}</span>
                    </button>
                  )}
                  {canEdit && (
                    <button
                      type="button"
                      onClick={() => {
                        setMenuOpen(false);
                        onEdit(message);
                      }}
                      className="w-full min-h-[34px] px-2.5 rounded-[var(--riven-radius-sm)] flex items-center gap-2 text-xs text-[var(--riven-text-primary)] hover:bg-[var(--riven-bg-subtle)] cursor-pointer text-left"
                    >
                      <Pencil className="size-3.5" />
                      <span>Edit</span>
                    </button>
                  )}
                  {message.edited && !message.deleted && onViewEditHistory && (
                    <button
                      type="button"
                      onClick={() => {
                        setMenuOpen(false);
                        onViewEditHistory(message);
                      }}
                      className="w-full min-h-[34px] px-2.5 rounded-[var(--riven-radius-sm)] flex items-center gap-2 text-xs text-[var(--riven-text-primary)] hover:bg-[var(--riven-bg-subtle)] cursor-pointer text-left"
                    >
                      <History className="size-3.5" />
                      <span>Edit history</span>
                    </button>
                  )}
                  {message.text && !message.deleted && (
                    <button
                      type="button"
                      onClick={() => {
                        setMenuOpen(false);
                        void navigator.clipboard?.writeText(message.text);
                      }}
                      className="w-full min-h-[34px] px-2.5 rounded-[var(--riven-radius-sm)] flex items-center gap-2 text-xs text-[var(--riven-text-primary)] hover:bg-[var(--riven-bg-subtle)] cursor-pointer text-left"
                    >
                      <Copy className="size-3.5" />
                      <span>Copy text</span>
                    </button>
                  )}
                  {!message.deleted && onShare && (message.text || message.linkPreview?.url) && (
                    <button
                      type="button"
                      onClick={() => {
                        setMenuOpen(false);
                        onShare(message);
                      }}
                      className="w-full min-h-[34px] px-2.5 rounded-[var(--riven-radius-sm)] flex items-center gap-2 text-xs text-[var(--riven-text-primary)] hover:bg-[var(--riven-bg-subtle)] cursor-pointer text-left"
                    >
                      <Share2 className="size-3.5" />
                      <span>Share</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      onDeleteForMe(message.id);
                    }}
                    className="w-full min-h-[34px] px-2.5 rounded-[var(--riven-radius-sm)] flex items-center gap-2 text-xs text-[var(--riven-text-primary)] hover:bg-[var(--riven-bg-subtle)] cursor-pointer text-left"
                  >
                    <Trash2 className="size-3.5" />
                    <span>Delete for me</span>
                  </button>
                  {canDeleteForEveryone && (
                    <button
                      type="button"
                      onClick={() => {
                        setMenuOpen(false);
                        onDeleteForEveryone(message.id, message.attachment?.attachmentId);
                      }}
                      className="w-full min-h-[34px] px-2.5 rounded-[var(--riven-radius-sm)] flex items-center gap-2 text-xs text-[var(--riven-danger)] hover:bg-[var(--riven-danger-soft)] cursor-pointer text-left"
                    >
                      <Trash2 className="size-3.5" />
                      <span>Delete for everyone</span>
                    </button>
                  )}
                  {!isMine && !message.deleted && (
                    <button
                      type="button"
                      onClick={() => {
                        setMenuOpen(false);
                        onReportMessage(message);
                      }}
                      className="w-full min-h-[34px] px-2.5 rounded-[var(--riven-radius-sm)] flex items-center gap-2 text-xs text-[var(--riven-danger)] hover:bg-[var(--riven-danger-soft)] cursor-pointer text-left"
                    >
                      <Flag className="size-3.5" />
                      <span>Report</span>
                    </button>
                  )}
                  </div>
                </>
              )}
            </div>
          )}
        </div>

        {/* Queued Offline / Failed Retry Controls */}
        {(localStatus === 'queued' || failedError) && (
          <div className="mt-1 flex flex-wrap items-center gap-3">
            {localStatus === 'queued' && !failedError && (
              <span className="text-[11px] font-medium text-[var(--riven-warning)]">
                Saved offline · Will send when reconnected
              </span>
            )}
            {failedError && onRetryFailed && (
              <button
                type="button"
                onClick={onRetryFailed}
                className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--riven-danger)] hover:underline cursor-pointer"
                title={failedError}
              >
                <RotateCcw className="size-3" />
                <span>Failed to send · Tap to retry</span>
              </button>
            )}
            {onDiscardLocal && (
              <button
                type="button"
                onClick={onDiscardLocal}
                className="text-[11px] font-medium text-[var(--riven-text-muted)] hover:text-[var(--riven-danger)] hover:underline cursor-pointer"
              >
                Discard
              </button>
            )}
          </div>
        )}

        {/* Emoji Reactions */}
        {emojiCounts.size > 0 && (
          <div className="mt-1 flex flex-wrap gap-1">
            {Array.from(emojiCounts.entries()).map(([emoji, count]) => {
              const mine = currentUserEmojis.includes(emoji);
              return (
                <button
                  key={emoji}
                  type="button"
                  onClick={() => onToggleReaction(message.id, emoji, currentUserEmojis)}
                  className={cn(
                    'px-1.5 py-0.5 rounded-full border text-[11px] inline-flex items-center gap-1 cursor-pointer',
                    mine
                      ? 'border-[var(--riven-accent)] bg-[var(--riven-accent-soft)] text-[var(--riven-text-primary)]'
                      : 'border-[var(--riven-border)] bg-[var(--riven-bg-surface)] text-[var(--riven-text-secondary)]'
                  )}
                >
                  <span>{emoji}</span>
                  <span className="font-mono text-[10px] tabular-nums">{count}</span>
                </button>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
