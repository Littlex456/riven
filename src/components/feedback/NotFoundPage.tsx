import { Compass, Home } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Button } from '../ui/Button';

interface NotFoundPageProps {
  signedIn?: boolean;
}

export function NotFoundPage({ signedIn = true }: NotFoundPageProps) {
  const homePath = signedIn ? '/' : '/welcome';
  const homeLabel = signedIn ? 'Back to Home' : 'Go to Welcome';

  return (
    <div className="min-h-[70vh] flex items-center justify-center p-6 bg-[var(--riven-bg-canvas)] text-[var(--riven-text-primary)]">
      <div className="w-full max-w-md p-6 rounded-[var(--riven-radius-xl)] border border-[var(--riven-border)] bg-[var(--riven-bg-surface)] text-center">
        <div className="mx-auto size-11 rounded-full bg-[var(--riven-bg-elevated)] border border-[var(--riven-border)] flex items-center justify-center text-[var(--riven-text-secondary)]">
          <Compass className="size-5" aria-hidden="true" />
        </div>
        <p className="mt-4 text-xs font-medium tracking-widest uppercase text-[var(--riven-text-muted)]">
          Error 404
        </p>
        <h1 className="mt-1.5 text-lg font-semibold text-[var(--riven-text-primary)]">
          Page not found
        </h1>
        <p className="mt-2 text-sm text-[var(--riven-text-secondary)] leading-relaxed">
          This link may have expired, moved, or been mistyped. Head back to pick up where you left off.
        </p>
        <div className="mt-6 flex items-center justify-center gap-3">
          <Link to={homePath}>
            <Button>
              <Home className="size-4" aria-hidden="true" />
              {homeLabel}
            </Button>
          </Link>
          {signedIn && (
            <Link to="/chats">
              <Button variant="secondary">Open Chats</Button>
            </Link>
          )}
        </div>
      </div>
    </div>
  );
}
