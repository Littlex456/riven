import { useEffect, useState, type FormEvent } from 'react';
import { Navigate } from 'react-router-dom';
import { AlertTriangle, CheckCircle2, LogOut, RotateCcw, Send } from 'lucide-react';
import { AuthShell } from './AuthShell';
import { useFirebase } from '../../app/providers/FirebaseProvider';
import { LoadingState } from '../../components/feedback/LoadingState';
import { Button } from '../../components/ui/Button';
import { Surface } from '../../components/ui/Surface';
import { useDocumentTitle } from '../../hooks/useDocumentTitle';
import { logoutUser } from '../../services/authService';
import { setAccountDeactivated } from '../../services/identityService';
import {
  fetchMyAppeals,
  submitAccountAppeal,
  type ModerationAppealRecord,
} from '../../services/moderationService';

export function AccountStatusPage() {
  useDocumentTitle('Account status');
  const { user, profile, accountGate, refreshAccount } = useFirebase();
  const [reactivating, setReactivating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [appeals, setAppeals] = useState<ModerationAppealRecord[]>([]);
  const [appealMessage, setAppealMessage] = useState('');
  const [submittingAppeal, setSubmittingAppeal] = useState(false);
  const [appealSuccess, setAppealSuccess] = useState<string | null>(null);

  const status = profile?.accountStatus ?? 'suspended';
  const isDeactivated = status === 'deactivated';
  const isSuspended = status === 'suspended';

  useEffect(() => {
    if (!user || !isSuspended) return;
    let active = true;
    void fetchMyAppeals()
      .then((res) => {
        if (active) setAppeals(res.appeals);
      })
      .catch(() => {
        // Non-blocking for status screen
      });
    return () => {
      active = false;
    };
  }, [user, isSuspended]);

  if (accountGate === 'loading') {
    return (
      <AuthShell>
        <LoadingState label="Checking account status..." />
      </AuthShell>
    );
  }

  if (accountGate === 'signed_out') return <Navigate to="/welcome" replace />;
  if (accountGate === 'unverified') return <Navigate to="/auth/verify-email" replace />;
  if (accountGate === 'onboarding') return <Navigate to="/onboarding" replace />;
  if (accountGate === 'active') return <Navigate to="/" replace />;

  const hasPendingAppeal = appeals.some((a) => a.status === 'pending');

  const handleReactivate = async () => {
    if (!user) return;
    setError(null);
    setReactivating(true);
    try {
      await setAccountDeactivated(user.uid, false);
      await refreshAccount();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to reactivate your account.');
    } finally {
      setReactivating(false);
    }
  };

  const handleSubmitAppeal = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setAppealSuccess(null);
    if (appealMessage.trim().length < 10) {
      setError('Please provide at least 10 characters explaining why your account should be reviewed.');
      return;
    }
    setSubmittingAppeal(true);
    try {
      const res = await submitAccountAppeal(appealMessage.trim());
      setAppeals((prev) => [res.appeal, ...prev]);
      setAppealMessage('');
      setAppealSuccess('Your appeal has been submitted for administrator review.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to submit appeal.');
    } finally {
      setSubmittingAppeal(false);
    }
  };

  return (
    <AuthShell>
      <Surface className="flex flex-col gap-5">
        <div className="flex items-start gap-3">
          <div className="size-10 rounded-[var(--riven-radius-md)] bg-[var(--riven-warning)]/15 text-[var(--riven-warning)] inline-flex items-center justify-center shrink-0">
            <AlertTriangle className="size-5" aria-hidden="true" />
          </div>
          <div>
            <h1 className="text-xl font-semibold text-[var(--riven-text-primary)]">
              {isDeactivated
                ? 'Account deactivated'
                : status === 'deletion_pending'
                  ? 'Account pending deletion'
                  : 'Account suspended'}
            </h1>
            <p className="mt-1 text-sm text-[var(--riven-text-secondary)] leading-relaxed">
              {isDeactivated
                ? 'Your RIVEN profile is currently hidden from discovery and messaging. You can reactivate it at any time.'
                : status === 'deletion_pending'
                  ? 'This account is scheduled for deletion and cannot access protected RIVEN services.'
                  : 'Access to this account has been restricted due to a policy review. You may submit an appeal below.'}
            </p>
          </div>
        </div>

        {error && (
          <div
            role="alert"
            className="p-3 rounded-[var(--riven-radius-md)] border border-[var(--riven-danger)]/40 bg-[var(--riven-danger)]/10 text-xs text-[var(--riven-danger)]"
          >
            {error}
          </div>
        )}

        {appealSuccess && (
          <div
            role="status"
            className="p-3 rounded-[var(--riven-radius-md)] border border-[var(--riven-success)]/40 bg-[var(--riven-success)]/10 text-xs text-[var(--riven-text-primary)] flex items-center gap-2"
          >
            <CheckCircle2 className="size-4 text-[var(--riven-success)] shrink-0" aria-hidden="true" />
            <span>{appealSuccess}</span>
          </div>
        )}

        {isSuspended && (
          <div className="pt-3 border-t border-[var(--riven-border)] flex flex-col gap-3">
            {appeals.length > 0 && (
              <div className="flex flex-col gap-2">
                <h2 className="text-xs font-semibold uppercase tracking-wide text-[var(--riven-text-muted)]">
                  Your Appeals
                </h2>
                <ul className="flex flex-col gap-2">
                  {appeals.slice(0, 3).map((appeal) => (
                    <li
                      key={appeal.id}
                      className="p-3 rounded-[var(--riven-radius-md)] bg-[var(--riven-bg-surface-muted)] border border-[var(--riven-border)]"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-mono font-medium text-[var(--riven-text-primary)] capitalize">
                          Status: {appeal.status}
                        </span>
                      </div>
                      <p className="text-xs text-[var(--riven-text-secondary)] mt-1 leading-relaxed">
                        {appeal.message}
                      </p>
                      {appeal.resolutionNote && (
                        <p className="text-[11px] text-[var(--riven-text-muted)] mt-1 italic">
                          Review note: {appeal.resolutionNote}
                        </p>
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {!hasPendingAppeal && (
              <form onSubmit={handleSubmitAppeal} className="flex flex-col gap-2.5">
                <label
                  htmlFor="appeal-message"
                  className="text-xs font-medium text-[var(--riven-text-primary)]"
                >
                  Request an account review
                </label>
                <textarea
                  id="appeal-message"
                  value={appealMessage}
                  onChange={(e) => setAppealMessage(e.target.value)}
                  rows={3}
                  minLength={10}
                  maxLength={1000}
                  required
                  placeholder="Share context explaining why your suspension should be reviewed..."
                  className="w-full rounded-[var(--riven-radius-md)] border border-[var(--riven-border)] bg-[var(--riven-bg-canvas)] px-3 py-2 text-sm text-[var(--riven-text-primary)] placeholder:text-[var(--riven-text-muted)] focus:outline-none focus:ring-2 focus:ring-[var(--riven-accent)]/40"
                />
                <Button
                  type="submit"
                  variant="primary"
                  size="md"
                  loading={submittingAppeal}
                  leftIcon={<Send className="size-4" />}
                  className="w-full"
                >
                  Submit appeal
                </Button>
              </form>
            )}
          </div>
        )}

        <div className="flex flex-col gap-2.5">
          {isDeactivated && (
            <Button
              variant="primary"
              size="lg"
              loading={reactivating}
              onClick={handleReactivate}
              leftIcon={<RotateCcw className="size-4" />}
              className="w-full"
            >
              Reactivate my account
            </Button>
          )}
          <Button
            variant="secondary"
            size="lg"
            onClick={() => void logoutUser()}
            leftIcon={<LogOut className="size-4" />}
            className="w-full"
          >
            Sign out
          </Button>
        </div>
      </Surface>
    </AuthShell>
  );
}
