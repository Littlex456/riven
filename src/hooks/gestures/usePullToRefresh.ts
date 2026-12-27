import { useCallback, useRef, useState } from 'react';
import type { TouchEvent as ReactTouchEvent } from 'react';

export interface UsePullToRefreshOptions {
  enabled: boolean;
  thresholdPx?: number;
  onRefresh: () => Promise<unknown> | void;
  onThresholdCrossed?: () => void;
}

export function usePullToRefresh({
  enabled,
  thresholdPx = 68,
  onRefresh,
  onThresholdCrossed,
}: UsePullToRefreshOptions) {
  const [pullDistance, setPullDistance] = useState(0);
  const [refreshing, setRefreshing] = useState(false);

  const startYRef = useRef<number | null>(null);
  const startXRef = useRef<number | null>(null);
  const pullingRef = useRef(false);
  const crossedRef = useRef(false);
  const refreshingRef = useRef(false);

  const reset = useCallback(() => {
    startYRef.current = null;
    startXRef.current = null;
    pullingRef.current = false;
    crossedRef.current = false;
    setPullDistance(0);
  }, []);

  const onTouchStart = useCallback(
    (e: ReactTouchEvent<HTMLElement>) => {
      if (!enabled || refreshingRef.current || e.touches.length !== 1) return;
      const target = e.currentTarget;
      const scrollTop =
        target.scrollTop || (typeof window !== 'undefined' ? window.scrollY : 0);
      if (scrollTop > 2) return;
      const touch = e.touches[0];
      startYRef.current = touch.clientY;
      startXRef.current = touch.clientX;
      pullingRef.current = true;
      crossedRef.current = false;
    },
    [enabled]
  );

  const onTouchMove = useCallback(
    (e: ReactTouchEvent<HTMLElement>) => {
      if (!enabled || !pullingRef.current || refreshingRef.current) return;
      if (startYRef.current === null || startXRef.current === null || e.touches.length !== 1) {
        return;
      }
      const touch = e.touches[0];
      const dy = touch.clientY - startYRef.current;
      const dx = touch.clientX - startXRef.current;

      // Cancel if horizontal movement dominates or pulling upwards
      if (dy < 0 || Math.abs(dx) > Math.abs(dy) * 1.1) {
        if (dy < -8 || Math.abs(dx) > 14) {
          reset();
        }
        return;
      }

      const target = e.currentTarget;
      const scrollTop =
        target.scrollTop || (typeof window !== 'undefined' ? window.scrollY : 0);
      if (scrollTop > 2) {
        reset();
        return;
      }

      // Rubber-band resistance
      const damped = Math.min(thresholdPx * 1.55, dy * 0.55);
      setPullDistance(damped);

      if (damped >= thresholdPx && !crossedRef.current) {
        crossedRef.current = true;
        onThresholdCrossed?.();
      } else if (damped < thresholdPx && crossedRef.current) {
        crossedRef.current = false;
      }
    },
    [enabled, onThresholdCrossed, reset, thresholdPx]
  );

  const onTouchEnd = useCallback(async () => {
    if (!pullingRef.current) return;
    const shouldRefresh = crossedRef.current && enabled && !refreshingRef.current;
    reset();
    if (!shouldRefresh) return;

    refreshingRef.current = true;
    setRefreshing(true);
    try {
      await onRefresh();
    } finally {
      window.setTimeout(() => {
        refreshingRef.current = false;
        setRefreshing(false);
      }, 280);
    }
  }, [enabled, onRefresh, reset]);

  const progress = Math.min(1, pullDistance / Math.max(1, thresholdPx));

  return {
    pullDistance,
    progress,
    refreshing,
    readyToRefresh: pullDistance >= thresholdPx,
    handlers: {
      onTouchStart,
      onTouchMove,
      onTouchEnd,
      onTouchCancel: reset,
    },
  };
}
