import { useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { Eye, EyeOff, Sparkles } from 'lucide-react';
import { cn } from '../../lib/utilities/cn';
import { openRevealMessage } from '../../services/messagingService';
import type { Message } from '../../types/domain';

export function RevealMessageCard({
  message,
  isMine,
  callerUid,
}: {
  message: Message;
  isMine: boolean;
  callerUid: string;
}) {
  const prefersReduced = useReducedMotion();
  const [revealed, setRevealed] = useState(false);
  const [revealedText, setRevealedText] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const revealOnce = Boolean(message.revealOnce);
  const openedBy = Array.isArray(message.revealOpenedByUids) ? message.revealOpenedByUids : [];
  const lockedOut = !isMine && revealOnce && openedBy.includes(callerUid) && !revealed;

  const handleToggleReveal = async () => {
    if (revealed && !revealOnce) {
      setRevealed(false);
      return;
    }
    if (lockedOut || loading) return;

    setError(null);
    if (revealedText !== null && !revealOnce) {
      setRevealed(true);
      return;
    }

    setLoading(true);
    try {
      const res = await openRevealMessage({
        conversationId: message.conversationId,
        messageId: message.id,
      });
      setRevealedText(res.text);
      setRevealed(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to reveal this message.');
    } finally {
      setLoading(false);
    }
  };

  if (lockedOut) {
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
        <span>One-time hidden message already revealed</span>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-1.5 min-w-[200px]">
      {revealed && revealedText !== null ? (
        <motion.div
          initial={prefersReduced ? { opacity: 1 } : { opacity: 0, filter: 'blur(6px)' }}
          animate={{ opacity: 1, filter: 'blur(0px)' }}
          transition={{ duration: prefersReduced ? 0 : 0.24, ease: [0.16, 1, 0.3, 1] }}
          className="flex flex-col gap-1.5"
        >
          <p className="whitespace-pre-wrap leading-relaxed">{revealedText}</p>
          {!revealOnce && (
            <button
              type="button"
              onClick={() => void handleToggleReveal()}
              className="self-start inline-flex items-center gap-1 text-[11px] opacity-75 hover:opacity-100 underline cursor-pointer"
            >
              <EyeOff className="size-3" />
              <span>Hide again</span>
            </button>
          )}
        </motion.div>
      ) : (
        <button
          type="button"
          onClick={() => void handleToggleReveal()}
          disabled={loading}
          aria-label="Reveal hidden message"
          className={cn(
            'w-full flex items-center gap-2.5 px-3 py-2.5 rounded-[var(--riven-radius-md)] border border-dashed text-left transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--riven-accent)] disabled:opacity-60',
            isMine
              ? 'border-white/40 bg-white/10 hover:bg-white/15 text-white'
              : 'border-[var(--riven-border-strong)] bg-[var(--riven-bg-subtle)] hover:bg-[var(--riven-bg-canvas)] text-[var(--riven-text-primary)]'
          )}
        >
          <span
            className={cn(
              'size-7 rounded-full inline-flex items-center justify-center shrink-0',
              isMine ? 'bg-white/20 text-white' : 'bg-[var(--riven-accent-soft)] text-[var(--riven-accent)]'
            )}
          >
            <Sparkles className="size-3.5" />
          </span>
          <span className="flex flex-col min-w-0 flex-1">
            <span className="text-xs font-semibold">
              {loading ? 'Revealing...' : 'Tap to reveal'}
            </span>
            <span className="text-[10px] opacity-75">
              {revealOnce ? 'Can be revealed once' : 'Hidden message'}
            </span>
          </span>
          <Eye className="size-3.5 opacity-80 shrink-0" />
        </button>
      )}
      {error && <p className="text-[11px] text-[var(--riven-danger)]">{error}</p>}
    </div>
  );
}
