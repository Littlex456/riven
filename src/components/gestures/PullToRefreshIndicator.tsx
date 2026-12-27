import { ArrowDown, Loader2, RefreshCw } from 'lucide-react';

interface PullToRefreshIndicatorProps {
  pullDistance: number;
  progress: number;
  refreshing: boolean;
  ready: boolean;
}

export function PullToRefreshIndicator({
  pullDistance,
  progress,
  refreshing,
  ready,
}: PullToRefreshIndicatorProps) {
  const visible = refreshing || pullDistance > 6;
  if (!visible) return null;

  const height = refreshing ? 48 : Math.min(64, Math.max(0, pullDistance));

  return (
    <div
      className="flex w-full items-center justify-center overflow-hidden transition-[height,opacity] duration-150 select-none"
      style={{ height, opacity: refreshing ? 1 : Math.min(1, progress * 1.15) }}
      aria-live="polite"
      role="status"
    >
      <div className="flex items-center gap-2 rounded-full border border-slate-200 bg-white/95 px-3 py-1 text-xs font-medium text-slate-700 shadow-sm dark:border-slate-700 dark:bg-slate-900/95 dark:text-slate-200">
        {refreshing ? (
          <>
            <Loader2 className="h-3.5 w-3.5 animate-spin text-teal-600 dark:text-teal-400" />
            <span>Refreshing...</span>
          </>
        ) : ready ? (
          <>
            <RefreshCw className="h-3.5 w-3.5 text-teal-600 dark:text-teal-400" />
            <span>Release to refresh</span>
          </>
        ) : (
          <>
            <ArrowDown
              className="h-3.5 w-3.5 text-slate-500 transition-transform"
              style={{ transform: `rotate(${Math.round(progress * 180)}deg)` }}
            />
            <span>Pull to refresh</span>
          </>
        )}
      </div>
    </div>
  );
}
