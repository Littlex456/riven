import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { AlertCircle, CheckCircle2, Lock } from 'lucide-react';
import { AuthShell } from './AuthShell';
import { useFirebase } from '../../app/providers/FirebaseProvider';
import { LoadingState } from '../../components/feedback/LoadingState';
import { Button } from '../../components/ui/Button';
import { Input } from '../../components/ui/Input';
import { Surface } from '../../components/ui/Surface';
import { useDocumentTitle } from '../../hooks/useDocumentTitle';
import { passwordSchema } from '../../lib/validation/primitives';
import {
  applyEmailActionVerification,
  confirmActionPasswordReset,
  mapAuthError,
  verifyActionResetCode,
} from '../../services/authService';

export function AuthActionPage() {
  useDocumentTitle('Account action');
  const [params] = useSearchParams();
  const { user, refreshAccount } = useFirebase();

  const mode = params.get('mode') ?? '';
  const oobCode = params.get('oobCode') ?? '';
  const isVerifyEmailMode = mode === 'verifyEmail' || mode === 'verifyAndChangeEmail';
  const handledCodeRef = useRef<string | null>(null);

  const [stage, setStage] = useState<'loading' | 'ready' | 'done' | 'error'>('loading');
  const [targetEmail, setTargetEmail] = useState('');
  const [errorMessage, setErrorMessage] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [fieldError, setFieldError] = useState<string | undefined>();
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    let active = true;
    const actionKey = `${mode}:${oobCode}`;
    if (handledCodeRef.current === actionKey) return;
    handledCodeRef.current = actionKey;

    async function runAction() {
      if (!oobCode || (!isVerifyEmailMode && mode !== 'resetPassword')) {
        if (active) {
          setErrorMessage('This action link is missing required parameters or is unsupported.');
          setStage('error');
        }
        return;
      }

      if (isVerifyEmailMode) {
        try {
          await applyEmailActionVerification(oobCode);
          await refreshAccount();
          if (active) setStage('done');
        } catch (err) {
          if (active) {
            setErrorMessage(mapAuthError(err, 'verify'));
            setStage('error');
          }
        }
        return;
      }

      if (mode === 'resetPassword') {
        try {
          const email = await verifyActionResetCode(oobCode);
          if (active) {
            setTargetEmail(email);
            setStage('ready');
          }
        } catch (err) {
          if (active) {
            setErrorMessage(mapAuthError(err, 'reset'));
            setStage('error');
          }
        }
      }
    }

    void runAction();
    return () => {
      active = false;
    };
  }, [isVerifyEmailMode, mode, oobCode, refreshAccount]);

  const handleResetSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setFieldError(undefined);
    setErrorMessage('');

    const parsed = passwordSchema.safeParse(password);
    if (!parsed.success) {
      setFieldError(parsed.error.issues[0]?.message ?? 'Choose a stronger password.');
      return;
    }
    if (password !== confirmPassword) {
      setFieldError('Passwords do not match.');
      return;
    }

    setSubmitting(true);
    try {
      await confirmActionPasswordReset(oobCode, parsed.data);
      setStage('done');
    } catch (err) {
      setErrorMessage(mapAuthError(err, 'reset'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AuthShell>
      <Surface className="flex flex-col gap-5">
        {stage === 'loading' && (
          <LoadingState
            label={
              isVerifyEmailMode
                ? 'Completing email verification...'
                : 'Validating password reset link...'
            }
          />
        )}

        {stage === 'error' && (
          <div className="flex flex-col gap-4">
            <div className="flex items-start gap-3">
              <AlertCircle
                className="size-5 text-[var(--riven-danger)] shrink-0 mt-0.5"
                aria-hidden="true"
              />
              <div>
                <h1 className="text-lg font-semibold text-[var(--riven-text-primary)]">
                  Action link invalid or expired
                </h1>
                <p className="mt-1 text-sm text-[var(--riven-text-secondary)]">{errorMessage}</p>
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              <Link to={user ? '/auth/verify-email' : '/auth/login'}>
                <Button variant="primary" size="md">
                  {user ? 'Back to verification' : 'Go to sign in'}
                </Button>
              </Link>
              <Link to="/auth/forgot-password">
                <Button variant="secondary" size="md">
                  Request password reset
                </Button>
              </Link>
            </div>
          </div>
        )}

        {stage === 'ready' && mode === 'resetPassword' && (
          <form onSubmit={handleResetSubmit} className="flex flex-col gap-4" noValidate>
            <div>
              <h1 className="text-xl font-semibold text-[var(--riven-text-primary)]">
                Choose a new password
              </h1>
              {targetEmail && (
                <p className="mt-1 text-sm text-[var(--riven-text-secondary)]">
                  For <span className="font-medium">{targetEmail}</span>
                </p>
              )}
            </div>

            {errorMessage && (
              <div
                role="alert"
                className="p-3 rounded-[var(--riven-radius-md)] border border-[var(--riven-danger)]/40 bg-[var(--riven-danger)]/10 text-xs text-[var(--riven-danger)]"
              >
                {errorMessage}
              </div>
            )}

            <Input
              label="New password"
              type="password"
              autoComplete="new-password"
              hint="At least 8 characters with letters and numbers."
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              leftAdornment={<Lock className="size-4" />}
            />

            <Input
              label="Confirm new password"
              type="password"
              autoComplete="new-password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              error={fieldError}
              leftAdornment={<Lock className="size-4" />}
            />

            <Button type="submit" size="lg" loading={submitting} className="w-full">
              Update password
            </Button>
          </form>
        )}

        {stage === 'done' && (
          <div className="flex flex-col gap-4">
            <div className="flex items-start gap-3">
              <CheckCircle2
                className="size-5 text-[var(--riven-success)] shrink-0 mt-0.5"
                aria-hidden="true"
              />
              <div>
                <h1 className="text-lg font-semibold text-[var(--riven-text-primary)]">
                  {isVerifyEmailMode ? 'Email verified' : 'Password updated'}
                </h1>
                <p className="mt-1 text-sm text-[var(--riven-text-secondary)]">
                  {isVerifyEmailMode
                    ? 'Your email address is confirmed. You can now continue setting up your RIVEN profile.'
                    : 'Your password has been changed. Sign in with your new credentials.'}
                </p>
              </div>
            </div>
            <Link to={isVerifyEmailMode && user ? '/onboarding' : '/auth/login'}>
              <Button variant="primary" size="lg" className="w-full">
                {isVerifyEmailMode && user ? 'Continue to onboarding' : 'Sign in'}
              </Button>
            </Link>
          </div>
        )}
      </Surface>
    </AuthShell>
  );
}
