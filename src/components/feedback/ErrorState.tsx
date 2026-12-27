import { AlertCircle } from 'lucide-react';
import { Button } from '../ui/Button';

export interface ErrorStateProps {
  title?: string;
  message: string;
  onRetry?: () => void;
  retryLabel?: string;
}

export function ErrorState({
  title = 'Unable to complete request',
  message,
  onRetry,
  retryLabel = 'Try again',
}: ErrorStateProps) {
  return (
    <div
      role="alert"
      className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-4 rounded-[var(--riven-radius-lg)] border border-[var(--riven-danger)]/30 bg-[var(--riven-danger-soft)]"
    >
      <div className="flex items-start gap-3">
        <AlertCircle className="size-5 text-[var(--riven-danger)] shrink-0 mt-0.5" aria-hidden="true" />
        <div>
          <p className="text-sm font-semibold text-[var(--riven-text-primary)]">{title}</p>
          <p className="mt-0.5 text-xs text-[var(--riven-text-secondary)] leading-relaxed">{message}</p>
        </div>
      </div>
      {onRetry && (
        <Button variant="secondary" size="sm" onClick={onRetry}>
          {retryLabel}
        </Button>
      )}
    </div>
  );
}
