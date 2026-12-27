import { useEffect, useState, type FormEvent } from 'react';
import { Navigate } from 'react-router-dom';
import { CheckCircle2, LogOut, Mail, RefreshCw } from 'lucide-react';
import { AuthShell } from './AuthShell';
import { useFirebase } from '../../app/providers/FirebaseProvider';
import { LoadingState } from '../../components/feedback/LoadingState';
import { Button } from '../../components/ui/Button';
import { Input } from '../../components/ui/Input';
import { Surface } from '../../components/ui/Surface';
import { useDocumentTitle } from '../../hooks/useDocumentTitle';
import { emailSchema } from '../../lib/validation/primitives';
import {
  changeVerificationEmail,
  logoutUser,
  mapAuthError,
  refreshVerificationState,
  resendVerificationEmail,
} from '../../services/authService';

export function VerifyEmailPage() {
  useDocumentTitle('Verify email');
  const { user, accountGate, refreshAccount } = useFirebase();

  const [cooldown, setCooldown] = useState(0);
  const [resending, setResending] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [changingEmail, setChangingEmail] = useState(false);
  const [showChangeForm, setShowChangeForm] = useState(false);
  const [nextEmail, setNextEmail] = useState('');
  const [emailError, setEmailError] = useState<string | undefined>();
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    if (cooldown <= 0) return;
    const id = window.setInterval(() => {
      setCooldown((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => window.clearInterval(id);
  }, [cooldown]);

  if (accountGate === 'loading') {
    return (
      <AuthShell>
        <LoadingState label="Checking verification status..." />
      </AuthShell>
    );
  }

  if (!user || accountGate === 'signed_out') {
    return <Navigate to="/welcome" replace />;
  }

  if (accountGate === 'onboarding') {
    return <Navigate to="/onboarding" replace />;
  }

  if (accountGate === 'restricted') {
    return <Navigate to="/auth/status" replace />;
  }

  if (accountGate === 'active') {
    return <Navigate to="/" replace />;
  }

  const handleResend = async () => {
    if (cooldown > 0) return;
    setErrorMessage(null);
    setStatusMessage(null);
    setResending(true);
    try {
      await resendVerificationEmail(user);
      setCooldown(45);
      setStatusMessage(`Verification link sent to ${user.email ?? 'your email'}.`);
    } catch (err) {
      setErrorMessage(mapAuthError(err, 'verify'));
    } finally {
      setResending(false);
    }
  };

  const handleRefreshStatus = async () => {
    setErrorMessage(null);
    setStatusMessage(null);
    setRefreshing(true);
    try {
      const verified = await refreshVerificationState(user);
      await refreshAccount();
      if (!verified) {
        setStatusMessage(
          'Not verified yet. Open the verification link in your inbox, then refresh again.'
        );
      }
    } catch (err) {
      setErrorMessage(mapAuthError(err, 'verify'));
    } finally {
      setRefreshing(false);
    }
  };

  const handleChangeEmail = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);
    setStatusMessage(null);
    setEmailError(undefined);

    const parsed = emailSchema.safeParse(nextEmail);
    if (!parsed.success) {
      setEmailError(parsed.error.issues[0]?.message ?? 'Enter a valid email address.');
      return;
    }

    setChangingEmail(true);
    try {
      await changeVerificationEmail(user, parsed.data);
      setStatusMessage(
        `A verification link has been sent to ${parsed.data}. Confirm it from that inbox to update your account email.`
      );
      setShowChangeForm(false);
      setNextEmail('');
    } catch (err) {
      setErrorMessage(mapAuthError(err, 'verify'));
    } finally {
      setChangingEmail(false);
    }
  };

  return (
    <AuthShell>
      <Surface className="flex flex-col gap-5">
        <div className="flex items-start gap-3">
          <div className="size-10 rounded-[var(--riven-radius-md)] bg-[var(--riven-accent-soft)] text-[var(--riven-accent)] inline-flex items-center justify-center shrink-0">
            <Mail className="size-5" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <h1 className="text-xl font-semibold tracking-tight text-[var(--riven-text-primary)]">
              Verify your email address
            </h1>
            <p className="mt-1 text-sm text-[var(--riven-text-secondary)] break-words">
              We sent a verification link to{' '}
              <span className="font-medium text-[var(--riven-text-primary)]">
                {user.email || 'your account email'}
              </span>
              .
            </p>
          </div>
        </div>

        <div className="p-3.5 rounded-[var(--riven-radius-md)] bg-[var(--riven-bg-subtle)] border border-[var(--riven-border)] text-xs text-[var(--riven-text-secondary)] space-y-1.5 leading-relaxed">
          <p>1. Open the verification email from Firebase / RIVEN (check Spam if needed).</p>
          <p>2. Click the verification link inside the message.</p>
          <p>3. Return here and press &ldquo;I&apos;ve verified — refresh status&rdquo;.</p>
        </div>

        {statusMessage && (
          <div
            role="status"
            className="p-3 rounded-[var(--riven-radius-md)] border border-[var(--riven-accent)]/40 bg-[var(--riven-accent-soft)] text-xs text-[var(--riven-text-primary)]"
          >
            {statusMessage}
          </div>
        )}

        {errorMessage && (
          <div
            role="alert"
            className="p-3 rounded-[var(--riven-radius-md)] border border-[var(--riven-danger)]/40 bg-[var(--riven-danger)]/10 text-xs text-[var(--riven-danger)]"
          >
            {errorMessage}
          </div>
        )}

        <div className="flex flex-col gap-2.5">
          <Button
            variant="primary"
            size="lg"
            loading={refreshing}
            onClick={handleRefreshStatus}
            leftIcon={<CheckCircle2 className="size-4" />}
            className="w-full"
          >
            I&apos;ve verified — refresh status
          </Button>

          <Button
            variant="secondary"
            size="md"
            loading={resending}
            disabled={cooldown > 0}
            onClick={handleResend}
            leftIcon={<RefreshCw className="size-4" />}
            className="w-full"
          >
            {cooldown > 0 ? `Resend link in ${cooldown}s` : 'Resend verification email'}
          </Button>
        </div>

        <div className="pt-3 border-t border-[var(--riven-border)] flex flex-col gap-3">
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => setShowChangeForm((prev) => !prev)}
              className="text-xs font-medium text-[var(--riven-accent)] hover:underline cursor-pointer"
            >
              {showChangeForm ? 'Cancel email change' : 'Need to use a different email?'}
            </button>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => void logoutUser()}
              leftIcon={<LogOut className="size-3.5" />}
            >
              Sign out
            </Button>
          </div>

          {showChangeForm && (
            <form onSubmit={handleChangeEmail} className="flex flex-col gap-3 pt-1" noValidate>
              <Input
                label="New email address"
                type="email"
                placeholder="new-address@example.com"
                value={nextEmail}
                onChange={(e) => {
                  setNextEmail(e.target.value);
                  if (emailError) setEmailError(undefined);
                }}
                error={emailError}
              />
              <Button type="submit" variant="secondary" size="md" loading={changingEmail}>
                Send verification to new email
              </Button>
            </form>
          )}
        </div>
      </Surface>
    </AuthShell>
  );
}
