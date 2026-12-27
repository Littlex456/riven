import { useEffect, useRef, useState, type ChangeEvent, type KeyboardEvent } from 'react';
import {
  Clock,
  Eye,
  FileText,
  Image as ImageIcon,
  Link2Off,
  Lock,
  Mic,
  Music,
  Paperclip,
  Pause,
  Play,
  RotateCcw,
  Send,
  ShieldAlert,
  Smile,
  Sparkles,
  Square,
  Trash2,
  Video as VideoIcon,
  X,
} from 'lucide-react';
import { SHORTCUT_START_VOICE_EVENT } from '../../constants/shortcuts';
import { cn } from '../../lib/utilities/cn';
import { extractFirstHttpUrl, isSafeHttpUrl, MAX_MESSAGE_LENGTH } from '../../lib/validation/primitives';
import { fetchLinkPreview } from '../../services/linkPreviewService';
import { formatBytes, uploadConversationAttachment } from '../../services/attachmentService';
import {
  deleteOfflineDraft,
  getOfflineDraft,
  saveOfflineDraft,
} from '../../lib/offline/offlineDb';
import type {
  ActivityKind,
  AttachmentKind,
  LinkPreview,
  Message,
  MessageAttachmentRef,
  MessageReplyPreview,
  WhisperPolicy,
} from '../../types/domain';

const COMPOSER_EMOJIS = [
  '👍', '❤️', '😂', '😮', '😢', '🙏', '🔥', '🎉',
  '✨', '💡', '👏', '🤝', '🚀', '✅', '👀', '💬',
];

function formatDuration(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function MessageComposer({
  conversationId,
  callerUid,
  disabled,
  disabledReason,
  keyboardOpen = false,
  replyTo,
  editingMessage,
  onCancelReply,
  onCancelEdit,
  onTypingChange,
  onActivityChange,
  onSendPayload,
  onSaveEdit,
  onScheduleMessage,
}: {
  conversationId: string;
  callerUid: string;
  disabled?: boolean;
  disabledReason?: string;
  keyboardOpen?: boolean;
  replyTo: MessageReplyPreview | null;
  editingMessage: Message | null;
  onCancelReply: () => void;
  onCancelEdit: () => void;
  onTypingChange: (isTyping: boolean) => void;
  onActivityChange?: (activity: ActivityKind | null) => void;
  onSendPayload: (payload: {
    type: 'text' | AttachmentKind;
    text: string;
    attachment?: MessageAttachmentRef;
    skipLinkPreview?: boolean;
    isWhisper?: boolean;
    whisperPolicy?: WhisperPolicy;
    whisperViewSeconds?: number;
    whisperExpirySeconds?: number;
    isReveal?: boolean;
    revealOnce?: boolean;
  }) => Promise<void>;
  onSaveEdit: (messageId: string, nextText: string) => Promise<void>;
  onScheduleMessage?: (payload: {
    text: string;
    scheduledAtMs: number;
    timezone: string;
  }) => Promise<void>;
}) {
  const [text, setText] = useState('');
  const [composeMode, setComposeMode] = useState<'normal' | 'whisper' | 'reveal'>('normal');
  const [whisperPolicy, setWhisperPolicy] = useState<WhisperPolicy>('once');
  const [whisperViewSeconds, setWhisperViewSeconds] = useState<number>(10);
  const [whisperExpirySeconds, setWhisperExpirySeconds] = useState<number>(3600);
  const [revealOnce, setRevealOnce] = useState(false);
  const [emojiOpen, setEmojiOpen] = useState(false);
  const [attachMenuOpen, setAttachMenuOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [uploadFailed, setUploadFailed] = useState(false);
  const [skipLinkPreview, setSkipLinkPreview] = useState(false);
  const [livePreview, setLivePreview] = useState<LinkPreview | null>(null);
  const [livePreviewLoading, setLivePreviewLoading] = useState(false);
  const [draftSavedLocal, setDraftSavedLocal] = useState(false);
  const draftLoadedForRef = useRef<string | null>(null);
  const draftTimerRef = useRef<number | null>(null);

  // Schedule message popover state
  const [scheduleOpen, setScheduleOpen] = useState(false);
  const [scheduleDate, setScheduleDate] = useState('');
  const [scheduleTime, setScheduleTime] = useState('');
  const detectedTimezone = (() => {
    try {
      return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
    } catch {
      return 'UTC';
    }
  })();

  // Staged attachment
  const [stagedFile, setStagedFile] = useState<{
    file: File | Blob;
    fileName: string;
    kind: AttachmentKind;
    previewUrl?: string;
    durationMs?: number;
    waveform?: number[];
  } | null>(null);
  const [uploadProgress, setUploadProgress] = useState<number | null>(null);
  const uploadAbortRef = useRef<AbortController | null>(null);

  // Voice recording state + live waveform
  const [recordingState, setRecordingState] = useState<'idle' | 'recording' | 'paused'>('idle');
  const [recordingMs, setRecordingMs] = useState(0);
  const [liveBars, setLiveBars] = useState<number[]>(Array(20).fill(0.14));
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const waveformSamplesRef = useRef<number[]>([]);
  const timerIntervalRef = useRef<number | null>(null);
  const recStartTickRef = useRef<number>(0);
  const accumulatedMsRef = useRef<number>(0);

  const imageInputRef = useRef<HTMLInputElement>(null);
  const videoInputRef = useRef<HTMLInputElement>(null);
  const audioInputRef = useRef<HTMLInputElement>(null);
  const docInputRef = useRef<HTMLInputElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (editingMessage) {
      setText(editingMessage.text);
      textareaRef.current?.focus();
    }
  }, [editingMessage]);

  useEffect(() => {
    if (replyTo) {
      textareaRef.current?.focus();
    }
  }, [replyTo]);

  // Restore account-scoped draft when switching conversations
  useEffect(() => {
    const scopeKey = `${callerUid}:${conversationId}`;
    draftLoadedForRef.current = null;
    setDraftSavedLocal(false);
    if (!callerUid || !conversationId || editingMessage) return;

    let cancelled = false;
    void getOfflineDraft(callerUid, conversationId).then((draft) => {
      if (cancelled) return;
      draftLoadedForRef.current = scopeKey;
      if (draft?.text) {
        setText(draft.text);
        setDraftSavedLocal(true);
      } else {
        setText('');
        setDraftSavedLocal(false);
      }
    });

    return () => {
      cancelled = true;
    };
  }, [callerUid, conversationId, editingMessage]);

  // Debounced IndexedDB draft persistence
  useEffect(() => {
    const scopeKey = `${callerUid}:${conversationId}`;
    if (editingMessage || !callerUid || !conversationId) return;
    if (draftLoadedForRef.current !== scopeKey) return;

    if (draftTimerRef.current !== null) {
      window.clearTimeout(draftTimerRef.current);
    }

    draftTimerRef.current = window.setTimeout(() => {
      void saveOfflineDraft({
        ownerUid: callerUid,
        conversationId,
        text,
        replyTo,
      }).then(() => {
        setDraftSavedLocal(Boolean(text.trim()));
      });
    }, 250);

    return () => {
      if (draftTimerRef.current !== null) {
        window.clearTimeout(draftTimerRef.current);
        draftTimerRef.current = null;
      }
    };
  }, [callerUid, conversationId, editingMessage, text, replyTo]);

  useEffect(() => {
    return () => {
      uploadAbortRef.current?.abort();
      if (timerIntervalRef.current !== null) window.clearInterval(timerIntervalRef.current);
      if (mediaStreamRef.current) {
        mediaStreamRef.current.getTracks().forEach((t) => t.stop());
      }
      onActivityChange?.(null);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [conversationId]);

  useEffect(() => {
    const handleShortcutVoice = () => {
      if (disabled || editingMessage || recordingState !== 'idle') return;
      void startVoiceRecording();
    };
    window.addEventListener(SHORTCUT_START_VOICE_EVENT, handleShortcutVoice);
    return () => window.removeEventListener(SHORTCUT_START_VOICE_EVENT, handleShortcutVoice);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [disabled, editingMessage, recordingState]);

  useEffect(() => {
    if (recordingState !== 'recording') return;
    const onVisibility = () => {
      if (document.visibilityState === 'hidden' && mediaRecorderRef.current?.state === 'recording') {
        togglePauseRecording();
        setError('Recording paused while app was in the background.');
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [recordingState]);

  const clearStagedFile = () => {
    if (stagedFile?.previewUrl) URL.revokeObjectURL(stagedFile.previewUrl);
    setStagedFile(null);
    setUploadProgress(null);
    setUploadFailed(false);
  };

  const stopRecordingTracks = () => {
    if (timerIntervalRef.current !== null) {
      window.clearInterval(timerIntervalRef.current);
      timerIntervalRef.current = null;
    }
    if (audioCtxRef.current) {
      void audioCtxRef.current.close().catch(() => undefined);
      audioCtxRef.current = null;
      analyserRef.current = null;
    }
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((t) => t.stop());
      mediaStreamRef.current = null;
    }
  };

  const sampleWaveformLevel = () => {
    const analyser = analyserRef.current;
    if (!analyser) return;
    const data = new Uint8Array(analyser.frequencyBinCount);
    analyser.getByteTimeDomainData(data);
    let sumSq = 0;
    for (let i = 0; i < data.length; i++) {
      const normalized = (data[i] - 128) / 128;
      sumSq += normalized * normalized;
    }
    const rms = Math.sqrt(sumSq / Math.max(1, data.length));
    const level = Math.max(0.1, Math.min(1, rms * 3.8));
    waveformSamplesRef.current.push(level);
    setLiveBars((prev) => [...prev.slice(1), level]);
  };

  const startVoiceRecording = async () => {
    setError(null);
    setAttachMenuOpen(false);
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      setError('Voice notes require an internet connection. Text messages can still be queued offline.');
      return;
    }
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setError('Voice recording is not supported in this browser.');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      mediaStreamRef.current = stream;

      const audioTrack = stream.getAudioTracks()[0];
      if (audioTrack) {
        audioTrack.onended = () => {
          if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
            setError('Microphone disconnected. Recording stopped and saved as draft clip.');
            finishVoiceRecording(false);
          }
        };
      }

      try {
        const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        if (AudioCtx) {
          const ctx = new AudioCtx();
          const source = ctx.createMediaStreamSource(stream);
          const analyser = ctx.createAnalyser();
          analyser.fftSize = 256;
          source.connect(analyser);
          audioCtxRef.current = ctx;
          analyserRef.current = analyser;
        }
      } catch {
        // Fallback if Web Audio API analyser is blocked
      }

      const mimeCandidates = ['audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus', 'audio/mp4'];
      const mimeType = mimeCandidates.find((m) => MediaRecorder.isTypeSupported(m)) || '';
      const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);

      audioChunksRef.current = [];
      waveformSamplesRef.current = [];
      accumulatedMsRef.current = 0;
      recStartTickRef.current = Date.now();
      setRecordingMs(0);
      setLiveBars(Array(20).fill(0.14));

      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) audioChunksRef.current.push(ev.data);
      };

      recorder.start(250);
      mediaRecorderRef.current = recorder;
      setRecordingState('recording');
      onActivityChange?.('recording_voice');

      timerIntervalRef.current = window.setInterval(() => {
        setRecordingMs(accumulatedMsRef.current + (Date.now() - recStartTickRef.current));
        sampleWaveformLevel();
        onActivityChange?.('recording_voice');
      }, 150);
    } catch {
      setError('Microphone permission denied or unavailable. Enable microphone access to record voice notes.');
      stopRecordingTracks();
    }
  };

  const togglePauseRecording = () => {
    const rec = mediaRecorderRef.current;
    if (!rec) return;
    if (recordingState === 'recording') {
      rec.pause();
      accumulatedMsRef.current += Date.now() - recStartTickRef.current;
      if (timerIntervalRef.current !== null) {
        window.clearInterval(timerIntervalRef.current);
        timerIntervalRef.current = null;
      }
      setRecordingState('paused');
    } else if (recordingState === 'paused') {
      rec.resume();
      recStartTickRef.current = Date.now();
      timerIntervalRef.current = window.setInterval(() => {
        setRecordingMs(accumulatedMsRef.current + (Date.now() - recStartTickRef.current));
        sampleWaveformLevel();
      }, 150);
      setRecordingState('recording');
    }
  };

  const finishVoiceRecording = (discard: boolean) => {
    const rec = mediaRecorderRef.current;
    const totalMs =
      recordingState === 'recording'
        ? accumulatedMsRef.current + (Date.now() - recStartTickRef.current)
        : accumulatedMsRef.current;

    const rawSamples = [...waveformSamplesRef.current];

    if (!rec) {
      setRecordingState('idle');
      stopRecordingTracks();
      return;
    }

    rec.onstop = () => {
      stopRecordingTracks();
      setRecordingState('idle');
      onActivityChange?.(null);
      if (discard || audioChunksRef.current.length === 0) return;

      // Downsample captured rms samples to 28 clean bars
      let waveform: number[] | undefined;
      if (rawSamples.length > 0) {
        const targetBars = 28;
        const step = rawSamples.length / targetBars;
        waveform = Array.from({ length: targetBars }, (_, idx) => {
          const start = Math.floor(idx * step);
          const end = Math.max(start + 1, Math.floor((idx + 1) * step));
          let maxVal = 0.1;
          for (let j = start; j < Math.min(end, rawSamples.length); j++) {
            if (rawSamples[j] > maxVal) maxVal = rawSamples[j];
          }
          return Number(Math.max(0.1, Math.min(1, maxVal)).toFixed(2));
        });
      }

      const mime = rec.mimeType || 'audio/webm';
      const ext = mime.includes('ogg') ? 'ogg' : mime.includes('mp4') ? 'm4a' : 'webm';
      const blob = new Blob(audioChunksRef.current, { type: mime });
      const previewUrl = URL.createObjectURL(blob);
      setStagedFile({
        file: blob,
        fileName: `voice-note-${Date.now()}.${ext}`,
        kind: 'voice',
        previewUrl,
        durationMs: Math.max(500, totalMs),
        waveform,
      });
    };

    try {
      rec.stop();
    } catch {
      stopRecordingTracks();
      setRecordingState('idle');
    }
  };

  const handleFileSelected = (kind: AttachmentKind) => (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    setAttachMenuOpen(false);
    if (!file) return;
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      setError('Attachment uploads require an internet connection. Text messages can still be queued offline.');
      return;
    }
    setError(null);
    clearStagedFile();
    const previewUrl =
      kind === 'image' || kind === 'video' || kind === 'audio' ? URL.createObjectURL(file) : undefined;
    setStagedFile({
      file,
      fileName: file.name,
      kind,
      previewUrl,
    });
  };

  const handleSubmit = async () => {
    if (submitting || disabled) return;
    setError(null);

    if (editingMessage) {
      const next = text.trim();
      if (!next) {
        setError('Edited message cannot be empty.');
        return;
      }
      if (next.length > MAX_MESSAGE_LENGTH) {
        setError(`Messages must be ${MAX_MESSAGE_LENGTH} characters or fewer.`);
        return;
      }
      setSubmitting(true);
      try {
        await onSaveEdit(editingMessage.id, next);
        setText('');
        onTypingChange(false);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to save edited message.');
      } finally {
        setSubmitting(false);
      }
      return;
    }

    const trimmed = text.trim();
    if (!trimmed && !stagedFile) return;
    if (trimmed.length > MAX_MESSAGE_LENGTH) {
      setError(`Messages must be ${MAX_MESSAGE_LENGTH} characters or fewer.`);
      return;
    }

    setSubmitting(true);
    setUploadFailed(false);
    if (stagedFile) {
      onActivityChange?.('uploading');
    } else if (composeMode !== 'normal') {
      onActivityChange?.('preparing');
    } else {
      onTypingChange(false);
    }

    try {
      let uploadedAttachment: MessageAttachmentRef | undefined;
      if (stagedFile) {
        if (composeMode === 'whisper' && stagedFile.kind !== 'image') {
          throw new Error('Whisper messages currently support text and images only.');
        }
        if (composeMode === 'reveal') {
          throw new Error('Hidden reveal messages currently support text only.');
        }
        if (typeof navigator !== 'undefined' && !navigator.onLine) {
          throw new Error('Attachment uploads require an internet connection.');
        }
        const controller = new AbortController();
        uploadAbortRef.current = controller;
        setUploadProgress(5);
        uploadedAttachment = await uploadConversationAttachment({
          conversationId,
          uploaderUid: callerUid,
          file: stagedFile.file,
          fileName: stagedFile.fileName,
          kind: stagedFile.kind,
          durationMs: stagedFile.durationMs,
          waveform: stagedFile.waveform,
          signal: controller.signal,
          onProgress: (pct) => setUploadProgress(pct),
        });
      }

      const sendType = uploadedAttachment ? uploadedAttachment.kind : 'text';
      const textToSend = trimmed;
      const shouldSkipPreview = skipLinkPreview;
      const sendingMode = composeMode;
      const policySnapshot = whisperPolicy;
      const viewSecSnapshot = whisperViewSeconds;
      const expirySecSnapshot = whisperExpirySeconds;
      const revealOnceSnapshot = revealOnce;

      setText('');
      setDraftSavedLocal(false);
      setSkipLinkPreview(false);
      setComposeMode('normal');
      setRevealOnce(false);
      clearStagedFile();
      void deleteOfflineDraft(callerUid, conversationId);

      await onSendPayload({
        type: sendType,
        text: textToSend,
        attachment: uploadedAttachment,
        skipLinkPreview: shouldSkipPreview,
        ...(sendingMode === 'whisper'
          ? {
              isWhisper: true,
              whisperPolicy: policySnapshot,
              whisperViewSeconds: policySnapshot === 'timed' ? viewSecSnapshot : undefined,
              whisperExpirySeconds: policySnapshot === 'expiry' ? expirySecSnapshot : undefined,
            }
          : {}),
        ...(sendingMode === 'reveal'
          ? {
              isReveal: true,
              revealOnce: revealOnceSnapshot,
            }
          : {}),
      });
    } catch (err) {
      if (stagedFile) setUploadFailed(true);
      if (err instanceof DOMException && err.name === 'AbortError') {
        setError('Upload cancelled.');
      } else {
        setError(err instanceof Error ? err.message : 'Failed to send message.');
      }
    } finally {
      uploadAbortRef.current = null;
      setUploadProgress(null);
      setSubmitting(false);
      onActivityChange?.(null);
    }
  };

  const handleConfirmSchedule = async () => {
    if (!onScheduleMessage || !text.trim()) return;
    setError(null);
    if (!scheduleDate || !scheduleTime) {
      setError('Choose a date and time for the scheduled message.');
      return;
    }
    const targetMs = Date.parse(`${scheduleDate}T${scheduleTime}`);
    if (!Number.isFinite(targetMs) || targetMs <= Date.now() + 30_000) {
      setError('Select a future date and time at least 1 minute from now.');
      return;
    }
    setSubmitting(true);
    try {
      await onScheduleMessage({
        text: text.trim(),
        scheduledAtMs: targetMs,
        timezone: detectedTimezone,
      });
      setText('');
      setScheduleOpen(false);
      setScheduleDate('');
      setScheduleTime('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to schedule message.');
    } finally {
      setSubmitting(false);
    }
  };

  const detectedUrl = !editingMessage && !stagedFile ? extractFirstHttpUrl(text) : null;

  useEffect(() => {
    if (!detectedUrl || skipLinkPreview || composeMode !== 'normal') {
      setLivePreview(null);
      setLivePreviewLoading(false);
      return;
    }
    let cancelled = false;
    setLivePreviewLoading(true);
    const timer = window.setTimeout(() => {
      void fetchLinkPreview(detectedUrl).then((preview) => {
        if (cancelled) return;
        setLivePreview(preview);
        setLivePreviewLoading(false);
      });
    }, 350);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [detectedUrl, skipLinkPreview, composeMode]);

  const handleKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      const isDesktop = typeof window !== 'undefined' && window.matchMedia('(min-width: 1024px)').matches;
      if (isDesktop) {
        e.preventDefault();
        void handleSubmit();
      }
    }
  };

  const canSend =
    !disabled &&
    !submitting &&
    recordingState === 'idle' &&
    (text.trim().length > 0 || stagedFile !== null);

  return (
    <div
      className={cn(
        'relative z-20 shrink-0 border-t border-[var(--riven-border-hairline)] bg-[var(--riven-surface-glass)] backdrop-blur-xl px-3 sm:px-4 pt-2 flex flex-col gap-2',
        keyboardOpen ? 'pb-2' : 'pb-[max(0.625rem,env(safe-area-inset-bottom,0px))]'
      )}
    >
      {error && (
        <div
          role="alert"
          className="px-3 py-2 rounded-[var(--riven-radius-sm)] border border-[var(--riven-danger)]/40 bg-[var(--riven-danger-soft)] text-xs text-[var(--riven-danger)] flex items-center justify-between gap-2"
        >
          <span>{error}</span>
          <button
            type="button"
            onClick={() => setError(null)}
            aria-label="Dismiss error"
            className="cursor-pointer"
          >
            <X className="size-3.5" />
          </button>
        </div>
      )}

      {disabled && disabledReason && (
        <p className="text-xs text-[var(--riven-text-muted)] text-center py-1">{disabledReason}</p>
      )}

      {/* Reply / Edit Banner */}
      {(replyTo || editingMessage) && (
        <div className="px-3 py-2 rounded-[var(--riven-radius-md)] border border-[var(--riven-border)] bg-[var(--riven-bg-subtle)] flex items-center justify-between gap-2">
          <div className="min-w-0">
            <p className="text-[11px] font-semibold text-[var(--riven-accent)]">
              {editingMessage ? 'Editing message' : `Replying to ${replyTo?.senderName}`}
            </p>
            <p className="text-xs text-[var(--riven-text-secondary)] truncate">
              {editingMessage ? editingMessage.text : replyTo?.textSnippet}
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              if (editingMessage) {
                setText('');
                onCancelEdit();
              } else {
                onCancelReply();
              }
            }}
            aria-label="Cancel action"
            className="p-1 text-[var(--riven-text-muted)] hover:text-[var(--riven-text-primary)] cursor-pointer shrink-0"
          >
            <X className="size-4" />
          </button>
        </div>
      )}

      {/* Whisper / Reveal Mode Selector */}
      {!editingMessage && !disabled && (
        <div className="flex flex-col gap-2">
          <div className="flex items-center gap-1.5 flex-wrap">
            <button
              type="button"
              onClick={() => {
                setComposeMode((m) => (m === 'whisper' ? 'normal' : 'whisper'));
                if (composeMode !== 'whisper') onActivityChange?.('preparing');
              }}
              aria-pressed={composeMode === 'whisper'}
              className={cn(
                'min-h-[28px] px-2.5 rounded-[var(--riven-radius-sm)] border text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer transition-colors',
                composeMode === 'whisper'
                  ? 'border-[var(--riven-accent)] bg-[var(--riven-accent-soft)] text-[var(--riven-accent)]'
                  : 'border-[var(--riven-border)] bg-[var(--riven-bg-surface)] text-[var(--riven-text-secondary)] hover:bg-[var(--riven-bg-subtle)]'
              )}
            >
              <Lock className="size-3" />
              <span>Whisper</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setComposeMode((m) => (m === 'reveal' ? 'normal' : 'reveal'));
                if (composeMode !== 'reveal') onActivityChange?.('preparing');
              }}
              aria-pressed={composeMode === 'reveal'}
              className={cn(
                'min-h-[28px] px-2.5 rounded-[var(--riven-radius-sm)] border text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer transition-colors',
                composeMode === 'reveal'
                  ? 'border-[var(--riven-accent)] bg-[var(--riven-accent-soft)] text-[var(--riven-accent)]'
                  : 'border-[var(--riven-border)] bg-[var(--riven-bg-surface)] text-[var(--riven-text-secondary)] hover:bg-[var(--riven-bg-subtle)]'
              )}
            >
              <Sparkles className="size-3" />
              <span>Reveal</span>
            </button>
            {draftSavedLocal && !editingMessage && text.trim().length > 0 && (
              <span className="ml-auto text-[10px] font-mono text-[var(--riven-text-muted)] truncate">
                {typeof navigator !== 'undefined' && !navigator.onLine ? 'Offline · Draft saved' : 'Draft saved'}
              </span>
            )}
          </div>

          {composeMode === 'whisper' && (
            <div className="px-3 py-2 rounded-[var(--riven-radius-md)] border border-[var(--riven-accent)]/35 bg-[var(--riven-accent-soft)] flex flex-col gap-2 text-[11px]">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold text-[var(--riven-text-primary)] inline-flex items-center gap-1">
                  <Lock className="size-3 text-[var(--riven-accent)]" />
                  Whisper mode · Text or image
                </span>
                <button
                  type="button"
                  onClick={() => setComposeMode('normal')}
                  className="text-[var(--riven-text-muted)] hover:text-[var(--riven-text-primary)] cursor-pointer"
                  aria-label="Exit Whisper mode"
                >
                  <X className="size-3.5" />
                </button>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                {(['once', 'timed', 'expiry'] as const).map((p) => (
                  <button
                    key={p}
                    type="button"
                    onClick={() => setWhisperPolicy(p)}
                    className={cn(
                      'px-2 py-1 rounded-[var(--riven-radius-sm)] border cursor-pointer',
                      whisperPolicy === p
                        ? 'border-[var(--riven-accent)] bg-[var(--riven-bg-surface)] text-[var(--riven-accent)] font-medium'
                        : 'border-[var(--riven-border)] bg-transparent text-[var(--riven-text-secondary)]'
                    )}
                  >
                    {p === 'once' ? 'View once' : p === 'timed' ? 'Timed view' : 'Auto-expire'}
                  </button>
                ))}
                {whisperPolicy === 'timed' && (
                  <select
                    value={whisperViewSeconds}
                    onChange={(e) => setWhisperViewSeconds(Number(e.target.value))}
                    aria-label="Viewing duration"
                    className="px-2 py-1 rounded-[var(--riven-radius-sm)] border border-[var(--riven-border)] bg-[var(--riven-bg-surface)] text-[var(--riven-text-primary)]"
                  >
                    <option value={5}>5 sec</option>
                    <option value={10}>10 sec</option>
                    <option value={30}>30 sec</option>
                  </select>
                )}
                {whisperPolicy === 'expiry' && (
                  <select
                    value={whisperExpirySeconds}
                    onChange={(e) => setWhisperExpirySeconds(Number(e.target.value))}
                    aria-label="Expiration window"
                    className="px-2 py-1 rounded-[var(--riven-radius-sm)] border border-[var(--riven-border)] bg-[var(--riven-bg-surface)] text-[var(--riven-text-primary)]"
                  >
                    <option value={300}>5 min</option>
                    <option value={3600}>1 hour</option>
                    <option value={86400}>24 hours</option>
                  </select>
                )}
              </div>
              <p className="inline-flex items-start gap-1 text-[10px] text-[var(--riven-text-muted)]">
                <ShieldAlert className="size-3 shrink-0 mt-0.5" />
                <span>Hidden from previews, search, exports, and memory. Cannot block screenshots or external cameras.</span>
              </p>
            </div>
          )}

          {composeMode === 'reveal' && (
            <div className="px-3 py-2 rounded-[var(--riven-radius-md)] border border-dashed border-[var(--riven-border-strong)] bg-[var(--riven-bg-subtle)] flex flex-col gap-2 text-[11px]">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-[var(--riven-text-primary)] inline-flex items-center gap-1.5">
                  <Eye className="size-3.5 text-[var(--riven-accent)]" />
                  Hidden reveal preview · Tap to reveal
                </span>
                <button
                  type="button"
                  onClick={() => setComposeMode('normal')}
                  className="text-[var(--riven-text-muted)] hover:text-[var(--riven-text-primary)] cursor-pointer"
                  aria-label="Exit Reveal mode"
                >
                  <X className="size-3.5" />
                </button>
              </div>
              <label className="inline-flex items-center gap-2 text-[var(--riven-text-secondary)] cursor-pointer">
                <input
                  type="checkbox"
                  checked={revealOnce}
                  onChange={(e) => setRevealOnce(e.target.checked)}
                  className="accent-[var(--riven-accent)]"
                />
                <span>Allow recipients to reveal only once</span>
              </label>
            </div>
          )}
        </div>
      )}

      {/* Live Rich Link Preview Card */}
      {detectedUrl && composeMode === 'normal' && (
        <div className="px-3 py-2 rounded-[var(--riven-radius-md)] border border-[var(--riven-border)] bg-[var(--riven-bg-subtle)] flex items-center justify-between gap-3 text-xs">
          {skipLinkPreview ? (
            <span className="truncate text-[11px] text-[var(--riven-text-muted)]">
              Link preview disabled for this message
            </span>
          ) : livePreviewLoading && !livePreview ? (
            <span className="truncate text-[11px] text-[var(--riven-text-secondary)]">
              Fetching preview for {detectedUrl}...
            </span>
          ) : livePreview ? (
            <div className="flex items-center gap-2.5 min-w-0 flex-1">
              {livePreview.thumbnailUrl &&
                isSafeHttpUrl(livePreview.thumbnailUrl) &&
                livePreview.thumbnailUrl.startsWith('https://') && (
                  <img
                    src={livePreview.thumbnailUrl}
                    alt=""
                    loading="lazy"
                    className="size-11 rounded-[var(--riven-radius-sm)] object-cover shrink-0 border border-[var(--riven-border)]"
                  />
                )}
              <div className="min-w-0 flex-1">
                <p className="text-[10px] font-mono text-[var(--riven-text-muted)] truncate">
                  {livePreview.siteName || livePreview.hostname}
                </p>
                <p className="text-xs font-semibold text-[var(--riven-text-primary)] truncate">
                  {livePreview.title}
                </p>
                {livePreview.description && (
                  <p className="text-[11px] text-[var(--riven-text-secondary)] line-clamp-1">
                    {livePreview.description}
                  </p>
                )}
              </div>
            </div>
          ) : (
            <span className="truncate text-[11px] text-[var(--riven-text-secondary)]">
              Link detected: {detectedUrl}
            </span>
          )}
          <button
            type="button"
            onClick={() => setSkipLinkPreview((p) => !p)}
            className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--riven-accent)] hover:underline cursor-pointer shrink-0"
          >
            <Link2Off className="size-3" />
            <span>{skipLinkPreview ? 'Restore' : 'Remove'}</span>
          </button>
        </div>
      )}

      {/* Schedule Message Popover */}
      {scheduleOpen && onScheduleMessage && (
        <div className="p-3 rounded-[var(--riven-radius-md)] border border-[var(--riven-border)] bg-[var(--riven-bg-subtle)] flex flex-col gap-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-[var(--riven-text-primary)] inline-flex items-center gap-1.5">
              <Clock className="size-3.5 text-[var(--riven-accent)]" />
              Schedule message ({detectedTimezone})
            </span>
            <button
              type="button"
              onClick={() => setScheduleOpen(false)}
              className="p-1 text-[var(--riven-text-muted)] cursor-pointer"
              aria-label="Close schedule options"
            >
              <X className="size-3.5" />
            </button>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <input
              type="date"
              value={scheduleDate}
              onChange={(e) => setScheduleDate(e.target.value)}
              className="min-h-[36px] px-2.5 rounded-[var(--riven-radius-sm)] border border-[var(--riven-border)] bg-[var(--riven-bg-surface)] text-xs text-[var(--riven-text-primary)]"
            />
            <input
              type="time"
              value={scheduleTime}
              onChange={(e) => setScheduleTime(e.target.value)}
              className="min-h-[36px] px-2.5 rounded-[var(--riven-radius-sm)] border border-[var(--riven-border)] bg-[var(--riven-bg-surface)] text-xs text-[var(--riven-text-primary)]"
            />
          </div>
          <div className="flex items-center justify-between gap-2">
            <p className="text-[10px] text-[var(--riven-text-muted)] leading-snug">
              Delivered via RIVEN backend while an active session runs (no offline cron queue configured).
            </p>
            <button
              type="button"
              disabled={submitting || !text.trim()}
              onClick={() => void handleConfirmSchedule()}
              className="min-h-[34px] px-3 rounded-[var(--riven-radius-sm)] bg-[var(--riven-accent)] text-[var(--riven-accent-ink)] text-xs font-medium disabled:opacity-40 cursor-pointer shrink-0"
            >
              Schedule
            </button>
          </div>
        </div>
      )}

      {/* Staged Attachment + Upload Progress / Retry */}
      {stagedFile && (
        <div className="px-3 py-2 rounded-[var(--riven-radius-md)] border border-[var(--riven-border)] bg-[var(--riven-bg-subtle)] flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0 flex-1">
            {stagedFile.kind === 'image' && stagedFile.previewUrl ? (
              <img
                src={stagedFile.previewUrl}
                alt="Attachment preview"
                className="size-11 rounded-[var(--riven-radius-sm)] object-cover shrink-0 border border-[var(--riven-border)]"
              />
            ) : stagedFile.kind === 'video' && stagedFile.previewUrl ? (
              <video
                src={stagedFile.previewUrl}
                className="size-11 rounded-[var(--riven-radius-sm)] object-cover shrink-0 border border-[var(--riven-border)]"
              />
            ) : (stagedFile.kind === 'voice' || stagedFile.kind === 'audio') && stagedFile.previewUrl ? (
              <audio controls src={stagedFile.previewUrl} className="h-8 max-w-[210px]" />
            ) : (
              <div className="size-9 rounded-[var(--riven-radius-sm)] bg-[var(--riven-bg-surface)] border border-[var(--riven-border)] flex items-center justify-center shrink-0">
                <FileText className="size-4 text-[var(--riven-accent)]" />
              </div>
            )}

            <div className="min-w-0 flex-1">
              <p className="text-xs font-medium text-[var(--riven-text-primary)] truncate">
                {stagedFile.kind === 'voice'
                  ? `Voice recording (${formatDuration(stagedFile.durationMs ?? 0)})`
                  : stagedFile.fileName}
              </p>
              <p className="text-[11px] font-mono text-[var(--riven-text-muted)]">
                {formatBytes(stagedFile.file.size)}
                {uploadProgress !== null ? ` · Uploading ${uploadProgress}%` : ''}
                {uploadFailed ? ' · Upload failed' : ''}
              </p>
              {uploadProgress !== null && (
                <div className="mt-1 h-1.5 w-full rounded-full bg-[var(--riven-border)] overflow-hidden">
                  <div
                    className="h-full bg-[var(--riven-accent)] transition-all duration-150"
                    style={{ width: `${uploadProgress}%` }}
                  />
                </div>
              )}
            </div>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            {uploadFailed && (
              <button
                type="button"
                onClick={() => void handleSubmit()}
                className="px-2 py-1 rounded-[var(--riven-radius-sm)] bg-[var(--riven-accent)] text-[var(--riven-accent-ink)] text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer"
              >
                <RotateCcw className="size-3" />
                <span>Retry</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                uploadAbortRef.current?.abort();
                clearStagedFile();
              }}
              aria-label="Remove attachment"
              className="p-1.5 text-[var(--riven-text-muted)] hover:text-[var(--riven-danger)] cursor-pointer shrink-0"
            >
              <X className="size-4" />
            </button>
          </div>
        </div>
      )}

      {/* Voice Recorder Bar with Live Waveform */}
      {recordingState !== 'idle' ? (
        <div className="flex items-center justify-between gap-3 px-3 py-2 rounded-[var(--riven-radius-md)] border border-[var(--riven-accent)]/40 bg-[var(--riven-accent-soft)]">
          <div className="flex items-center gap-2.5 min-w-0 flex-1">
            <span
              className={cn(
                'size-2.5 rounded-full bg-[var(--riven-danger)] shrink-0',
                recordingState === 'recording' && 'animate-pulse'
              )}
            />
            <span className="text-xs font-mono tabular-nums text-[var(--riven-text-primary)] shrink-0">
              {formatDuration(recordingMs)}
            </span>
            <div className="flex items-center gap-0.5 h-6 flex-1 max-w-[160px] overflow-hidden" aria-hidden="true">
              {liveBars.map((level, i) => (
                <span
                  key={i}
                  className="w-1 rounded-full bg-[var(--riven-accent)] transition-all duration-100"
                  style={{ height: `${Math.max(18, Math.round(level * 100))}%` }}
                />
              ))}
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={togglePauseRecording}
              aria-label={recordingState === 'recording' ? 'Pause recording' : 'Resume recording'}
              className="min-h-[38px] min-w-[38px] inline-flex items-center justify-center rounded-[var(--riven-radius-sm)] bg-[var(--riven-bg-surface)] border border-[var(--riven-border)] text-[var(--riven-text-primary)] cursor-pointer"
            >
              {recordingState === 'recording' ? <Pause className="size-4" /> : <Play className="size-4" />}
            </button>
            <button
              type="button"
              onClick={() => finishVoiceRecording(true)}
              aria-label="Discard recording"
              className="min-h-[38px] min-w-[38px] inline-flex items-center justify-center rounded-[var(--riven-radius-sm)] text-[var(--riven-danger)] hover:bg-[var(--riven-danger-soft)] cursor-pointer"
            >
              <Trash2 className="size-4" />
            </button>
            <button
              type="button"
              onClick={() => finishVoiceRecording(false)}
              aria-label="Attach voice note"
              className="min-h-[38px] px-3 inline-flex items-center gap-1.5 rounded-[var(--riven-radius-sm)] bg-[var(--riven-accent)] text-[var(--riven-accent-ink)] text-xs font-medium cursor-pointer"
            >
              <Square className="size-3.5" />
              <span>Use clip</span>
            </button>
          </div>
        </div>
      ) : (
        /* Main Input Row */
        <div className="relative flex items-end gap-1.5">
          {/* Hidden File Inputs */}
          <input
            ref={imageInputRef}
            type="file"
            accept="image/png,image/jpeg,image/webp,image/gif"
            onChange={handleFileSelected('image')}
            className="sr-only"
          />
          <input
            ref={videoInputRef}
            type="file"
            accept="video/mp4,video/webm,video/quicktime"
            onChange={handleFileSelected('video')}
            className="sr-only"
          />
          <input
            ref={audioInputRef}
            type="file"
            accept="audio/webm,audio/ogg,audio/mp4,audio/mpeg,audio/wav,audio/flac,audio/aac"
            onChange={handleFileSelected('audio')}
            className="sr-only"
          />
          <input
            ref={docInputRef}
            type="file"
            accept=".pdf,.txt,.csv,.md,.json,.zip,.docx,.xlsx,.pptx"
            onChange={handleFileSelected('document')}
            className="sr-only"
          />

          {/* Attachment Popover */}
          {!editingMessage && (
            <div className="relative">
              <button
                type="button"
                disabled={disabled}
                onClick={() => {
                  setEmojiOpen(false);
                  setScheduleOpen(false);
                  setAttachMenuOpen((p) => !p);
                }}
                aria-label="Attach media or file"
                className="min-h-[42px] min-w-[42px] inline-flex items-center justify-center rounded-[var(--riven-radius-md)] text-[var(--riven-text-secondary)] hover:bg-[var(--riven-bg-subtle)] hover:text-[var(--riven-text-primary)] disabled:opacity-40 cursor-pointer"
              >
                <Paperclip className="size-4.5" />
              </button>

              {attachMenuOpen && (
                <div className="absolute bottom-12 left-0 z-30 w-48 p-1.5 rounded-[var(--riven-radius-md)] border border-[var(--riven-border)] bg-[var(--riven-bg-surface)] shadow-[var(--riven-shadow-md)] flex flex-col gap-0.5">
                  <button
                    type="button"
                    onClick={() => imageInputRef.current?.click()}
                    className="w-full min-h-[38px] px-2.5 rounded-[var(--riven-radius-sm)] flex items-center gap-2.5 text-xs font-medium text-[var(--riven-text-primary)] hover:bg-[var(--riven-bg-subtle)] cursor-pointer text-left"
                  >
                    <ImageIcon className="size-4 text-[var(--riven-accent)]" />
                    <span>Image</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => videoInputRef.current?.click()}
                    className="w-full min-h-[38px] px-2.5 rounded-[var(--riven-radius-sm)] flex items-center gap-2.5 text-xs font-medium text-[var(--riven-text-primary)] hover:bg-[var(--riven-bg-subtle)] cursor-pointer text-left"
                  >
                    <VideoIcon className="size-4 text-[var(--riven-accent)]" />
                    <span>Video</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => audioInputRef.current?.click()}
                    className="w-full min-h-[38px] px-2.5 rounded-[var(--riven-radius-sm)] flex items-center gap-2.5 text-xs font-medium text-[var(--riven-text-primary)] hover:bg-[var(--riven-bg-subtle)] cursor-pointer text-left"
                  >
                    <Music className="size-4 text-[var(--riven-accent)]" />
                    <span>Audio file</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => docInputRef.current?.click()}
                    className="w-full min-h-[38px] px-2.5 rounded-[var(--riven-radius-sm)] flex items-center gap-2.5 text-xs font-medium text-[var(--riven-text-primary)] hover:bg-[var(--riven-bg-subtle)] cursor-pointer text-left"
                  >
                    <FileText className="size-4 text-[var(--riven-accent)]" />
                    <span>Document / PDF</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void startVoiceRecording()}
                    className="w-full min-h-[38px] px-2.5 rounded-[var(--riven-radius-sm)] flex items-center gap-2.5 text-xs font-medium text-[var(--riven-text-primary)] hover:bg-[var(--riven-bg-subtle)] cursor-pointer text-left"
                  >
                    <Mic className="size-4 text-[var(--riven-accent)]" />
                    <span>Voice note</span>
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Emoji Popover */}
          <div className="relative">
            <button
              type="button"
              disabled={disabled}
              onClick={() => {
                setAttachMenuOpen(false);
                setEmojiOpen((p) => !p);
              }}
              aria-label="Insert emoji"
              className="min-h-[42px] min-w-[42px] inline-flex items-center justify-center rounded-[var(--riven-radius-md)] text-[var(--riven-text-secondary)] hover:bg-[var(--riven-bg-subtle)] hover:text-[var(--riven-text-primary)] disabled:opacity-40 cursor-pointer"
            >
              <Smile className="size-4.5" />
            </button>

            {emojiOpen && (
              <div className="absolute bottom-12 left-0 z-30 w-56 p-2 rounded-[var(--riven-radius-md)] border border-[var(--riven-border)] bg-[var(--riven-bg-surface)] shadow-[var(--riven-shadow-md)] grid grid-cols-4 gap-1">
                {COMPOSER_EMOJIS.map((emoji) => (
                  <button
                    key={emoji}
                    type="button"
                    onClick={() => {
                      setText((prev) => `${prev}${emoji}`);
                      setEmojiOpen(false);
                      textareaRef.current?.focus();
                    }}
                    className="min-h-[36px] rounded-[var(--riven-radius-sm)] hover:bg-[var(--riven-bg-subtle)] text-base cursor-pointer"
                  >
                    {emoji}
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="flex-1 min-w-0 relative">
            <textarea
              ref={textareaRef}
              rows={1}
              disabled={disabled}
              maxLength={MAX_MESSAGE_LENGTH}
              value={text}
              onChange={(e) => {
                const nextVal = e.target.value;
                setText(nextVal);
                if (onActivityChange) {
                  onActivityChange(nextVal.trim().length > 0 ? 'typing' : null);
                } else {
                  onTypingChange(nextVal.trim().length > 0);
                }
              }}
              onKeyDown={handleKeyDown}
              placeholder={
                disabled
                  ? 'Messaging disabled'
                  : editingMessage
                    ? 'Edit your message...'
                    : composeMode === 'whisper'
                      ? 'Write a temporary Whisper message...'
                      : composeMode === 'reveal'
                        ? 'Write hidden text to tap & reveal...'
                        : 'Write a message...'
              }
              aria-label="Message input"
              className="w-full min-h-[42px] max-h-32 px-3 py-2 rounded-[var(--riven-radius-md)] border border-[var(--riven-border)] bg-[var(--riven-bg-canvas)] text-base leading-6 lg:text-sm lg:leading-5 text-[var(--riven-text-primary)] placeholder:text-[var(--riven-text-muted)] focus:outline-none focus:border-[var(--riven-accent)] resize-none disabled:opacity-50"
            />
            {text.length > 3200 && (
              <span className="absolute right-2.5 bottom-1.5 text-[10px] font-mono text-[var(--riven-text-muted)]">
                {text.length}/{MAX_MESSAGE_LENGTH}
              </span>
            )}
          </div>

          {onScheduleMessage && !editingMessage && !stagedFile && text.trim().length > 0 && (
            <button
              type="button"
              disabled={disabled || submitting}
              onClick={() => {
                setAttachMenuOpen(false);
                setEmojiOpen(false);
                setScheduleOpen((p) => !p);
              }}
              aria-label="Schedule message"
              title="Schedule message"
              className="min-h-[42px] min-w-[42px] inline-flex items-center justify-center rounded-[var(--riven-radius-md)] border border-[var(--riven-border)] bg-[var(--riven-bg-subtle)] text-[var(--riven-text-secondary)] hover:text-[var(--riven-accent)] disabled:opacity-40 cursor-pointer shrink-0"
            >
              <Clock className="size-4" />
            </button>
          )}

          {!text.trim() && !stagedFile && !editingMessage ? (
            <button
              type="button"
              disabled={disabled}
              onClick={() => void startVoiceRecording()}
              aria-label="Record voice message"
              className="min-h-[42px] min-w-[42px] inline-flex items-center justify-center rounded-[var(--riven-radius-md)] border border-[var(--riven-border)] bg-[var(--riven-bg-subtle)] text-[var(--riven-text-primary)] hover:bg-[var(--riven-bg-hover)] disabled:opacity-40 cursor-pointer shrink-0"
            >
              <Mic className="size-4.5" />
            </button>
          ) : (
            <button
              type="button"
              disabled={!canSend}
              onClick={() => void handleSubmit()}
              aria-label={editingMessage ? 'Save edited message' : 'Send message'}
              className={cn(
                'min-h-[42px] min-w-[42px] inline-flex items-center justify-center rounded-[var(--riven-radius-md)] transition-all shrink-0',
                canSend
                  ? 'bg-[var(--riven-accent)] text-[var(--riven-accent-ink)] hover:opacity-90 active:scale-95 cursor-pointer'
                  : 'bg-[var(--riven-bg-subtle)] text-[var(--riven-text-muted)] opacity-50 cursor-not-allowed'
              )}
            >
              <Send className="size-4" />
            </button>
          )}
        </div>
      )}
    </div>
  );
}
