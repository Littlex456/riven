import { useId, type InputHTMLAttributes, type ReactNode } from 'react';
import { cn } from '../../lib/utilities/cn';

export interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  hint?: string;
  error?: string;
  leftAdornment?: ReactNode;
  rightAdornment?: ReactNode;
}

export function Input({
  label,
  hint,
  error,
  leftAdornment,
  rightAdornment,
  className,
  id,
  ...props
}: InputProps) {
  const generatedId = useId();
  const inputId = id ?? generatedId;
  const hintId = `${inputId}-hint`;
  const errorId = `${inputId}-error`;
  const describedBy = error ? errorId : hint ? hintId : undefined;

  return (
    <div className="flex flex-col gap-1.5 w-full">
      {label && (
        <label
          htmlFor={inputId}
          className="text-sm font-medium text-[var(--riven-text-primary)]"
        >
          {label}
        </label>
      )}
      <div
        className={cn(
          'flex items-center gap-2 min-h-[42px] px-3.5 rounded-[var(--riven-radius-md)]',
          'bg-[var(--riven-bg-surface)] border transition-all duration-150 shadow-[var(--riven-shadow-sm)]',
          error
            ? 'border-[var(--riven-danger)] focus-within:ring-2 focus-within:ring-[var(--riven-danger)]/20'
            : 'border-[var(--riven-border)] hover:border-[var(--riven-border-strong)] focus-within:border-[var(--riven-accent)] focus-within:ring-2 focus-within:ring-[var(--riven-accent)]/15'
        )}
      >
        {leftAdornment && (
          <span className="text-[var(--riven-text-muted)] shrink-0 inline-flex items-center">
            {leftAdornment}
          </span>
        )}
        <input
          id={inputId}
          aria-invalid={Boolean(error) || undefined}
          aria-describedby={describedBy}
          className={cn(
            'w-full bg-transparent text-sm text-[var(--riven-text-primary)]',
            'placeholder:text-[var(--riven-text-muted)] focus:outline-none',
            'disabled:opacity-50 disabled:cursor-not-allowed',
            className
          )}
          {...props}
        />
        {rightAdornment && (
          <span className="text-[var(--riven-text-muted)] shrink-0 inline-flex items-center">
            {rightAdornment}
          </span>
        )}
      </div>
      {error ? (
        <p id={errorId} className="text-xs text-[var(--riven-danger)] font-medium">
          {error}
        </p>
      ) : hint ? (
        <p id={hintId} className="text-xs text-[var(--riven-text-muted)]">
          {hint}
        </p>
      ) : null}
    </div>
  );
}
