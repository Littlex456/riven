import { useEffect, useRef, useState } from 'react';

export interface VisualViewportMetrics {
  height: number;
  offsetTop: number;
  keyboardOpen: boolean;
}

const KEYBOARD_THRESHOLD_PX = 120;

export function useVisualViewport(active: boolean): VisualViewportMetrics | null {
  const [metrics, setMetrics] = useState<VisualViewportMetrics | null>(null);
  const maxHeightRef = useRef<{ width: number; height: number }>({ width: 0, height: 0 });

  useEffect(() => {
    if (!active || typeof window === 'undefined') {
      setMetrics(null);
      return;
    }

    const html = document.documentElement;
    const body = document.body;
    const prevHtmlOverflow = html.style.overflow;
    const prevBodyOverflow = body.style.overflow;
    const prevHtmlOverscroll = html.style.overscrollBehavior;
    const prevBodyOverscroll = body.style.overscrollBehavior;

    // Lock document scrolling behind an active mobile chat thread so the composer cannot drift
    html.style.overflow = 'hidden';
    body.style.overflow = 'hidden';
    html.style.overscrollBehavior = 'none';
    body.style.overscrollBehavior = 'none';

    const vv = window.visualViewport;
    let rafId: number | null = null;

    const read = () => {
      rafId = null;
      const width = vv?.width ?? window.innerWidth;
      const height = Math.round(vv?.height ?? window.innerHeight);
      const offsetTop = Math.round(vv?.offsetTop ?? 0);

      // Reset baseline height when viewport width changes (e.g. device rotation)
      if (Math.abs(width - maxHeightRef.current.width) > 40) {
        maxHeightRef.current = { width, height: Math.max(height, window.innerHeight) };
      } else if (height > maxHeightRef.current.height) {
        maxHeightRef.current.height = height;
      }

      const baseline = Math.max(maxHeightRef.current.height, window.innerHeight);
      const keyboardOpen = baseline - height > KEYBOARD_THRESHOLD_PX;

      setMetrics((prev) => {
        if (
          prev &&
          prev.height === height &&
          prev.offsetTop === offsetTop &&
          prev.keyboardOpen === keyboardOpen
        ) {
          return prev;
        }
        return { height, offsetTop, keyboardOpen };
      });
    };

    const scheduleRead = () => {
      if (rafId !== null) return;
      rafId = window.requestAnimationFrame(read);
    };

    // Initialize baseline from full window height before keyboard opens
    maxHeightRef.current = {
      width: vv?.width ?? window.innerWidth,
      height: Math.max(vv?.height ?? 0, window.innerHeight),
    };
    read();

    vv?.addEventListener('resize', scheduleRead);
    vv?.addEventListener('scroll', scheduleRead);
    window.addEventListener('resize', scheduleRead);
    window.addEventListener('orientationchange', scheduleRead);

    return () => {
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      vv?.removeEventListener('resize', scheduleRead);
      vv?.removeEventListener('scroll', scheduleRead);
      window.removeEventListener('resize', scheduleRead);
      window.removeEventListener('orientationchange', scheduleRead);
      html.style.overflow = prevHtmlOverflow;
      body.style.overflow = prevBodyOverflow;
      html.style.overscrollBehavior = prevHtmlOverscroll;
      body.style.overscrollBehavior = prevBodyOverscroll;
    };
  }, [active]);

  return metrics;
}
