import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { deleteUser } from 'firebase/auth';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Clock,
  Info,
  Loader2,
  RefreshCw,
  ShieldOff,
  Trash2,
  XCircle,
} from 'lucide-react';
import { Button } from '../../components/ui/Button';
import { Input } from '../../components/ui/Input';
import { Surface } from '../../components/ui/Surface';
import { ReauthDialog } from '../../components/privacy/ReauthDialog';
import { auth } from '../../lib/firebase/client';
import { cn } from '../../lib/utilities/cn';
import { clearMessagingProfileCache } from '../../services/messagingService';
import { signOutAllAccounts } from '../../services/multiAccountService';
import { clearRuntimeCachesAndOfflineMedia } from '../../services/outboxService';
import {
  deleteOwnerStoragePaths,
  fetchDeletionStatus,
  PrivacyApiError,
  requestAccountDeletion,
  retryAccountDeletion,
} from '../../services/privacyService';
import { realtimeManager } from '../../services/realtimeService';
import type {
  AccountDeletionJob,
  DeletionStageStatus,
  OwnedCommunityBlocker,
} from '../../types/domain';

export interface AccountDeletionSectionProps {
  recentAuthValid: boolean;
  onAuthRefreshed: () => void;
}

function StageIcon({ status }: { status: DeletionStageStatus }) {
  if (status === 'completed') {
    return <CheckCircle2 className="size-4 text-[var(--riven-accent)] shrink-0" aria-hidden="true" />;
  }
  if (status === 'processing') {
    return <Loader2 className="size-4 text-[var(--riven-accent)] animate-spin shrink-0" aria-hidden="true" />;
  }
  if (status === 'failed') {
    return <XCircle className="size-4 text-[var(--riven-danger)] shrink-0" aria-hidden="true" />;
  }
  if (status === 'retention_exception') {
    return <Info className="size-4 text-[var(--riven-warning)] shrink-0" aria-hidden="true" />;
  }
  return <Clock className="size-4 text-[var(--riven-text-muted)] shrink-0" aria-hidden="true" />;
}

export function AccountDeletionSection({
  recentAuthValid,
  onAuthRefreshed,
}: AccountDeletionSectionProps) {
  const navigate = useNavigate();
  const [loading, setLoading] = useState(true);
  const [ownedCommunities, setOwnedCommunities] = useState<OwnedCommunityBlocker[]>([]);
  const [job, setJob] = useState<AccountDeletionJob | null>(null);
  const [acknowledged, setAcknowledged] = useState(false);
  const [confirmationText, setConfirmationText] = useState('');
  const [running, setRunning] = useState(false);
  const [finalizingAuth, setFinalizingAuth] = useState(false);
  const [storageCleanupSummary, setStorageCleanupSummary] = useState<string | null>(null);
  const [pendingStoragePaths, setPendingStoragePaths] = useState<string[]>([]);
  const [reauthOpen, setReauthOpen] = useState(false);
  const [pendingMode, setPendingMode] = useState<'request' | 'retry' | 'finalize_auth' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const loadStatus = useCallback(async () => {
    try {
      const res = await fetchDeletionStatus();
      setOwnedCommunities(res.ownedCommunities || []);
      setJob(res.job || null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to check account deletion status.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadStatus();
  }, [loadStatus]);

  const finishClientCleanupAndAuthDelete = async (storagePaths: string[]) => {
    setError(null);
    setFinalizingAuth(true);
    try {
      if (storagePaths.length > 0) {
        const cleaned = await deleteOwnerStoragePaths(storagePaths);
        setStorageCleanupSummary(
          `Removed ${cleaned.deleted} uploaded file(s) from Storage${
            cleaned.failed > 0 ? ` (${cleaned.failed} already missing or skipped)` : ''
          }.`
        );
        setPendingStoragePaths([]);
      }

      const currentUser = auth.currentUser;
      const prevUid = currentUser?.uid;
      if (currentUser) {
        await deleteUser(currentUser);
      }

      realtimeManager.stop();
      clearMessagingProfileCache();
      await clearRuntimeCachesAndOfflineMedia(prevUid).catch(() => undefined);
      await signOutAllAccounts().catch(() => undefined);
      navigate('/welcome', { replace: true });
    } catch (err) {
      const code =
        typeof err === 'object' && err !== null && 'code' in err
          ? String((err as { code: unknown }).code)
          : '';
      if (code === 'auth/requires-recent-login') {
        setPendingMode('finalize_auth');
        setReauthOpen(true);
        setError('Please verify your identity once more to finish deleting your authentication login.');
      } else {
        setError(
          err instanceof Error
            ? err.message
            : 'Unable to delete your sign-in account right now. Please try again below.'
        );
      }
    } finally {
      setFinalizingAuth(false);
    }
  };

  const executeRequestDeletion = async () => {
    setError(null);
    setFeedback(null);
    setRunning(true);
    try {
      const res = await requestAccountDeletion('DELETE');
      setJob(res.job);
      setPendingStoragePaths(res.storagePathsToDelete || []);
      if (res.readyForAuthDeletion) {
        setFeedback('Account data cleanup completed. Finalizing media and login removal...');
        await finishClientCleanupAndAuthDelete(res.storagePathsToDelete || []);
      }
    } catch (err) {
      if (err instanceof PrivacyApiError) {
        if (err.code === 'REAUTH_REQUIRED') {
          setPendingMode('request');
          setReauthOpen(true);
          return;
        }
        if (err.status === 409) {
          const blockers = err.payload.ownedCommunities;
          if (Array.isArray(blockers)) {
            setOwnedCommunities(blockers as OwnedCommunityBlocker[]);
          }
          if (err.payload.job) {
            setJob(err.payload.job as AccountDeletionJob);
          }
        }
      }
      setError(err instanceof Error ? err.message : 'Unable to start account deletion.');
    } finally {
      setRunning(false);
    }
  };

  const executeRetry = async () => {
    if (!job?.id) return;
    setError(null);
    setFeedback(null);
    setRunning(true);
    try {
      const res = await retryAccountDeletion(job.id);
      setJob(res.job);
      setPendingStoragePaths(res.storagePathsToDelete || []);
      if (res.readyForAuthDeletion) {
        setFeedback('Retry completed. Finalizing media and login removal...');
        await finishClientCleanupAndAuthDelete(res.storagePathsToDelete || []);
      }
    } catch (err) {
      if (err instanceof PrivacyApiError && err.code === 'REAUTH_REQUIRED') {
        setPendingMode('retry');
        setReauthOpen(true);
        return;
      }
      setError(err instanceof Error ? err.message : 'Unable to retry account deletion.');
    } finally {
      setRunning(false);
    }
  };

  const hasBlockers = ownedCommunities.length > 0;
  const readyToSubmit =
    !hasBlockers && acknowledged && confirmationText.trim() === 'DELETE' && !running && !finalizingAuth;

  const handleStart = () => {
    if (!readyToSubmit) return;
    if (!recentAuthValid) {
      setPendingMode('request');
      setReauthOpen(true);
      return;
    }
    void executeRequestDeletion();
  };

  if (loading) {
    return (
      <Surface padding="md" className="flex items-center justify-center gap-2 py-8 text-xs text-[var(--riven-text-muted)]">
        <Loader2 className="size-4 animate-spin" />
        <span>Checking account ownership and deletion eligibility...</span>
      </Surface>
    );
  }

  return (
    <div className="flex flex-col gap-5">
      <Surface padding="md" className="flex flex-col gap-5">
        <div className="pb-4 border-b border-[var(--riven-border)]">
          <div className="flex items-center gap-2 text-[var(--riven-danger)]">
            <ShieldOff className="size-5 shrink-0" aria-hidden="true" />
            <h2 className="text-base font-semibold">Delete account</h2>
          </div>
          <p className="text-xs text-[var(--riven-text-muted)] mt-1 leading-relaxed">
            Deleting your account permanently removes your personal data and login. Consider exporting a copy of your data first before proceeding.
          </p>
        </div>

        {/* Clear breakdown */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <div className="p-3 rounded-[var(--riven-radius-md)] border border-[var(--riven-border)] bg-[var(--riven-bg-subtle)]">
            <p className="text-xs font-semibold text-[var(--riven-text-primary)]">
              Permanently deleted
            </p>
            <ul className="mt-1.5 space-y-1 text-[11px] text-[var(--riven-text-secondary)] list-disc list-inside">
              <li>@username claim &amp; login credentials</li>
              <li>Active Moments &amp; uploaded media</li>
              <li>AI chats, personal memories &amp; insights</li>
              <li>Folders, labels, bookmarks &amp; call history</li>
              <li>Notifications, devices &amp; scheduled messages</li>
            </ul>
          </div>

          <div className="p-3 rounded-[var(--riven-radius-md)] border border-[var(--riven-border)] bg-[var(--riven-bg-subtle)]">
            <p className="text-xs font-semibold text-[var(--riven-text-primary)]">
              Shared conversations policy
            </p>
            <p className="mt-1.5 text-[11px] text-[var(--riven-text-secondary)] leading-relaxed">
              Your memberships are marked as left and your profile is anonymized as <span className="font-mono">Deleted Member</span>. Shared group threads stay intact for remaining members so their history isn&apos;t broken.
            </p>
          </div>

          <div className="p-3 rounded-[var(--riven-radius-md)] border border-[var(--riven-warning)]/40 bg-[var(--riven-warning-soft)]/50">
            <p className="text-xs font-semibold text-[var(--riven-text-primary)]">
              Retention exceptions
            </p>
            <ul className="mt-1.5 space-y-1 text-[11px] text-[var(--riven-text-secondary)] list-disc list-inside">
              <li>Root profile tombstone (<span className="font-mono">deletion_pending</span>) without PII</li>
              <li>Non-reusable <span className="font-mono">RVN-</span> ID anti-impersonation lock</li>
              <li>Submitted abuse reports &amp; aggregate AI usage counts</li>
            </ul>
          </div>
        </div>

        {/* Owned community blockers */}
        {hasBlockers && (
          <div
            role="alert"
            className="p-4 rounded-[var(--riven-radius-md)] border border-[var(--riven-danger)]/40 bg-[var(--riven-danger-soft)] flex flex-col gap-3"
          >
            <div className="flex items-start gap-2.5">
              <AlertTriangle className="size-4 text-[var(--riven-danger)] shrink-0 mt-0.5" aria-hidden="true" />
              <div>
                <p className="text-xs font-semibold text-[var(--riven-danger)]">
                  Action required before deleting your account
                </p>
                <p className="text-xs text-[var(--riven-text-secondary)] mt-0.5">
                  You currently own {ownedCommunities.length} active{' '}
                  {ownedCommunities.length === 1 ? 'community' : 'communities'}. Transfer ownership or archive them first so existing members aren&apos;t stranded.
                </p>
              </div>
            </div>

            <ul className="divide-y divide-[var(--riven-border)] border border-[var(--riven-border)] rounded-[var(--riven-radius-md)] bg-[var(--riven-bg-surface)]">
              {ownedCommunities.map((comm) => (
                <li key={comm.id} className="px-3 py-2.5 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-[var(--riven-text-primary)] truncate">
                      {comm.name}
                    </p>
                    <p className="text-[11px] text-[var(--riven-text-muted)]">
                      {comm.memberCount} {comm.memberCount === 1 ? 'member' : 'members'}
                    </p>
                  </div>
                  <Link
                    to={`/communities/${encodeURIComponent(comm.id)}`}
                    className="inline-flex items-center gap-1 text-xs font-medium text-[var(--riven-accent)] hover:underline shrink-0"
                  >
                    <span>Manage</span>
                    <ArrowRight className="size-3.5" />
                  </Link>
                </li>
              ))}
            </ul>

            <div className="flex justify-end">
              <Button
                type="button"
                variant="secondary"
                size="sm"
                leftIcon={<RefreshCw className="size-3.5" />}
                onClick={() => void loadStatus()}
              >
                Re-check ownership
              </Button>
            </div>
          </div>
        )}

        {feedback && (
          <div
            role="status"
            className="px-3.5 py-2.5 rounded-[var(--riven-radius-md)] border border-[var(--riven-accent)]/40 bg-[var(--riven-accent-soft)] text-xs text-[var(--riven-text-primary)]"
          >
            {feedback}
          </div>
        )}

        {storageCleanupSummary && (
          <div className="px-3.5 py-2.5 rounded-[var(--riven-radius-md)] border border-[var(--riven-border)] bg-[var(--riven-bg-subtle)] text-xs text-[var(--riven-text-secondary)]">
            {storageCleanupSummary}
          </div>
        )}

        {error && (
          <div
            role="alert"
            className="px-3.5 py-2.5 rounded-[var(--riven-radius-md)] border border-[var(--riven-danger)]/40 bg-[var(--riven-danger-soft)] text-xs text-[var(--riven-danger)]"
          >
            {error}
          </div>
        )}

        {/* Confirmation Form */}
        {!hasBlockers && (
          <div className="flex flex-col gap-4 pt-2 border-t border-[var(--riven-border)]">
            <label className="flex items-start gap-2.5 cursor-pointer">
              <input
                type="checkbox"
                checked={acknowledged}
                onChange={(e) => setAcknowledged(e.target.checked)}
                className="mt-0.5 size-4 rounded border-[var(--riven-border-strong)] accent-[var(--riven-danger)]"
              />
              <span className="text-xs text-[var(--riven-text-secondary)] leading-relaxed">
                I understand that account deletion cannot be undone, that my personal data and login will be removed, and that the documented retention exceptions apply.
              </span>
            </label>

            <div className="max-w-sm">
              <Input
                label='Type "DELETE" to confirm'
                value={confirmationText}
                onChange={(e) => setConfirmationText(e.target.value)}
                placeholder="DELETE"
                autoComplete="off"
              />
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <p className="text-[11px] text-[var(--riven-text-muted)]">
                {recentAuthValid
                  ? 'Identity verified within the last 10 minutes.'
                  : 'You will be asked to re-authenticate before deletion runs.'}
              </p>
              <Button
                type="button"
                variant="danger"
                size="md"
                disabled={!readyToSubmit}
                loading={running || finalizingAuth}
                leftIcon={<Trash2 className="size-4" />}
                onClick={handleStart}
                className="w-full sm:w-auto min-h-[42px]"
              >
                {finalizingAuth ? 'Finishing removal...' : 'Delete my account'}
              </Button>
            </div>
          </div>
        )}
      </Surface>

      {/* Deletion Status & Stages */}
      {job && (
        <Surface padding="md" className="flex flex-col gap-4">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[var(--riven-border)]">
            <div>
              <h3 className="text-sm font-semibold text-[var(--riven-text-primary)]">
                Deletion job status
              </h3>
              <p className="text-[11px] font-mono text-[var(--riven-text-muted)]">
                {job.id} · {job.status.replace(/_/g, ' ')} · {job.progress}%
              </p>
            </div>
            <div className="flex items-center gap-2">
              {job.processingStage === 'awaiting_auth_deletion' && !job.authDeleted && (
                <Button
                  type="button"
                  variant="danger"
                  size="sm"
                  loading={finalizingAuth}
                  onClick={() => void finishClientCleanupAndAuthDelete(pendingStoragePaths)}
                >
                  Finish login deletion
                </Button>
              )}
              {(job.status === 'failed' || job.status === 'partially_completed') && (
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  loading={running}
                  leftIcon={<RefreshCw className="size-3.5" />}
                  onClick={() => {
                    if (!recentAuthValid) {
                      setPendingMode('retry');
                      setReauthOpen(true);
                    } else {
                      void executeRetry();
                    }
                  }}
                >
                  Retry stages
                </Button>
              )}
            </div>
          </div>

          <ul className="divide-y divide-[var(--riven-border)]">
            {(job.stages || []).map((stage) => (
              <li key={stage.id} className="py-2.5 flex items-start gap-2.5">
                <div className="mt-0.5">
                  <StageIcon status={stage.status} />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs font-semibold text-[var(--riven-text-primary)]">
                      {stage.label}
                    </p>
                    <span
                      className={cn(
                        'text-[10px] font-mono uppercase shrink-0',
                        stage.status === 'completed' && 'text-[var(--riven-accent)]',
                        stage.status === 'failed' && 'text-[var(--riven-danger)]',
                        stage.status === 'retention_exception' && 'text-[var(--riven-warning)]',
                        (stage.status === 'pending' ||
                          stage.status === 'skipped' ||
                          stage.status === 'processing') &&
                          'text-[var(--riven-text-muted)]'
                      )}
                    >
                      {stage.status.replace(/_/g, ' ')}
                    </span>
                  </div>
                  {stage.detail && (
                    <p className="text-[11px] text-[var(--riven-text-muted)] mt-0.5 leading-snug">
                      {stage.detail}
                    </p>
                  )}
                </div>
              </li>
            ))}
          </ul>

          {job.retentionExceptions && job.retentionExceptions.length > 0 && (
            <div className="pt-3 border-t border-[var(--riven-border)]">
              <p className="text-xs font-semibold text-[var(--riven-text-primary)] mb-1.5">
                Active retention exceptions
              </p>
              <ul className="space-y-1 text-[11px] text-[var(--riven-text-muted)] list-disc list-inside">
                {job.retentionExceptions.map((item, idx) => (
                  <li key={idx}>{item}</li>
                ))}
              </ul>
            </div>
          )}
        </Surface>
      )}

      <ReauthDialog
        open={reauthOpen}
        onClose={() => {
          setReauthOpen(false);
          setPendingMode(null);
        }}
        title="Verify identity to delete account"
        description="Account deletion is irreversible. Confirm your identity to continue."
        onAuthenticated={async () => {
          onAuthRefreshed();
          const mode = pendingMode;
          setPendingMode(null);
          if (mode === 'request') {
            await executeRequestDeletion();
          } else if (mode === 'retry') {
            await executeRetry();
          } else if (mode === 'finalize_auth') {
            await finishClientCleanupAndAuthDelete(pendingStoragePaths);
          }
        }}
      />
    </div>
  );
}
