import { useRef, useState } from 'react';
import { SmilePlus } from 'lucide-react';
import { realtimeManager } from '../../services/realtimeService';
import { cn } from '../../lib/utilities/cn';

const PRESET_EMOJIS = ['❤️', '👍', '😂', '🎉', '😮', '😢', '🔥'];

export function LiveReactionPicker({
  scope,
  targetId,
  disabled = false,
  cooldownMs = 0,
  surface = 'light',
  placement = 'top',
  onError,
  onSent,
  className = '',
}: {
  scope: 'conversation' | 'call' | 'live_room';
  targetId: string;
  disabled?: boolean;
  cooldownMs?: number;
  surface?: 'light' | 'dark';
  placement?: 'top' | 'bottom';
  onError?: (message: string) => void;
  onSent?: (emoji: string) => void;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const [customEmoji, setCustomEmoji] = useState('');
  const [sending, setSending] = useState(false);
  const [coolingDown, setCoolingDown] = useState(false);
  const cooldownTimerRef = useRef<number | null>(null);

  const sendEmoji = async (emoji: string) => {
    const clean = emoji.trim();
    if (!clean || disabled || sending || coolingDown || !targetId) return;
    setSending(true);
    try {
      await realtimeManager.sendLiveReaction(scope, targetId, clean);
      setCustomEmoji('');
      setOpen(false);
      onSent?.(clean);

      const waitMs = Math.max(400, cooldownMs);
      setCoolingDown(true);
      if (cooldownTimerRef.current !== null) {
        window.clearTimeout(cooldownTimerRef.current);
      }
      cooldownTimerRef.current = window.setTimeout(() => {
        setCoolingDown(false);
      }, waitMs);
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Unable to send reaction right now.';
      onError?.(msg);
    } finally {
      setSending(false);
    }
  };

  const buttonSurface =
    surface === 'dark'
      ? 'bg-white/10 hover:bg-white/20 text-white border border-white/15'
      : 'bg-[var(--riven-bg-subtle)] hover:bg-[var(--riven-bg-surface)] text-[var(--riven-text-secondary)] hover:text-[var(--riven-text-primary)] border border-[var(--riven-border)]';

  const popoverSurface =
    surface === 'dark'
      ? 'bg-[#171d1a]/95 border-white/15 text-white'
      : 'bg-[var(--riven-bg-surface)] border-[var(--riven-border-strong)] text-[var(--riven-text-primary)]';

  return (
    <div className={cn('relative inline-flex', className)}>
      <button
        type="button"
        disabled={disabled}
        onClick={() => setOpen((prev) => !prev)}
        aria-expanded={open}
        aria-label={disabled ? 'Reactions are turned off' : 'Send a live reaction'}
        title={disabled ? 'Reactions are turned off' : 'Send a live reaction'}
        className={cn(
          'size-9 sm:size-10 rounded-full inline-flex items-center justify-center transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed shrink-0',
          buttonSurface
        )}
      >
        <SmilePlus className="size-4" />
      </button>

      {open && !disabled && (
        <div
          role="dialog"
          aria-label="Live reaction picker"
          className={cn(
            'absolute z-50 right-0 rounded-2xl border backdrop-blur-md shadow-lg p-2.5 flex flex-col gap-2 min-w-[232px]',
            placement === 'top' ? 'bottom-full mb-2' : 'top-full mt-2',
            popoverSurface
          )}
        >
          <div className="flex items-center justify-between gap-1">
            {PRESET_EMOJIS.map((emoji) => (
              <button
                key={emoji}
                type="button"
                disabled={sending || coolingDown}
                onClick={() => void sendEmoji(emoji)}
                aria-label={`React with ${emoji}`}
                className="size-8 rounded-full inline-flex items-center justify-center text-lg hover:bg-black/10 dark:hover:bg-white/10 transition-transform hover:scale-110 active:scale-95 disabled:opacity-40 cursor-pointer"
              >
                {emoji}
              </button>
            ))}
          </div>

          <form
            className="flex items-center gap-1.5 pt-1 border-t border-current/10"
            onSubmit={(e) => {
              e.preventDefault();
              void sendEmoji(customEmoji);
            }}
          >
            <input
              type="text"
              value={customEmoji}
              onChange={(e) => setCustomEmoji(e.target.value)}
              placeholder="Custom emoji..."
              maxLength={8}
              aria-label="Custom reaction emoji"
              className={cn(
                'flex-1 min-w-0 px-2.5 py-1.5 rounded-lg text-xs border outline-none',
                surface === 'dark'
                  ? 'bg-black/30 border-white/15 text-white placeholder:text-white/50'
                  : 'bg-[var(--riven-bg-subtle)] border-[var(--riven-border)] text-[var(--riven-text-primary)] placeholder:text-[var(--riven-text-muted)]'
              )}
            />
            <button
              type="submit"
              disabled={!customEmoji.trim() || sending || coolingDown}
              className="px-2.5 py-1.5 rounded-lg text-xs font-medium bg-[var(--riven-accent)] text-[var(--riven-accent-ink)] disabled:opacity-45 cursor-pointer"
            >
              Send
            </button>
          </form>
          {coolingDown && (
            <p className="text-[10px] text-center opacity-70">Cooling down briefly...</p>
          )}
        </div>
      )}
    </div>
  );
}
