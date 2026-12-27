import type { HTMLAttributes } from 'react';
import { cn } from '../../lib/utilities/cn';

export interface SurfaceProps extends HTMLAttributes<HTMLDivElement> {
  padding?: 'none' | 'sm' | 'md' | 'lg';
  subtle?: boolean;
}

const PADDING_MAP = {
  none: '',
  sm: 'p-4',
  md: 'p-5 sm:p-6',
  lg: 'p-6 sm:p-8',
};

export function Surface({
  padding = 'md',
  subtle = false,
  className,
  children,
  ...props
}: SurfaceProps) {
  return (
    <div
      className={cn(
        'rounded-[var(--riven-radius-lg)] border border-[var(--riven-border-hairline)] sm:border-[var(--riven-border)]/80',
        subtle
          ? 'bg-[var(--riven-bg-subtle)]'
          : 'bg-[var(--riven-bg-surface)] shadow-[var(--riven-shadow-sm)]',
        PADDING_MAP[padding],
        className
      )}
      {...props}
    >
      {children}
    </div>
  );
}
