import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  ClipboardList,
  Flag,
  RefreshCw,
  Scale,
  ShieldAlert,
  ShieldCheck,
  UserX,
} from 'lucide-react';
import { LoadingState } from '../../components/feedback/LoadingState';
import { Button } from '../../components/ui/Button';
import { Dialog } from '../../components/ui/Dialog';
import { Input } from '../../components/ui/Input';
import { Surface } from '../../components/ui/Surface';
import { useDocumentTitle } from '../../hooks/useDocumentTitle';
import {
  checkPlatformAdminStatus,
  fetchModerationOverview,
  performUserModerationAction,
  reviewModerationAppeal,
  updateModerationReport,
  type AdminReportRecord,
  type ModerationActionRecord,
  type ModerationAppealRecord,
  type ModerationReportStatus,
} from '../../services/moderationService';

type ModerationTab = 'reports' | 'appeals' | 'audit';

function formatShortTime(raw?: string): string {
  if (!raw) return 'Just now';
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return raw;
  return d.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function AdminModerationPage() {
  useDocumentTitle('Platform Moderation');

  const [checkingAdmin, setCheckingAdmin] = useState(true);
  const [isAdmin, setIsAdmin] = useState(false);
  const [tab, setTab] = useState<ModerationTab>('reports');
  const [statusFilter, setStatusFilter] = useState<ModerationReportStatus | 'all'>('open');

  const [reports, setReports] = useState<AdminReportRecord[]>([]);
  const [appeals, setAppeals] = useState<ModerationAppealRecord[]>([]);
  const [actions, setActions] = useState<ModerationActionRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  // Action modal state
  const [actionTarget, setActionTarget] = useState<{
    uid: string;
    reportId?: string;
    action: 'warn' | 'suspend' | 'restore';
  } | null>(null);
  const [actionReason, setActionReason] = useState('');
  const [actionNote, setActionNote] = useState('');
  const [submittingAction, setSubmittingAction] = useState(false);

  // Report resolution note modal
  const [reportTarget, setReportTarget] = useState<{
    report: AdminReportRecord;
    status: ModerationReportStatus;
  } | null>(null);
  const [resolutionNote, setResolutionNote] = useState('');
  const [submittingReport, setSubmittingReport] = useState(false);

  // Appeal review modal
  const [appealTarget, setAppealTarget] = useState<{
    appeal: ModerationAppealRecord;
    status: 'approved' | 'denied';
  } | null>(null);
  const [appealNote, setAppealNote] = useState('');
  const [submittingAppeal, setSubmittingAppeal] = useState(false);

  const loadQueue = useCallback(async (filter: ModerationReportStatus | 'all') => {
    setLoading(true);
    setError(null);
    try {
      const data = await fetchModerationOverview(filter);
      setReports(data.reports);
      setAppeals(data.appeals);
      setActions(data.actions);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load moderation queue.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    void (async () => {
      const ok = await checkPlatformAdminStatus();
      if (!active) return;
      setIsAdmin(ok);
      setCheckingAdmin(false);
    })();
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (isAdmin) {
      void loadQueue(statusFilter);
    }
  }, [isAdmin, statusFilter, loadQueue]);

  const handleConfirmReportUpdate = async () => {
    if (!reportTarget) return;
    setSubmittingReport(true);
    setError(null);
    setFeedback(null);
    try {
      await updateModerationReport(reportTarget.report.id, {
        status: reportTarget.status,
        resolutionNote: resolutionNote.trim(),
      });
      setFeedback(`Report updated to ${reportTarget.status}.`);
      setReportTarget(null);
      setResolutionNote('');
      await loadQueue(statusFilter);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update report.');
    } finally {
      setSubmittingReport(false);
    }
  };

  const handleConfirmUserAction = async () => {
    if (!actionTarget) return;
    if (actionReason.trim().length < 2) {
      setError('Please enter a brief reason (at least 2 characters).');
      return;
    }
    setSubmittingAction(true);
    setError(null);
    setFeedback(null);
    try {
      await performUserModerationAction(actionTarget.uid, {
        action: actionTarget.action,
        reason: actionReason.trim(),
        note: actionNote.trim(),
        reportId: actionTarget.reportId,
      });
      setFeedback(`Action "${actionTarget.action}" applied and logged.`);
      setActionTarget(null);
      setActionReason('');
      setActionNote('');
      await loadQueue(statusFilter);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to apply moderation action.');
    } finally {
      setSubmittingAction(false);
    }
  };

  const handleConfirmAppealReview = async () => {
    if (!appealTarget) return;
    setSubmittingAppeal(true);
    setError(null);
    setFeedback(null);
    try {
      await reviewModerationAppeal(appealTarget.appeal.id, {
        status: appealTarget.status,
        resolutionNote: appealNote.trim(),
      });
      setFeedback(
        appealTarget.status === 'approved'
          ? 'Appeal approved and account restored if suspended.'
          : 'Appeal denied and decision logged.'
      );
      setAppealTarget(null);
      setAppealNote('');
      await loadQueue(statusFilter);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to review appeal.');
    } finally {
      setSubmittingAppeal(false);
    }
  };

  if (checkingAdmin) {
    return (
      <div className="max-w-5xl mx-auto px-4 py-12">
        <LoadingState label="Verifying administrator access..." />
      </div>
    );
  }

  if (!isAdmin) {
    return (
      <div className="max-w-2xl mx-auto px-4 py-12">
        <Surface padding="lg" className="flex flex-col items-start gap-4">
          <div className="size-10 rounded-[var(--riven-radius-md)] bg-[var(--riven-danger)]/15 text-[var(--riven-danger)] inline-flex items-center justify-center">
            <ShieldAlert className="size-5" aria-hidden="true" />
          </div>
          <div>
            <h1 className="text-lg font-semibold text-[var(--riven-text-primary)]">
              Administrator access required
            </h1>
            <p className="mt-1 text-sm text-[var(--riven-text-secondary)] leading-relaxed">
              This area is restricted to authorized RIVEN platform administrators.
            </p>
          </div>
          <Link
            to="/you"
            className="inline-flex items-center gap-1.5 text-sm font-medium text-[var(--riven-accent)] hover:underline"
          >
            <ArrowLeft className="size-4" aria-hidden="true" />
            <span>Back to Settings</span>
          </Link>
        </Surface>
      </div>
    );
  }

  return (
    <div className="max-w-5xl mx-auto px-4 py-6 pb-24 flex flex-col gap-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-start gap-3">
          <div className="size-10 rounded-[var(--riven-radius-md)] bg-[var(--riven-accent)]/15 text-[var(--riven-accent)] inline-flex items-center justify-center shrink-0">
            <ShieldCheck className="size-5" aria-hidden="true" />
          </div>
          <div>
            <h1 className="text-xl font-semibold text-[var(--riven-text-primary)]">
              Platform Moderation Console
            </h1>
            <p className="text-xs text-[var(--riven-text-secondary)] mt-0.5">
              Review reports, enforce account actions, process suspension appeals, and inspect the audit trail.
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <Link
            to="/you"
            className="inline-flex items-center gap-1.5 min-h-[36px] px-3 rounded-[var(--riven-radius-md)] border border-[var(--riven-border)] text-xs font-medium text-[var(--riven-text-primary)] hover:bg-[var(--riven-bg-surface-muted)]"
          >
            <ArrowLeft className="size-3.5" aria-hidden="true" />
            <span>Settings</span>
          </Link>
          <Button
            variant="secondary"
            size="sm"
            loading={loading}
            leftIcon={<RefreshCw className="size-3.5" />}
            onClick={() => void loadQueue(statusFilter)}
          >
            Refresh
          </Button>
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

      {feedback && (
        <div
          role="status"
          className="p-3 rounded-[var(--riven-radius-md)] border border-[var(--riven-success)]/40 bg-[var(--riven-success)]/10 text-xs text-[var(--riven-text-primary)] flex items-center gap-2"
        >
          <CheckCircle2 className="size-4 text-[var(--riven-success)] shrink-0" aria-hidden="true" />
          <span>{feedback}</span>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2 border-b border-[var(--riven-border)] pb-3">
        <button
          type="button"
          onClick={() => setTab('reports')}
          className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-[var(--riven-radius-md)] text-xs font-medium transition-colors ${
            tab === 'reports'
              ? 'bg-[var(--riven-accent)] text-[var(--riven-accent-ink)]'
              : 'text-[var(--riven-text-secondary)] hover:bg-[var(--riven-bg-surface-muted)]'
          }`}
        >
          <Flag className="size-3.5" aria-hidden="true" />
          <span>Reports ({reports.length})</span>
        </button>
        <button
          type="button"
          onClick={() => setTab('appeals')}
          className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-[var(--riven-radius-md)] text-xs font-medium transition-colors ${
            tab === 'appeals'
              ? 'bg-[var(--riven-accent)] text-[var(--riven-accent-ink)]'
              : 'text-[var(--riven-text-secondary)] hover:bg-[var(--riven-bg-surface-muted)]'
          }`}
        >
          <Scale className="size-3.5" aria-hidden="true" />
          <span>Appeals ({appeals.filter((a) => a.status === 'pending').length} pending)</span>
        </button>
        <button
          type="button"
          onClick={() => setTab('audit')}
          className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-[var(--riven-radius-md)] text-xs font-medium transition-colors ${
            tab === 'audit'
              ? 'bg-[var(--riven-accent)] text-[var(--riven-accent-ink)]'
              : 'text-[var(--riven-text-secondary)] hover:bg-[var(--riven-bg-surface-muted)]'
          }`}
        >
          <ClipboardList className="size-3.5" aria-hidden="true" />
          <span>Audit Log ({actions.length})</span>
        </button>
      </div>

      {tab === 'reports' && (
        <div className="flex flex-col gap-4">
          <div className="flex flex-wrap items-center gap-2">
            {(['open', 'reviewing', 'resolved', 'dismissed', 'all'] as const).map((status) => (
              <button
                key={status}
                type="button"
                onClick={() => setStatusFilter(status)}
                className={`px-2.5 py-1 rounded-[var(--riven-radius-sm)] text-xs font-medium border transition-colors capitalize ${
                  statusFilter === status
                    ? 'border-[var(--riven-accent)] bg-[var(--riven-accent)]/10 text-[var(--riven-text-primary)]'
                    : 'border-[var(--riven-border)] text-[var(--riven-text-secondary)] hover:bg-[var(--riven-bg-surface-muted)]'
                }`}
              >
                {status}
              </button>
            ))}
          </div>

          {reports.length === 0 ? (
            <Surface padding="md">
              <p className="text-sm text-[var(--riven-text-muted)]">
                No reports match this filter.
              </p>
            </Surface>
          ) : (
            <div className="flex flex-col gap-3">
              {reports.map((report) => (
                <Surface key={report.id} padding="md" className="flex flex-col gap-3">
                  <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-semibold text-[var(--riven-text-primary)]">
                          {report.reason}
                        </span>
                        <span className="text-[11px] font-mono px-2 py-0.5 rounded-[var(--riven-radius-sm)] bg-[var(--riven-bg-surface-muted)] text-[var(--riven-text-secondary)]">
                          {report.referenceType}
                        </span>
                        <span className="text-[11px] font-mono text-[var(--riven-text-muted)]">
                          {report.status}
                        </span>
                      </div>
                      <p className="text-xs font-mono text-[var(--riven-text-muted)] mt-1 break-all">
                        Target: {report.reportedUid} · Ref: {report.referenceId} · Reporter: {report.reporterUid}
                      </p>
                      {report.explanation && (
                        <p className="text-xs text-[var(--riven-text-secondary)] mt-2 leading-relaxed">
                          {report.explanation}
                        </p>
                      )}
                      {report.resolutionNote && (
                        <p className="text-xs text-[var(--riven-text-muted)] mt-1.5 italic">
                          Resolution note: {report.resolutionNote}
                        </p>
                      )}
                    </div>
                    <span className="text-[11px] text-[var(--riven-text-muted)] shrink-0">
                      {formatShortTime(report.createdAt)}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-[var(--riven-border)]">
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => {
                        setReportTarget({ report, status: 'reviewing' });
                        setResolutionNote(report.resolutionNote ?? '');
                      }}
                    >
                      Mark reviewing
                    </Button>
                    <Button
                      size="sm"
                      variant="primary"
                      onClick={() => {
                        setReportTarget({ report, status: 'resolved' });
                        setResolutionNote(report.resolutionNote ?? '');
                      }}
                    >
                      Resolve
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => {
                        setReportTarget({ report, status: 'dismissed' });
                        setResolutionNote(report.resolutionNote ?? '');
                      }}
                    >
                      Dismiss
                    </Button>
                    <div className="sm:ml-auto flex flex-wrap items-center gap-2">
                      <Button
                        size="sm"
                        variant="secondary"
                        leftIcon={<AlertTriangle className="size-3.5" />}
                        onClick={() => {
                          setActionTarget({ uid: report.reportedUid, reportId: report.id, action: 'warn' });
                          setActionReason(report.reason);
                          setActionNote('');
                        }}
                      >
                        Warn
                      </Button>
                      <Button
                        size="sm"
                        variant="danger"
                        leftIcon={<UserX className="size-3.5" />}
                        onClick={() => {
                          setActionTarget({ uid: report.reportedUid, reportId: report.id, action: 'suspend' });
                          setActionReason(report.reason);
                          setActionNote('');
                        }}
                      >
                        Suspend user
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => {
                          setActionTarget({ uid: report.reportedUid, reportId: report.id, action: 'restore' });
                          setActionReason('Review completed');
                          setActionNote('');
                        }}
                      >
                        Restore
                      </Button>
                    </div>
                  </div>
                </Surface>
              ))}
            </div>
          )}
        </div>
      )}

      {tab === 'appeals' && (
        <div className="flex flex-col gap-3">
          {appeals.length === 0 ? (
            <Surface padding="md">
              <p className="text-sm text-[var(--riven-text-muted)]">No suspension appeals submitted yet.</p>
            </Surface>
          ) : (
            appeals.map((appeal) => (
              <Surface key={appeal.id} padding="md" className="flex flex-col gap-3">
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-mono text-[var(--riven-text-primary)] break-all">
                        {appeal.appellantUid}
                      </span>
                      <span className="text-[11px] font-mono px-2 py-0.5 rounded-[var(--riven-radius-sm)] bg-[var(--riven-bg-surface-muted)] text-[var(--riven-text-secondary)]">
                        {appeal.status}
                      </span>
                    </div>
                    <p className="text-sm text-[var(--riven-text-secondary)] mt-2 leading-relaxed">
                      {appeal.message}
                    </p>
                    {appeal.resolutionNote && (
                      <p className="text-xs text-[var(--riven-text-muted)] mt-1.5 italic">
                        Decision note: {appeal.resolutionNote}
                      </p>
                    )}
                  </div>
                  <span className="text-[11px] text-[var(--riven-text-muted)] shrink-0">
                    {formatShortTime(appeal.createdAt)}
                  </span>
                </div>

                {appeal.status === 'pending' && (
                  <div className="flex items-center gap-2 pt-2 border-t border-[var(--riven-border)]">
                    <Button
                      size="sm"
                      variant="primary"
                      onClick={() => {
                        setAppealTarget({ appeal, status: 'approved' });
                        setAppealNote('');
                      }}
                    >
                      Approve &amp; Restore
                    </Button>
                    <Button
                      size="sm"
                      variant="danger"
                      onClick={() => {
                        setAppealTarget({ appeal, status: 'denied' });
                        setAppealNote('');
                      }}
                    >
                      Deny Appeal
                    </Button>
                  </div>
                )}
              </Surface>
            ))
          )}
        </div>
      )}

      {tab === 'audit' && (
        <Surface padding="md">
          {actions.length === 0 ? (
            <p className="text-sm text-[var(--riven-text-muted)]">No moderation actions recorded yet.</p>
          ) : (
            <ul className="divide-y divide-[var(--riven-border)]">
              {actions.map((act) => (
                <li key={act.id} className="py-3 flex flex-col sm:flex-row sm:items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-mono font-semibold text-[var(--riven-text-primary)]">
                        {act.action}
                      </span>
                      <span className="text-xs text-[var(--riven-text-secondary)]">{act.reason}</span>
                    </div>
                    <p className="text-[11px] font-mono text-[var(--riven-text-muted)] mt-0.5 break-all">
                      Target: {act.targetUid} · Actor: {act.actorUid}
                    </p>
                    {act.note && (
                      <p className="text-xs text-[var(--riven-text-secondary)] mt-1">{act.note}</p>
                    )}
                  </div>
                  <span className="text-[11px] text-[var(--riven-text-muted)] shrink-0">
                    {formatShortTime(act.createdAt)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Surface>
      )}

      <Dialog
        open={Boolean(reportTarget)}
        onClose={() => setReportTarget(null)}
        title={`Update report to ${reportTarget?.status ?? ''}`}
      >
        <div className="flex flex-col gap-3">
          <Input
            label="Resolution note (optional)"
            value={resolutionNote}
            onChange={(e) => setResolutionNote(e.target.value)}
            maxLength={600}
            placeholder="Add context for the moderation audit trail"
          />
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" size="sm" onClick={() => setReportTarget(null)}>
              Cancel
            </Button>
            <Button
              variant="primary"
              size="sm"
              loading={submittingReport}
              onClick={() => void handleConfirmReportUpdate()}
            >
              Confirm
            </Button>
          </div>
        </div>
      </Dialog>

      <Dialog
        open={Boolean(actionTarget)}
        onClose={() => setActionTarget(null)}
        title={`Confirm ${actionTarget?.action ?? ''} action`}
      >
        <div className="flex flex-col gap-3">
          <p className="text-xs font-mono text-[var(--riven-text-muted)] break-all">
            Target user: {actionTarget?.uid}
          </p>
          <Input
            label="Reason"
            value={actionReason}
            onChange={(e) => setActionReason(e.target.value)}
            maxLength={160}
            required
          />
          <Input
            label="Internal note (optional)"
            value={actionNote}
            onChange={(e) => setActionNote(e.target.value)}
            maxLength={600}
          />
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" size="sm" onClick={() => setActionTarget(null)}>
              Cancel
            </Button>
            <Button
              variant={actionTarget?.action === 'suspend' ? 'danger' : 'primary'}
              size="sm"
              loading={submittingAction}
              onClick={() => void handleConfirmUserAction()}
            >
              Apply action
            </Button>
          </div>
        </div>
      </Dialog>

      <Dialog
        open={Boolean(appealTarget)}
        onClose={() => setAppealTarget(null)}
        title={`${appealTarget?.status === 'approved' ? 'Approve' : 'Deny'} suspension appeal`}
      >
        <div className="flex flex-col gap-3">
          <Input
            label="Decision note (visible to appellant)"
            value={appealNote}
            onChange={(e) => setAppealNote(e.target.value)}
            maxLength={600}
            placeholder="Explain the review decision"
          />
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" size="sm" onClick={() => setAppealTarget(null)}>
              Cancel
            </Button>
            <Button
              variant={appealTarget?.status === 'approved' ? 'primary' : 'danger'}
              size="sm"
              loading={submittingAppeal}
              onClick={() => void handleConfirmAppealReview()}
            >
              Submit decision
            </Button>
          </div>
        </div>
      </Dialog>
    </div>
  );
}
