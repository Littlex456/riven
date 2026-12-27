import { useId } from 'react';
import { motion } from 'motion/react';
import { cn } from '../../lib/utilities/cn';

export interface ToggleProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label: string;
  description?: string;
  disabled?: boolean;
}

export function Toggle({ checked, onChange, label, description, disabled = false }: ToggleProps) {
  const id = useId();

  return (
    <div className="flex items-center justify-between gap-4 py-3">
      <div className="flex flex-col gap-0.5 min-w-0">
        <label
          htmlFor={id}
          className="text-sm font-medium text-[var(--riven-text-primary)] cursor-pointer"
        >
          {label}
        </label>
        {description && (
          <p className="text-xs text-[var(--riven-text-muted)] leading-relaxed">{description}</p>
        )}
      </div>
      <button
        id={id}
        type="button"
        role="switch"
        aria-checked={checked}
        disabled={disabled}
        onClick={() => onChange(!checked)}
        className={cn(
          'relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent',
          'transition-colors duration-150 ease-out',
          'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--riven-accent)]',
          'disabled:opacity-50 disabled:cursor-not-allowed',
          checked ? 'bg-[var(--riven-accent)]' : 'bg-[var(--riven-border-strong)]'
        )}
      >
        <motion.span
          aria-hidden="true"
          animate={{ x: checked ? 20 : 0 }}
          transition={{ type: 'spring', stiffness: 520, damping: 32 }}
          className="pointer-events-none inline-block size-5 rounded-full bg-white shadow-xs"
        />
      </button>
    </div>
  );
}
