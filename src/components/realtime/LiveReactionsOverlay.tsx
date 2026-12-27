import { useEffect, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  realtimeManager,
  type LiveReactionEvent,
} from '../../services/realtimeService';

interface FloatingBurst {
  event: LiveReactionEvent;
  offsetX: number;
  durationSec: number;
}

const BURST_TTL_MS = 2600;
const MAX_VISIBLE_BURSTS = 18;

export function LiveReactionsOverlay({
  scope,
  targetId,
  className = '',
  align = 'right',
}: {
  scope: 'conversation' | 'call' | 'live_room';
  targetId: string;
  className?: string;
  align?: 'right' | 'center';
}) {
  const prefersReducedMotion = useReducedMotion();
  const [bursts, setBursts] = useState<FloatingBurst[]>([]);

  useEffect(() => {
    if (!targetId) return;
    const timers: number[] = [];

    const unsub = realtimeManager.subscribeLiveReactions((event) => {
      if (event.scope !== scope || event.targetId !== targetId) return;

      const offsetX = Math.floor(Math.random() * 52) - 26;
      const durationSec = 2.0 + Math.random() * 0.5;
      const burst: FloatingBurst = { event, offsetX, durationSec };

      setBursts((prev) => {
        const next = [...prev, burst];
        return next.length > MAX_VISIBLE_BURSTS
          ? next.slice(next.length - MAX_VISIBLE_BURSTS)
          : next;
      });

      const timer = window.setTimeout(() => {
        setBursts((prev) => prev.filter((item) => item.event.id !== event.id));
      }, BURST_TTL_MS);
      timers.push(timer);
    });

    return () => {
      unsub();
      for (const t of timers) window.clearTimeout(t);
    };
  }, [scope, targetId]);

  if (bursts.length === 0) return null;

  return (
    <div
      aria-live="polite"
      aria-atomic="false"
      className={`pointer-events-none select-none overflow-hidden ${className}`}
    >
      <div
        className={`relative h-full w-full flex flex-col justify-end ${
          align === 'center' ? 'items-center' : 'items-end'
        }`}
      >
        <AnimatePresence>
          {bursts.map(({ event, offsetX, durationSec }) =>
            prefersReducedMotion ? (
              <motion.div
                key={event.id}
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.25 }}
                className="mb-1.5 inline-flex items-center gap-1.5 rounded-full bg-black/65 backdrop-blur-sm px-2.5 py-1 text-white shadow-sm border border-white/10"
              >
                <span className="text-lg leading-none" role="img" aria-label={event.emoji}>
                  {event.emoji}
                </span>
                <span className="text-[11px] font-medium max-w-[96px] truncate">
                  {event.displayName}
                </span>
              </motion.div>
            ) : (
              <motion.div
                key={event.id}
                initial={{ opacity: 0, y: 12, x: offsetX, scale: 0.72 }}
                animate={{
                  opacity: [0, 1, 1, 0],
                  y: -175,
                  x: offsetX + (offsetX >= 0 ? 10 : -10),
                  scale: [0.72, 1.12, 1, 0.9],
                }}
                exit={{ opacity: 0 }}
                transition={{ duration: durationSec, ease: 'easeOut' }}
                className="absolute bottom-2 inline-flex flex-col items-center gap-0.5"
              >
                <span
                  className="text-3xl leading-none drop-shadow-[0_2px_6px_rgba(0,0,0,0.45)]"
                  role="img"
                  aria-label={`${event.displayName} reacted with ${event.emoji}`}
                >
                  {event.emoji}
                </span>
                <span className="text-[10px] font-medium text-white bg-black/55 backdrop-blur-xs px-1.5 py-0.5 rounded-full max-w-[88px] truncate">
                  {event.displayName}
                </span>
              </motion.div>
            )
          )}
        </AnimatePresence>
      </div>
    </div>
  );
}
