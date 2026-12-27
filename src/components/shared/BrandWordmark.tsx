import { Link } from 'react-router-dom';
import { cn } from '../../lib/utilities/cn';

export interface BrandWordmarkProps {
  to?: string;
  className?: string;
}

export function BrandWordmark({ to = '/', className }: BrandWordmarkProps) {
  return (
    <Link
      to={to}
      className={cn(
        'inline-flex items-center font-[var(--font-display)] text-lg font-bold tracking-[0.06em]',
        'text-[var(--riven-text-primary)] whitespace-nowrap shrink-0',
        'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--riven-accent)]',
        className
      )}
    >
      RIVEN
    </Link>
  );
}
