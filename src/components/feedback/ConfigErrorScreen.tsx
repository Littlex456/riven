import { AlertTriangle, RotateCw } from 'lucide-react';
import { Button } from '../ui/Button';

interface ConfigErrorScreenProps {
  missingVars: string[];
}

export function ConfigErrorScreen({ missingVars }: ConfigErrorScreenProps) {
  return (
    <div className="min-h-screen flex items-center justify-center p-6 bg-[var(--riven-bg-canvas)] text-[var(--riven-text-primary)]">
      <div className="w-full max-w-lg p-6 rounded-[var(--riven-radius-xl)] border border-[var(--riven-border)] bg-[var(--riven-bg-surface)]">
        <div className="flex items-center gap-3 text-[var(--riven-danger)]">
          <AlertTriangle className="size-5 shrink-0" aria-hidden="true" />
          <h1 className="text-lg font-semibold text-[var(--riven-text-primary)]">
            App configuration is incomplete
          </h1>
        </div>
        <p className="mt-3 text-sm text-[var(--riven-text-secondary)] leading-relaxed">
          RIVEN could not connect to its backend services because required environment variables are missing
          for this deployment. Add them in your hosting dashboard (for example, Vercel Project Settings →
          Environment Variables) or your local <code className="font-mono text-xs">.env</code> file, then
          redeploy.
        </p>

        {missingVars.length > 0 && (
          <div className="mt-4 p-3.5 rounded-[var(--riven-radius-md)] border border-[var(--riven-border)] bg-[var(--riven-bg-canvas)]">
            <p className="text-xs font-medium text-[var(--riven-text-secondary)] uppercase tracking-wide">
              Missing required settings
            </p>
            <ul className="mt-2 space-y-1 font-mono text-xs text-[var(--riven-text-primary)]">
              {missingVars.map((name) => (
                <li key={name}>{name}</li>
              ))}
            </ul>
          </div>
        )}

        <p className="mt-4 text-xs text-[var(--riven-text-muted)] leading-relaxed">
          See <code className="font-mono">.env.example</code> in the project root for the full list of
          required and optional variables.
        </p>

        <div className="mt-5 flex justify-end">
          <Button onClick={() => window.location.reload()}>
            <RotateCw className="size-4" aria-hidden="true" />
            Retry
          </Button>
        </div>
      </div>
    </div>
  );
}
