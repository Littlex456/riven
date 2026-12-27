import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Clock,
  Download,
  FileArchive,
  FileCode2,
  FileJson,
  Loader2,
  RefreshCw,
  ShieldAlert,
  Trash2,
} from 'lucide-react';
import { Button } from '../../components/ui/Button';
import { Surface } from '../../components/ui/Surface';
import { ReauthDialog } from '../../components/privacy/ReauthDialog';
import { EXPORT_CATEGORY_OPTIONS } from '../../constants/dataInventory';
import { cn } from '../../lib/utilities/cn';
import {
  createDataExport,
  deleteOrCancelExport,
  downloadExportArchive,
  fetchExportHistory,
  formatBytes,
  formatIsoDateTime,
  PrivacyApiError,
} from '../../services/privacyService';
import type {
  DataExportCategoryId,
  DataExportFormat,
  DataExportJob,
  DataExportStatus,
} from '../../types/domain';

const ALL_CATEGORY_IDS: DataExportCategoryId[] = EXPORT_CATEGORY_OPTIONS.map((c) => c.id);

const FORMAT_OPTIONS: ReadonlyArray<{
  id: DataExportFormat;
  label: string;
  description: string;
  icon: typeof FileArchive;
}> = [
  {
    id: 'zip',
    label: 'ZIP Archive',
    description: 'Recommended — includes structured JSON and a readable HTML report.',
    icon: FileArchive,
  },
  {
    id: 'json',
    label: 'JSON only',
    description: 'Machine-readable structured data for backups or portability.',
    icon: FileJson,
  },
  {
    id: 'html',
    label: 'Readable HTML',
    description: 'Single offline document escaped safely for viewing in any browser.',
    icon: FileCode2,
  },
];

const STATUS_META: Record<
  DataExportStatus,
  { label: string; tone: 'neutral' | 'accent' | 'warning' | 'danger' }
> = {
  requested: { label: 'Queued', tone: 'accent' },
  processing: { label: 'Processing', tone: 'accent' },
  ready: { label: 'Ready', tone: 'accent' },
  failed: { label: 'Failed', tone: 'danger' },
  expired: { label: 'Expired', tone: 'warning' },
  cancelled: { label: 'Cancelled', tone: 'neutral' },
};

export interface DataExportSectionProps {
  recentAuthValid: boolean;
  onAuthRefreshed: () => void;
}

export function DataExportSection({ recentAuthValid, onAuthRefreshed }: DataExportSectionProps) {
  const [selected, setSelected] = useState<DataExportCategoryId[]>(ALL_CATEGORY_IDS);
  const [format, setFormat] = useState<DataExportFormat>('zip');
  const [exportsList, setExportsList] = useState<DataExportJob[]>([]);
  const [loadingHistory, setLoadingHistory] = useState(true);
  const [creating, setCreating] = useState(false);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [removingId, setRemovingId] = useState<string | null>(null);
  const [reauthOpen, setReauthOpen] = useState(false);
  const [pendingAction, setPendingAction] = useState<{
    categories: DataExportCategoryId[];
    format: DataExportFormat;
  } | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadHistory = useCallback(async () => {
    try {
      const res = await fetchExportHistory();
      setExportsList(res.exports || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load export history.');
    } finally {
      setLoadingHistory(false);
    }
  }, []);

  useEffect(() => {
    void loadHistory();
  }, [loadHistory]);

  const hasActiveJob = exportsList.some(
    (j) => j.status === 'requested' || j.status === 'processing'
  );

  useEffect(() => {
    if (!hasActiveJob) return;
    const id = window.setInterval(() => {
      void loadHistory();
    }, 2500);
    return () => window.clearInterval(id);
  }, [hasActiveJob, loadHistory]);

  const toggleCategory = (id: DataExportCategoryId) => {
    setSelected((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const executeCreate = async (categories: DataExportCategoryId[], exportFormat: DataExportFormat) => {
    setError(null);
    setFeedback(null);
    setCreating(true);
    try {
      const res = await createDataExport({
        selectedCategories: categories,
        format: exportFormat,
      });
      setExportsList((prev) => [res.job, ...prev.filter((j) => j.id !== res.job.id)]);
      setFeedback('Export queued. You will also receive a notification when it is ready.');
      void loadHistory();
    } catch (err) {
      if (err instanceof PrivacyApiError && err.code === 'REAUTH_REQUIRED') {
        setPendingAction({ categories, format: exportFormat });
        setReauthOpen(true);
      } else {
        setError(err instanceof Error ? err.message : 'Unable to start data export.');
      }
    } finally {
      setCreating(false);
    }
  };

  const handleRequestExport = () => {
    if (selected.length === 0) {
      setError('Select at least one data category to export.');
      return;
    }
    if (!recentAuthValid) {
      setPendingAction({ categories: selected, format });
      setReauthOpen(true);
      return;
    }
    void executeCreate(selected, format);
  };

  const handleDownload = async (job: DataExportJob) => {
    setError(null);
    setDownloadingId(job.id);
    try {
      await downloadExportArchive(job);
      setFeedback('Download started.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to download export archive.');
      void loadHistory();
    } finally {
      setDownloadingId(null);
    }
  };

  const handleDeleteOrCancel = async (job: DataExportJob) => {
    setError(null);
    setRemovingId(job.id);
    try {
      await deleteOrCancelExport(job.id);
      setExportsList((prev) => prev.filter((j) => j.id !== job.id));
      setFeedback(
        job.status === 'requested' || job.status === 'processing'
          ? 'Export cancelled.'
          : 'Export deleted from server storage.'
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to remove export.');
    } finally {
      setRemovingId(null);
    }
  };

  const handleRetry = (job: DataExportJob) => {
    const categories =
      job.selectedCategories?.length > 0 ? job.selectedCategories : ALL_CATEGORY_IDS;
    const fmt = job.format || 'zip';
    if (!recentAuthValid) {
      setPendingAction({ categories, format: fmt });
      setReauthOpen(true);
      return;
    }
    void executeCreate(categories, fmt);
  };

  return (
    <div className="flex flex-col gap-5">
      <Surface padding="md" className="flex flex-col gap-5">
        <div className="pb-4 border-b border-[var(--riven-border)]">
          <h2 className="text-base font-semibold text-[var(--riven-text-primary)]">
            Download a copy of your data
          </h2>
          <p className="text-xs text-[var(--riven-text-muted)] mt-1 leading-relaxed">
            Exports are generated asynchronously on the server and expire automatically after 24 hours. Download links are signed and restricted exclusively to your authenticated session.
          </p>
        </div>

        <div className="flex items-start gap-2.5 p-3 rounded-[var(--riven-radius-md)] border border-[var(--riven-border)] bg-[var(--riven-bg-subtle)] text-xs text-[var(--riven-text-secondary)]">
          <ShieldAlert className="size-4 text-[var(--riven-accent)] shrink-0 mt-0.5" aria-hidden="true" />
          <p>
            For privacy and security, exports never include passwords, auth tokens, raw push tokens, other users&apos; private info, raw embedding vectors from shared memories, or expired Moments.
          </p>
        </div>

        {feedback && (
          <div
            role="status"
            className="px-3.5 py-2.5 rounded-[var(--riven-radius-md)] border border-[var(--riven-accent)]/40 bg-[var(--riven-accent-soft)] text-xs text-[var(--riven-text-primary)]"
          >
            {feedback}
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

        {/* Categories */}
        <div className="flex flex-col gap-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-[var(--riven-text-muted)]">
              Select categories ({selected.length}/{ALL_CATEGORY_IDS.length})
            </h3>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setSelected(ALL_CATEGORY_IDS)}
                className="text-xs font-medium text-[var(--riven-accent)] hover:underline cursor-pointer"
              >
                Select all
              </button>
              <span className="text-[var(--riven-border-strong)]">·</span>
              <button
                type="button"
                onClick={() => setSelected([])}
                className="text-xs font-medium text-[var(--riven-text-muted)] hover:text-[var(--riven-text-primary)] cursor-pointer"
              >
                Clear
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {EXPORT_CATEGORY_OPTIONS.map((cat) => {
              const checked = selected.includes(cat.id);
              return (
                <button
                  key={cat.id}
                  type="button"
                  role="checkbox"
                  aria-checked={checked}
                  onClick={() => toggleCategory(cat.id)}
                  className={cn(
                    'p-3 rounded-[var(--riven-radius-md)] border text-left transition-colors cursor-pointer flex items-start gap-2.5',
                    checked
                      ? 'border-[var(--riven-accent)] bg-[var(--riven-accent-soft)]'
                      : 'border-[var(--riven-border)] bg-[var(--riven-bg-surface)] hover:bg-[var(--riven-bg-subtle)]'
                  )}
                >
                  <span
                    aria-hidden="true"
                    className={cn(
                      'mt-0.5 size-4 rounded-[4px] border shrink-0 inline-flex items-center justify-center',
                      checked
                        ? 'border-[var(--riven-accent)] bg-[var(--riven-accent)] text-[var(--riven-accent-ink)]'
                        : 'border-[var(--riven-border-strong)] bg-[var(--riven-bg-surface)]'
                    )}
                  >
                    {checked && <Check className="size-3" />}
                  </span>
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-[var(--riven-text-primary)]">
                      {cat.label}
                    </p>
                    <p className="text-[11px] text-[var(--riven-text-muted)] mt-0.5 leading-snug">
                      {cat.description}
                    </p>
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Format */}
        <div className="flex flex-col gap-2.5 pt-2 border-t border-[var(--riven-border)]">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-[var(--riven-text-muted)]">
            Export format
          </h3>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            {FORMAT_OPTIONS.map((opt) => {
              const Icon = opt.icon;
              const active = format === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setFormat(opt.id)}
                  className={cn(
                    'p-3 rounded-[var(--riven-radius-md)] border text-left transition-colors cursor-pointer flex flex-col gap-1',
                    active
                      ? 'border-[var(--riven-accent)] bg-[var(--riven-accent-soft)]'
                      : 'border-[var(--riven-border)] bg-[var(--riven-bg-surface)] hover:bg-[var(--riven-bg-subtle)]'
                  )}
                >
                  <div className="flex items-center gap-2">
                    <Icon className="size-4 text-[var(--riven-accent)] shrink-0" aria-hidden="true" />
                    <span className="text-xs font-semibold text-[var(--riven-text-primary)]">
                      {opt.label}
                    </span>
                  </div>
                  <p className="text-[11px] text-[var(--riven-text-muted)] leading-snug">
                    {opt.description}
                  </p>
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pt-2 border-t border-[var(--riven-border)]">
          <p className="text-[11px] text-[var(--riven-text-muted)]">
            {recentAuthValid
              ? 'Recent identity verification active.'
              : 'You will be asked to confirm your identity before the export starts.'}
          </p>
          <Button
            type="button"
            size="md"
            loading={creating}
            leftIcon={<Download className="size-4" />}
            onClick={handleRequestExport}
            className="w-full sm:w-auto min-h-[42px]"
          >
            Request export
          </Button>
        </div>
      </Surface>

      {/* Export History */}
      <Surface padding="md" className="flex flex-col gap-4">
        <div className="flex items-center justify-between gap-3 pb-3 border-b border-[var(--riven-border)]">
          <div>
            <h3 className="text-sm font-semibold text-[var(--riven-text-primary)]">
              Export history
            </h3>
            <p className="text-xs text-[var(--riven-text-muted)]">
              Available archives expire automatically after 24 hours.
            </p>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => void loadHistory()}
            leftIcon={<RefreshCw className="size-3.5" />}
          >
            Refresh
          </Button>
        </div>

        {loadingHistory ? (
          <div className="py-6 flex items-center justify-center gap-2 text-xs text-[var(--riven-text-muted)]">
            <Loader2 className="size-4 animate-spin" />
            <span>Loading export history...</span>
          </div>
        ) : exportsList.length === 0 ? (
          <p className="text-xs text-[var(--riven-text-muted)] py-3">
            No data exports requested yet.
          </p>
        ) : (
          <ul className="divide-y divide-[var(--riven-border)]">
            {exportsList.map((job) => {
              const meta = STATUS_META[job.status] ?? STATUS_META.failed;
              const isActive = job.status === 'requested' || job.status === 'processing';
              const isReady = job.status === 'ready';
              return (
                <li key={job.id} className="py-3.5 flex flex-col gap-2.5">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-xs font-semibold text-[var(--riven-text-primary)] uppercase">
                          {job.format}
                        </span>
                        <span
                          className={cn(
                            'text-[11px] font-medium px-1.5 py-0.5 rounded-[var(--riven-radius-sm)] border',
                            meta.tone === 'accent' &&
                              'border-[var(--riven-accent)]/40 text-[var(--riven-accent)] bg-[var(--riven-accent-soft)]',
                            meta.tone === 'danger' &&
                              'border-[var(--riven-danger)]/40 text-[var(--riven-danger)] bg-[var(--riven-danger-soft)]',
                            meta.tone === 'warning' &&
                              'border-[var(--riven-warning)]/40 text-[var(--riven-warning)] bg-[var(--riven-warning-soft)]',
                            meta.tone === 'neutral' &&
                              'border-[var(--riven-border)] text-[var(--riven-text-muted)] bg-[var(--riven-bg-subtle)]'
                          )}
                        >
                          {meta.label}
                        </span>
                        {job.fileSizeBytes > 0 && (
                          <span className="text-[11px] font-mono tabular-nums text-[var(--riven-text-muted)]">
                            {formatBytes(job.fileSizeBytes)}
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-[var(--riven-text-muted)] mt-1">
                        Requested {formatIsoDateTime(job.createdAt)} ·{' '}
                        {job.selectedCategories?.length ?? 0} categories
                      </p>
                      {job.statusMessage && (
                        <p className="text-xs text-[var(--riven-text-secondary)] mt-0.5">
                          {job.statusMessage}
                        </p>
                      )}
                      {isReady && job.expiresAt ? (
                        <p className="text-[11px] text-[var(--riven-text-muted)] mt-0.5 inline-flex items-center gap-1">
                          <Clock className="size-3" aria-hidden="true" />
                          <span>Expires {formatIsoDateTime(job.expiresAt)}</span>
                        </p>
                      ) : null}
                      {job.status === 'failed' && job.errorMessage && (
                        <p className="text-xs text-[var(--riven-danger)] mt-1 inline-flex items-center gap-1">
                          <AlertTriangle className="size-3.5 shrink-0" aria-hidden="true" />
                          <span>{job.errorMessage}</span>
                        </p>
                      )}
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      {isReady && (
                        <Button
                          type="button"
                          size="sm"
                          loading={downloadingId === job.id}
                          leftIcon={<Download className="size-3.5" />}
                          onClick={() => void handleDownload(job)}
                        >
                          Download
                        </Button>
                      )}
                      {(job.status === 'failed' || job.status === 'expired') && (
                        <Button
                          type="button"
                          variant="secondary"
                          size="sm"
                          leftIcon={<RefreshCw className="size-3.5" />}
                          onClick={() => handleRetry(job)}
                        >
                          Retry
                        </Button>
                      )}
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        loading={removingId === job.id}
                        aria-label={isActive ? 'Cancel export' : 'Delete export'}
                        onClick={() => void handleDeleteOrCancel(job)}
                        className="text-[var(--riven-danger)] hover:bg-[var(--riven-danger-soft)]"
                      >
                        <Trash2 className="size-3.5" />
                      </Button>
                    </div>
                  </div>

                  {isActive && (
                    <div className="w-full h-1.5 rounded-full bg-[var(--riven-bg-subtle)] overflow-hidden">
                      <div
                        className="h-full bg-[var(--riven-accent)] transition-all duration-300"
                        style={{ width: `${Math.max(8, Math.min(100, job.progress || 10))}%` }}
                      />
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </Surface>

      <ReauthDialog
        open={reauthOpen}
        onClose={() => {
          setReauthOpen(false);
          setPendingAction(null);
        }}
        title="Verify identity to export data"
        description="Data exports include personal account information. Confirm your identity to continue."
        onAuthenticated={async () => {
          onAuthRefreshed();
          if (pendingAction) {
            const action = pendingAction;
            setPendingAction(null);
            await executeCreate(action.categories, action.format);
          }
        }}
      />
    </div>
  );
}
