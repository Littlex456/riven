import type { ReactNode } from 'react';

export interface EmptyStateProps {
  icon?: ReactNode;
  title: string;
  description: string;
  action?: ReactNode;
}

export function EmptyState({ icon, title, description, action }: EmptyStateProps) {
  return (
    <div className="flex flex-col items-center justify-center text-center py-12 px-6 rounded-[var(--riven-radius-xl)] border border-[var(--riven-border-hairline)] bg-[var(--riven-bg-surface)] shadow-[var(--riven-shadow-sm)]">
      {icon && (
        <div className="mb-3.5 inline-flex size-12 items-center justify-center rounded-full bg-[var(--riven-accent-soft)] text-[var(--riven-accent)]">
          {icon}
        </div>
      )}
      <h3 className="text-base font-semibold tracking-tight text-[var(--riven-text-primary)]">{title}</h3>
      <p className="mt-1.5 text-sm text-[var(--riven-text-secondary)] max-w-md leading-relaxed">
        {description}
      </p>
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}
