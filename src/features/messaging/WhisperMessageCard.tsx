import { useEffect, useState } from 'react';
import { Eye, EyeOff, Lock, ShieldAlert, Timer, X } from 'lucide-react';
import { Dialog } from '../../components/ui/Dialog';
import { cn } from '../../lib/utilities/cn';
import {
  cleanupWhisperMessages,
  openWhisperMessage,
  type WhisperOpenPayload,
} from '../../services/messagingService';
import type { Message } from '../../types/domain';

const POLICY_LABELS: Record<'once' | 'timed' | 'expiry', string> = {
  once: 'View once',
  timed: 'Timed view',
  expiry: 'Expires automatically',
};

export function WhisperMessageCard({
  message,
  isMine,
  callerUid,
}: {
  message: Message;
  isMine: boolean;
  callerUid: string;
}) {
  const [opening, setOpening] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [viewerOpen, setViewerOpen] = useState(false);
  const [payload, setPayload] = useState<WhisperOpenPayload | null>(null);
  const [remainingSec, setRemainingSec] = useState<number | null>(null);
  const [consumedLocal, setConsumedLocal] = useState(false);

  const policy = message.whisperPolicy ?? 'once';
  const openedBy = Array.isArray(message.whisperOpenedByUids) ? message.whisperOpenedByUids : [];
  const alreadyOpenedByMe = !isMine && (consumedLocal || openedBy.includes(callerUid));
  const unavailable = message.deleted || (policy !== 'expiry' && alreadyOpenedByMe && !viewerOpen);

  useEffect(() => {
    if (!viewerOpen || remainingSec === null) return;
    if (remainingSec <= 0) {
      handleCloseViewer();
      return;
    }
    const id = window.setTimeout(() => {
      setRemainingSec((prev) => (prev !== null ? prev - 1 : null));
    }, 1000);
    return () => window.clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [viewerOpen, remainingSec]);

  const handleOpen = async () => {
    if (opening || unavailable) return;
    setError(null);
    setOpening(true);
    try {
      const result = await openWhisperMessage({
        conversationId: message.conversationId,
        messageId: message.id,
      });
      setPayload(result);
      if (result.policy === 'timed' && typeof result.viewSeconds === 'number') {
        setRemainingSec(result.viewSeconds);
      } else if (result.policy === 'expiry' && typeof result.remainingSeconds === 'number') {
        setRemainingSec(result.remainingSeconds);
      } else {
        setRemainingSec(null);
      }
      if (!result.isSender && result.policy === 'once') {
        setConsumedLocal(true);
      }
      setViewerOpen(true);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to open this Whisper message.';
      setError(msg);
      if (msg.toLowerCase().includes('expired') || msg.toLowerCase().includes('cleared') || msg.toLowerCase().includes('already')) {
        setConsumedLocal(true);
      }
    } finally {
      setOpening(false);
    }
  };

  const handleCloseViewer = () => {
    const wasTimedRecipient = Boolean(payload && !payload.isSender && payload.policy === 'timed');
    setViewerOpen(false);
    setPayload(null);
    setRemainingSec(null);
    if (wasTimedRecipient) {
      setConsumedLocal(true);
      void cleanupWhisperMessages({
        conversationId: message.conversationId,
        messageId: message.id,
      }).catch(() => undefined);
    }
  };

  if (unavailable) {
    return (
      <div
        className={cn(
          'flex items-center gap-2 px-3 py-2 rounded-[var(--riven-radius-md)] border text-xs',
          isMine
            ? 'border-white/20 bg-black/15 text-white/80'
            : 'border-[var(--riven-border)] bg-[var(--riven-bg-subtle)] text-[var(--riven-text-muted)]'
        )}
      >
        <EyeOff className="size-3.5 shrink-0" />
        <span>Whisper opened and expired</span>
      </div>
    );
  }

  return (
    <>
      <button
        type="button"
        onClick={() => void handleOpen()}
        disabled={opening}
        className={cn(
          'w-full min-w-[210px] text-left flex items-center gap-2.5 px-3 py-2.5 rounded-[var(--riven-radius-md)] border transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--riven-accent)] disabled:opacity-60',
          isMine
            ? 'border-white/30 bg-black/20 hover:bg-black/25 text-white'
            : 'border-[var(--riven-accent)]/40 bg-[var(--riven-accent-soft)] hover:opacity-90 text-[var(--riven-text-primary)]'
        )}
      >
        <span
          className={cn(
            'size-8 rounded-full inline-flex items-center justify-center shrink-0',
            isMine ? 'bg-white/20 text-white' : 'bg-[var(--riven-accent)] text-[var(--riven-accent-ink)]'
          )}
        >
          <Lock className="size-3.5" />
        </span>
        <span className="flex flex-col min-w-0 flex-1">
          <span className="text-xs font-semibold truncate">
            {opening ? 'Opening Whisper...' : isMine ? 'Whisper sent' : 'Tap to open Whisper'}
          </span>
          <span className="text-[11px] opacity-80 inline-flex items-center gap-1">
            <Timer className="size-3" />
            <span>
              {POLICY_LABELS[policy]}
              {policy === 'timed' && message.whisperViewSeconds ? ` · ${message.whisperViewSeconds}s` : ''}
            </span>
          </span>
        </span>
        <Eye className="size-4 opacity-80 shrink-0" />
      </button>
      {error && <p className="text-[11px] text-[var(--riven-danger)]">{error}</p>}

      <Dialog
        open={viewerOpen}
        onClose={handleCloseViewer}
        title="Whisper message"
      >
        <div className="flex flex-col gap-4 select-none">
          <div className="flex items-center justify-between gap-2 text-xs text-[var(--riven-text-secondary)]">
            <span className="inline-flex items-center gap-1.5 font-medium">
              <Lock className="size-3.5 text-[var(--riven-accent)]" />
              {payload ? POLICY_LABELS[payload.policy] : 'Temporary view'}
            </span>
            {remainingSec !== null && (
              <span className="inline-flex items-center gap-1 font-mono font-semibold text-[var(--riven-danger)] tabular-nums">
                <Timer className="size-3.5" />
                {remainingSec}s
              </span>
            )}
          </div>

          {payload?.attachment?.downloadUrl && (
            <div className="rounded-[var(--riven-radius-md)] overflow-hidden border border-[var(--riven-border)] bg-black/80">
              <img
                src={payload.attachment.downloadUrl}
                alt="Whisper attachment"
                draggable={false}
                onContextMenu={(e) => e.preventDefault()}
                className="w-full max-h-[360px] object-contain"
              />
            </div>
          )}

          {payload?.text && (
            <div className="p-3.5 rounded-[var(--riven-radius-md)] bg-[var(--riven-bg-subtle)] border border-[var(--riven-border)]">
              <p className="text-sm text-[var(--riven-text-primary)] whitespace-pre-wrap leading-relaxed">
                {payload.text}
              </p>
            </div>
          )}

          <div className="flex items-start gap-2 text-[11px] text-[var(--riven-text-muted)]">
            <ShieldAlert className="size-3.5 shrink-0 mt-0.5" />
            <span>
              RIVEN clears this message after viewing, but cannot prevent screenshots, screen recordings, or photos of your screen.
            </span>
          </div>

          <button
            type="button"
            onClick={handleCloseViewer}
            className="w-full min-h-[42px] rounded-[var(--riven-radius-md)] bg-[var(--riven-accent)] text-[var(--riven-accent-ink)] text-sm font-medium inline-flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <X className="size-4" />
            <span>Close now</span>
          </button>
        </div>
      </Dialog>
    </>
  );
}
