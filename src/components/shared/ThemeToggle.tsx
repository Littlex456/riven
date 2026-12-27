import { Monitor, Moon, Sun } from 'lucide-react';
import { useTheme } from '../../app/providers/ThemeProvider';
import { cn } from '../../lib/utilities/cn';
import type { ThemePreference } from '../../types/domain';

const OPTIONS: Array<{ value: ThemePreference; label: string; icon: typeof Sun }> = [
  { value: 'light', label: 'Light', icon: Sun },
  { value: 'dark', label: 'Dark', icon: Moon },
  { value: 'system', label: 'System', icon: Monitor },
];

export interface ThemeToggleProps {
  compact?: boolean;
}

export function ThemeToggle({ compact = false }: ThemeToggleProps) {
  const { preference, setPreference } = useTheme();

  return (
    <div
      role="group"
      aria-label="Theme appearance"
      className="inline-flex items-center gap-1 p-1 rounded-[var(--riven-radius-md)] bg-[var(--riven-bg-subtle)] border border-[var(--riven-border)]"
    >
      {OPTIONS.map(({ value, label, icon: Icon }) => {
        const active = preference === value;
        return (
          <button
            key={value}
            type="button"
            onClick={() => setPreference(value)}
            aria-pressed={active}
            title={`${label} theme`}
            className={cn(
              'inline-flex items-center justify-center gap-1.5 min-h-[32px] px-2.5 py-1 rounded-[var(--riven-radius-sm)]',
              'text-xs font-medium whitespace-nowrap shrink-0 transition-colors duration-150 cursor-pointer',
              'focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--riven-accent)]',
              active
                ? 'bg-[var(--riven-bg-surface)] text-[var(--riven-text-primary)] shadow-[var(--riven-shadow-sm)]'
                : 'text-[var(--riven-text-muted)] hover:text-[var(--riven-text-primary)]'
            )}
          >
            <Icon className="size-3.5 shrink-0" aria-hidden="true" />
            {!compact && <span>{label}</span>}
          </button>
        );
      })}
    </div>
  );
}
