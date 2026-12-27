import { useCallback, useEffect, useRef } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';

export interface UseLongPressOptions {
  enabled: boolean;
  delayMs?: number;
  moveSlopPx?: number;
  onLongPress: (coords: { clientX: number; clientY: number }) => void;
}

export function useLongPress({
  enabled,
  delayMs = 460,
  moveSlopPx = 10,
  onLongPress,
}: UseLongPressOptions) {
  const timerRef = useRef<number | null>(null);
  const startRef = useRef<{ x: number; y: number } | null>(null);
  const firedRef = useRef(false);

  const cancel = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    startRef.current = null;
  }, []);

  useEffect(() => cancel, [cancel]);

  const onPointerDown = useCallback(
    (e: ReactPointerEvent<HTMLElement>) => {
      if (!enabled) return;
      // Only primary button for mouse; allow touch/pen
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      firedRef.current = false;
      const clientX = e.clientX;
      const clientY = e.clientY;
      startRef.current = { x: clientX, y: clientY };
      cancel();
      startRef.current = { x: clientX, y: clientY };
      timerRef.current = window.setTimeout(() => {
        timerRef.current = null;
        firedRef.current = true;
        onLongPress({ clientX, clientY });
      }, delayMs);
    },
    [cancel, delayMs, enabled, onLongPress]
  );

  const onPointerMove = useCallback(
    (e: ReactPointerEvent<HTMLElement>) => {
      if (!startRef.current) return;
      const dist = Math.hypot(e.clientX - startRef.current.x, e.clientY - startRef.current.y);
      if (dist > moveSlopPx) {
        cancel();
      }
    },
    [cancel, moveSlopPx]
  );

  const consumeFired = useCallback(() => {
    const wasFired = firedRef.current;
    firedRef.current = false;
    return wasFired;
  }, []);

  return {
    cancel,
    consumeFired,
    handlers: {
      onPointerDown,
      onPointerMove,
      onPointerUp: cancel,
      onPointerCancel: cancel,
      onPointerLeave: cancel,
    },
  };
}
