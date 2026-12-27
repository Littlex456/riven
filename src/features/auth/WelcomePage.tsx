import { useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { ArrowRight, Lock } from 'lucide-react';
import { AuthShell } from './AuthShell';
import { LegalDialog, type LegalDocumentType } from './LegalDialog';
import { Button } from '../../components/ui/Button';
import { Surface } from '../../components/ui/Surface';
import { useDocumentTitle } from '../../hooks/useDocumentTitle';
import { loginWithGoogle, mapAuthError } from '../../services/authService';

export function WelcomePage() {
  useDocumentTitle('Welcome');
  const location = useLocation();
  const [googleLoading, setGoogleLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [legalDoc, setLegalDoc] = useState<LegalDocumentType>(null);

  const handleGoogle = async () => {
    setError(null);
    setGoogleLoading(true);
    try {
      await loginWithGoogle();
    } catch (err) {
      setError(mapAuthError(err, 'general'));
    } finally {
      setGoogleLoading(false);
    }
  };

  return (
    <AuthShell>
      <div className="flex flex-col gap-6">
        <div>
          <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-[var(--riven-text-primary)]">
            Get started with RIVEN
          </h1>
          <p className="mt-2 text-sm text-[var(--riven-text-secondary)] leading-relaxed">
            Create an account or sign in to set up your identity, join communities, and start
            communicating.
          </p>
        </div>

        <Surface padding="lg" className="flex flex-col gap-3 rounded-[var(--riven-radius-xl)] shadow-[var(--riven-shadow-md)]">
          {error && (
            <div
              role="alert"
              className="p-3 rounded-[var(--riven-radius-md)] border border-[var(--riven-danger)]/40 bg-[var(--riven-danger)]/10 text-xs text-[var(--riven-danger)]"
            >
              {error}
            </div>
          )}

          <Link to="/auth/signup" state={location.state} className="w-full">
            <Button
              variant="primary"
              size="lg"
              className="w-full"
              rightIcon={<ArrowRight className="size-4" />}
            >
              Create account
            </Button>
          </Link>

          <Link to="/auth/login" state={location.state} className="w-full">
            <Button variant="secondary" size="lg" className="w-full">
              Sign in
            </Button>
          </Link>

          <div className="relative flex items-center py-1">
            <div className="flex-1 border-t border-[var(--riven-border-hairline)]" />
            <span className="px-3 text-xs text-[var(--riven-text-muted)]">or</span>
            <div className="flex-1 border-t border-[var(--riven-border-hairline)]" />
          </div>

          <Button
            variant="secondary"
            size="lg"
            className="w-full"
            loading={googleLoading}
            onClick={handleGoogle}
            leftIcon={
              <svg viewBox="0 0 24 24" className="size-4" aria-hidden="true">
                <path
                  fill="#4285F4"
                  d="M23.49 12.27c0-.79-.07-1.54-.2-2.27H12v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z"
                />
                <path
                  fill="#34A853"
                  d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96H1.29v3.09C3.26 21.3 7.31 24 12 24z"
                />
                <path
                  fill="#FBBC05"
                  d="M5.27 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.98-3.09z"
                />
                <path
                  fill="#EA4335"
                  d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96z"
                />
              </svg>
            }
          >
            Continue with Google
          </Button>
        </Surface>

        <p className="text-xs text-[var(--riven-text-muted)] flex items-center flex-wrap gap-1">
          <Lock className="size-3.5 shrink-0 mr-0.5" aria-hidden="true" />
          <span>By continuing, you agree to RIVEN&apos;s</span>
          <button
            type="button"
            onClick={() => setLegalDoc('terms')}
            className="underline hover:text-[var(--riven-text-primary)] cursor-pointer"
          >
            Terms of Service
          </button>
          <span>and</span>
          <button
            type="button"
            onClick={() => setLegalDoc('privacy')}
            className="underline hover:text-[var(--riven-text-primary)] cursor-pointer"
          >
            Privacy Policy
          </button>
          <span>.</span>
        </p>
      </div>

      <LegalDialog docType={legalDoc} onClose={() => setLegalDoc(null)} />
    </AuthShell>
  );
}
