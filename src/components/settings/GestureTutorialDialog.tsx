import { useEffect, useRef, useState } from 'react';
import { CheckCircle2, Hand, Pause, Play, Reply, Sparkles } from 'lucide-react';
import { useGestures } from '../../app/providers/GestureProvider';
import { GestureReactionPad } from '../gestures/GestureReactionPad';
import { Button } from '../ui/Button';
import { Dialog } from '../ui/Dialog';
import { cn } from '../../lib/utilities/cn';

interface GestureTutorialDialogProps {
  open: boolean;
  onClose: () => void;
}

export function GestureTutorialDialog({ open, onClose }: GestureTutorialDialogProps) {
  const { prefs, thresholds, shouldAnimate, haptic } = useGestures();

  // Step 1: Swipe card playground
  const [swipeX, setSwipeX] = useState(0);
  const [swipeDone, setSwipeDone] = useState(false);
  const swipeStartRef = useRef<number | null>(null);

  // Step 2: Double-tap playground
  const [doubleTapDone, setDoubleTapDone] = useState(false);
  const [reactedEmoji, setReactedEmoji] = useState<string | null>(null);
  const lastTapRef = useRef(0);

  // Step 3: Hold-to-pause playground
  const [progress, setProgress] = useState(0);
  const [holding, setHolding] = useState(false);
  const [holdDone, setHoldDone] = useState(false);

  // Step 4: Stroke pad playground
  const [strokeDone, setStrokeDone] = useState(false);
  const [strokeLabel, setStrokeLabel] = useState('');

  useEffect(() => {
    if (!open || holding) return;
    const timer = window.setInterval(() => {
      setProgress((p) => (p >= 100 ? 0 : p + 2));
    }, 90);
    return () => window.clearInterval(timer);
  }, [holding, open]);

  const resetProgress = () => {
    setSwipeDone(false);
    setDoubleTapDone(false);
    setReactedEmoji(null);
    setHoldDone(false);
    setStrokeDone(false);
    setStrokeLabel('');
    setProgress(0);
  };

  const completedCount = [swipeDone, doubleTapDone, holdDone, strokeDone].filter(Boolean).length;

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Interactive Gesture Tutorial"
      description={`Try each gesture below in a live sandbox (${completedCount}/4 completed). Every gesture also has a tap or button alternative.`}
    >
      <div className="flex flex-col gap-4 max-h-[70vh] overflow-y-auto pr-0.5">
        {/* 1. Swipe to reply */}
        <section className="rounded-xl border border-[var(--riven-border)] bg-[var(--riven-bg-subtle)] p-3.5 flex flex-col gap-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-semibold text-[var(--riven-text-primary)]">
              <Reply className="size-4 text-[var(--riven-accent)]" />
              <span>1. Swipe right to reply</span>
            </div>
            {swipeDone && <CheckCircle2 className="size-4 text-emerald-500" />}
          </div>
          <p className="text-[11px] text-[var(--riven-text-muted)]">
            Drag the sample message right to reveal Reply and focus the composer.
          </p>
          <div className="relative overflow-hidden rounded-lg bg-[var(--riven-bg-canvas)] p-2">
            <div
              className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[var(--riven-accent)]"
              style={{ opacity: Math.min(1, swipeX / 50) }}
              aria-hidden="true"
            >
              <Reply className="size-4" />
            </div>
            <div
              onPointerDown={(e) => {
                e.currentTarget.setPointerCapture(e.pointerId);
                swipeStartRef.current = e.clientX;
              }}
              onPointerMove={(e) => {
                if (swipeStartRef.current === null) return;
                const dx = Math.max(0, Math.min(90, e.clientX - swipeStartRef.current));
                setSwipeX(dx);
              }}
              onPointerUp={() => {
                if (swipeX >= 48) {
                  setSwipeDone(true);
                  haptic('success');
                }
                swipeStartRef.current = null;
                setSwipeX(0);
              }}
              onPointerCancel={() => {
                swipeStartRef.current = null;
                setSwipeX(0);
              }}
              style={{
                transform: `translateX(${swipeX}px)`,
                transition:
                  swipeStartRef.current !== null || !shouldAnimate ? 'none' : 'transform 180ms ease',
              }}
              className="relative touch-none select-none cursor-grab rounded-xl border border-[var(--riven-border)] bg-[var(--riven-bg-surface)] px-3 py-2 text-xs text-[var(--riven-text-primary)] shadow-xs"
            >
              &ldquo;Meet at the studio at 3 PM?&rdquo;
            </div>
          </div>
          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => {
                setSwipeDone(true);
                haptic('light');
              }}
              className="text-[11px] font-medium text-[var(--riven-accent)] hover:underline cursor-pointer"
            >
              Or tap to test Reply
            </button>
          </div>
        </section>

        {/* 2. Double-tap quick reaction */}
        <section className="rounded-xl border border-[var(--riven-border)] bg-[var(--riven-bg-subtle)] p-3.5 flex flex-col gap-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-semibold text-[var(--riven-text-primary)]">
              <Hand className="size-4 text-[var(--riven-accent)]" />
              <span>2. Double-tap to react</span>
            </div>
            {doubleTapDone && <CheckCircle2 className="size-4 text-emerald-500" />}
          </div>
          <p className="text-[11px] text-[var(--riven-text-muted)]">
            Double-tap the bubble below to toggle your quick reaction ({prefs.quickReactionEmoji}).
          </p>
          <button
            type="button"
            onClick={() => {
              const now = Date.now();
              if (now - lastTapRef.current <= thresholds.doubleTapMs + 60) {
                lastTapRef.current = 0;
                const next = reactedEmoji ? null : prefs.quickReactionEmoji;
                setReactedEmoji(next);
                setDoubleTapDone(true);
                haptic('success');
              } else {
                lastTapRef.current = now;
              }
            }}
            className="relative w-full rounded-xl border border-[var(--riven-border)] bg-[var(--riven-bg-surface)] px-3.5 py-2.5 text-left text-xs text-[var(--riven-text-primary)] cursor-pointer select-none"
          >
            <span>&ldquo;Just shared the final launch notes!&rdquo;</span>
            {reactedEmoji && (
              <span className="ml-2 inline-flex items-center rounded-full border border-[var(--riven-accent)] bg-[var(--riven-accent-soft)] px-1.5 py-0.5 text-[11px]">
                {reactedEmoji} 1
              </span>
            )}
          </button>
        </section>

        {/* 3. Hold to pause Moment */}
        <section className="rounded-xl border border-[var(--riven-border)] bg-[var(--riven-bg-subtle)] p-3.5 flex flex-col gap-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-semibold text-[var(--riven-text-primary)]">
              {holding ? (
                <Pause className="size-4 text-[var(--riven-accent)]" />
              ) : (
                <Play className="size-4 text-[var(--riven-accent)]" />
              )}
              <span>3. Hold to pause Moments</span>
            </div>
            {holdDone && <CheckCircle2 className="size-4 text-emerald-500" />}
          </div>
          <p className="text-[11px] text-[var(--riven-text-muted)]">
            Press and hold the progress bar to freeze playback; release to resume.
          </p>
          <div
            onPointerDown={() => {
              setHolding(true);
              setHoldDone(true);
              haptic('light');
            }}
            onPointerUp={() => setHolding(false)}
            onPointerLeave={() => setHolding(false)}
            onPointerCancel={() => setHolding(false)}
            className="rounded-xl border border-[var(--riven-border)] bg-[var(--riven-bg-surface)] p-3 cursor-pointer select-none"
          >
            <div className="h-2 w-full overflow-hidden rounded-full bg-[var(--riven-bg-subtle)]">
              <div
                className={cn(
                  'h-full bg-[var(--riven-accent)]',
                  !holding && 'transition-[width] duration-75'
                )}
                style={{ width: `${progress}%` }}
              />
            </div>
            <p className="mt-2 text-[11px] text-[var(--riven-text-secondary)]">
              {holding ? 'Paused — release to resume' : 'Press and hold here'}
            </p>
          </div>
        </section>

        {/* 4. Draw a reaction stroke */}
        <section className="rounded-xl border border-[var(--riven-border)] bg-[var(--riven-bg-subtle)] p-3.5 flex flex-col gap-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-semibold text-[var(--riven-text-primary)]">
              <Sparkles className="size-4 text-[var(--riven-accent)]" />
              <span>4. Draw a reaction (no camera)</span>
            </div>
            {strokeDone && <CheckCircle2 className="size-4 text-emerald-500" />}
          </div>
          <GestureReactionPad
            compact
            onSelectEmoji={(emoji) => {
              setStrokeDone(true);
              setStrokeLabel(`Sent ${emoji}`);
              haptic('success');
            }}
            onRequestPicker={() => {
              setStrokeDone(true);
              setStrokeLabel('Opened reaction picker');
              haptic('light');
            }}
          />
          {strokeLabel && (
            <p className="text-[11px] font-medium text-[var(--riven-accent)]">{strokeLabel}</p>
          )}
        </section>

        <div className="flex items-center justify-between gap-2 pt-2 border-t border-[var(--riven-border)]">
          <Button type="button" variant="ghost" size="sm" onClick={resetProgress}>
            Reset sandbox
          </Button>
          <Button type="button" variant="primary" size="sm" onClick={onClose}>
            Done
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
