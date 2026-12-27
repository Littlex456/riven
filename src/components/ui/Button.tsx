import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { Loader2 } from 'lucide-react';
import { cn } from '../../lib/utilities/cn';

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger';
export type ButtonSize = 'sm' | 'md' | 'lg';

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
  leftIcon?: ReactNode;
  rightIcon?: ReactNode;
}

const VARIANT_CLASSES: Record<ButtonVariant, string> = {
  primary:
    'bg-[var(--riven-accent)] text-[var(--riven-accent-ink)] hover:bg-[var(--riven-accent-hover)] border border-white/10 shadow-[0_1px_2px_rgba(0,0,0,0.08)] hover:shadow-[0_4px_12px_rgba(15,107,92,0.18)]',
  secondary:
    'bg-[var(--riven-bg-surface)] text-[var(--riven-text-primary)] border border-[var(--riven-border)] hover:bg-[var(--riven-bg-subtle)] hover:border-[var(--riven-border-strong)] shadow-[var(--riven-shadow-sm)]',
  ghost:
    'bg-transparent text-[var(--riven-text-secondary)] border border-transparent hover:bg-[var(--riven-bg-subtle)] hover:text-[var(--riven-text-primary)]',
  danger:
    'bg-[var(--riven-danger)] text-white border border-transparent hover:opacity-90 shadow-[var(--riven-shadow-sm)]',
};

const SIZE_CLASSES: Record<ButtonSize, string> = {
  sm: 'min-h-[36px] px-3 py-1.5 text-xs rounded-[var(--riven-radius-sm)] gap-1.5',
  md: 'min-h-[40px] px-4 py-2 text-sm rounded-[var(--riven-radius-md)] gap-2',
  lg: 'min-h-[44px] px-5 py-2.5 text-sm rounded-[var(--riven-radius-md)] gap-2',
};

export function Button({
  variant = 'primary',
  size = 'md',
  loading = false,
  disabled = false,
  leftIcon,
  rightIcon,
  className,
  children,
  type = 'button',
  ...props
}: ButtonProps) {
  const isDisabled = disabled || loading;

  return (
    <button
      type={type}
      disabled={isDisabled}
      aria-busy={loading || undefined}
      className={cn(
        'inline-flex items-center justify-center font-medium whitespace-nowrap shrink-0 select-none',
        'transition-all duration-150 ease-out cursor-pointer',
        'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--riven-accent)]',
        'active:scale-[0.98] disabled:opacity-50 disabled:cursor-not-allowed disabled:active:scale-100',
        VARIANT_CLASSES[variant],
        SIZE_CLASSES[size],
        className
      )}
      {...props}
    >
      {loading ? (
        <Loader2 className="size-4 animate-spin shrink-0" aria-hidden="true" />
      ) : (
        leftIcon && <span className="shrink-0 inline-flex items-center">{leftIcon}</span>
      )}
      <span>{children}</span>
      {!loading && rightIcon && (
        <span className="shrink-0 inline-flex items-center">{rightIcon}</span>
      )}
    </button>
  );
}
