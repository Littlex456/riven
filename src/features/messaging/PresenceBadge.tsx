import { cn } from '../../lib/utilities/cn';
import type { EffectivePresenceStatus } from '../../types/domain';

export function getPresenceLabel(status: EffectivePresenceStatus): string {
  switch (status) {
    case 'online':
      return 'Online';
    case 'away':
      return 'Away';
    case 'dnd':
      return 'Do not disturb';
    default:
      return 'Offline';
  }
}

export function PresenceDot({
  status,
  className,
}: {
  status: EffectivePresenceStatus;
  className?: string;
}) {
  const colorClass =
    status === 'online'
      ? 'bg-emerald-500'
      : status === 'away'
        ? 'bg-amber-500'
        : status === 'dnd'
          ? 'bg-rose-500'
          : 'bg-zinc-400 dark:bg-zinc-600';

  return (
    <span
      title={getPresenceLabel(status)}
      aria-label={getPresenceLabel(status)}
      className={cn(
        'inline-block size-2.5 rounded-full ring-2 ring-[var(--riven-bg-surface)] shrink-0',
        colorClass,
        className
      )}
    />
  );
}
