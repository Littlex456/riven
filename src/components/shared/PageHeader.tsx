import type { ReactNode } from 'react';

export interface PageHeaderProps {
  title: string;
  subtitle?: string;
  action?: ReactNode;
}

export function PageHeader({ title, subtitle, action }: PageHeaderProps) {
  return (
    <header className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 sm:gap-4 pb-4 sm:pb-5 border-b border-[var(--riven-border-hairline)] sm:border-[var(--riven-border)]/80">
      <div className="min-w-0">
        <h1 className="hidden lg:block text-2xl font-bold tracking-tight text-[var(--riven-text-primary)]">
          {title}
        </h1>
        {subtitle && (
          <p className="lg:mt-1 text-xs sm:text-sm text-[var(--riven-text-secondary)] max-w-2xl leading-relaxed">
            {subtitle}
          </p>
        )}
      </div>
      {action && <div className="flex items-center gap-2 shrink-0">{action}</div>}
    </header>
  );
}
