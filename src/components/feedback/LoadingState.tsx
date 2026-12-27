import { Loader2 } from 'lucide-react';

export interface LoadingStateProps {
  label?: string;
  variant?: 'skeleton' | 'spinner';
  rows?: number;
}

export function LoadingState({
  label = 'Loading workspace...',
  variant = 'skeleton',
  rows = 3,
}: LoadingStateProps) {
  if (variant === 'spinner') {
    return (
      <div
        role="status"
        aria-live="polite"
        className="flex flex-col items-center justify-center gap-3 py-12 px-4 text-center"
      >
        <Loader2 className="size-5 animate-spin text-[var(--riven-accent)]" aria-hidden="true" />
        <p className="text-sm text-[var(--riven-text-secondary)]">{label}</p>
      </div>
    );
  }

  return (
    <div role="status" aria-live="polite" className="flex flex-col gap-3 py-4">
      <span className="sr-only">{label}</span>
      {Array.from({ length: rows }).map((_, idx) => (
        <div
          key={idx}
          className="p-4 rounded-[var(--riven-radius-lg)] border border-[var(--riven-border-hairline)] bg-[var(--riven-bg-surface)] flex items-center gap-3.5"
        >
          <div className="size-11 rounded-full riven-skeleton shrink-0" />
          <div className="flex-1 min-w-0 flex flex-col gap-2">
            <div className="h-3.5 w-2/5 rounded-full riven-skeleton" />
            <div className="h-3 w-3/4 rounded-full riven-skeleton" />
          </div>
          <div className="h-3 w-12 rounded-full riven-skeleton shrink-0 hidden sm:block" />
        </div>
      ))}
    </div>
  );
}
