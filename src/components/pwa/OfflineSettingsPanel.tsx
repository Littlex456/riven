import { useCallback, useEffect, useState } from 'react';
import { HardDrive, RefreshCw, Trash2, Wifi, WifiOff } from 'lucide-react';
import { Button } from '../ui/Button';
import { Surface } from '../ui/Surface';
import { PWAInstallButton } from './PWAInstallButton';
import { useOnlineStatus } from '../../hooks/useOnlineStatus';
import { useServiceWorkerUpdate } from '../../hooks/useServiceWorkerUpdate';
import {
  getAccountStorageSummary,
  OFFLINE_MEDIA_MAX_BYTES,
  type OfflineStorageSummary,
} from '../../lib/offline/offlineDb';
import {
  clearRuntimeCachesAndOfflineMedia,
  syncOutboxForUser,
} from '../../services/outboxService';

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function OfflineSettingsPanel({
  ownerUid,
  senderName,
  readReceiptsEnabled,
}: {
  ownerUid: string;
  senderName: string;
  readReceiptsEnabled: boolean;
}) {
  const { isOnline } = useOnlineStatus();
  const { isRegistered, updateAvailable, applying, checkForUpdates, applyUpdate } =
    useServiceWorkerUpdate();
  const [summary, setSummary] = useState<OfflineStorageSummary | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const loadSummary = useCallback(async () => {
    if (!ownerUid) return;
    const next = await getAccountStorageSummary(ownerUid);
    setSummary(next);
  }, [ownerUid]);

  useEffect(() => {
    void loadSummary();
  }, [loadSummary]);

  const handleSyncNow = async () => {
    if (!ownerUid || !isOnline) return;
    setSyncing(true);
    setNotice(null);
    try {
      await syncOutboxForUser({
        ownerUid,
        senderName,
        readReceiptsEnabled,
        force: true,
      });
      await loadSummary();
      setNotice('Outbox sync check complete.');
    } finally {
      setSyncing(false);
    }
  };

  const handleClearCaches = async () => {
    setClearing(true);
    setNotice(null);
    try {
      await clearRuntimeCachesAndOfflineMedia(ownerUid);
      await loadSummary();
      setNotice('Cached offline media and runtime asset caches cleared.');
    } finally {
      setClearing(false);
    }
  };

  const handleCheckUpdate = async () => {
    setCheckingUpdate(true);
    setNotice(null);
    try {
      const hasUpdate = await checkForUpdates();
      setNotice(
        hasUpdate
          ? 'A newer version of RIVEN is ready. Click Update now to apply it.'
          : 'You are running the latest version available.'
      );
    } finally {
      setCheckingUpdate(false);
    }
  };

  return (
    <Surface padding="md" className="flex flex-col gap-5">
      <div className="pb-4 border-b border-[var(--riven-border)] flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <HardDrive className="size-4 text-[var(--riven-accent)]" aria-hidden="true" />
          <div>
            <h2 className="text-base font-semibold text-[var(--riven-text-primary)]">
              App Install &amp; Offline Storage
            </h2>
            <p className="text-xs text-[var(--riven-text-muted)] mt-0.5">
              Account-scoped drafts, queued text messages, and app shell updates.
            </p>
          </div>
        </div>
        <span className="inline-flex items-center gap-1.5 text-xs font-mono text-[var(--riven-text-secondary)]">
          {isOnline ? (
            <>
              <Wifi className="size-3.5 text-[var(--riven-success)]" aria-hidden="true" />
              Online
            </>
          ) : (
            <>
              <WifiOff className="size-3.5 text-[var(--riven-warning)]" aria-hidden="true" />
              Offline
            </>
          )}
        </span>
      </div>

      {notice && (
        <p
          role="status"
          className="px-3 py-2 rounded-[var(--riven-radius-sm)] border border-[var(--riven-border)] bg-[var(--riven-bg-subtle)] text-xs text-[var(--riven-text-primary)]"
        >
          {notice}
        </p>
      )}

      <PWAInstallButton variant="settings" />

      <div className="pt-4 border-t border-[var(--riven-border)] flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="text-sm font-medium text-[var(--riven-text-primary)]">
            App shell &amp; updates
          </p>
          <p className="text-xs text-[var(--riven-text-muted)] mt-0.5">
            {isRegistered
              ? updateAvailable
                ? 'An updated version of RIVEN is waiting to install.'
                : 'Offline app shell is active. Private conversations and API tokens are never stored in public cache.'
              : 'Service worker offline shell is not active in this browser session.'}
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {updateAvailable ? (
            <Button
              type="button"
              variant="primary"
              size="sm"
              loading={applying}
              leftIcon={<RefreshCw className="size-3.5" />}
              onClick={applyUpdate}
            >
              Update now
            </Button>
          ) : (
            <Button
              type="button"
              variant="secondary"
              size="sm"
              loading={checkingUpdate}
              disabled={!isRegistered || !isOnline}
              leftIcon={<RefreshCw className="size-3.5" />}
              onClick={() => void handleCheckUpdate()}
            >
              Check updates
            </Button>
          )}
        </div>
      </div>

      <div className="pt-4 border-t border-[var(--riven-border)] grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div className="p-3 rounded-[var(--riven-radius-md)] border border-[var(--riven-border)] bg-[var(--riven-bg-canvas)]">
          <p className="text-[11px] text-[var(--riven-text-muted)]">Saved drafts</p>
          <p className="text-base font-mono font-semibold text-[var(--riven-text-primary)] mt-0.5 tabular-nums">
            {summary?.draftCount ?? 0}
          </p>
        </div>
        <div className="p-3 rounded-[var(--riven-radius-md)] border border-[var(--riven-border)] bg-[var(--riven-bg-canvas)]">
          <p className="text-[11px] text-[var(--riven-text-muted)]">Queued messages</p>
          <p className="text-base font-mono font-semibold text-[var(--riven-text-primary)] mt-0.5 tabular-nums">
            {summary?.queuedCount ?? 0}
          </p>
        </div>
        <div className="p-3 rounded-[var(--riven-radius-md)] border border-[var(--riven-border)] bg-[var(--riven-bg-canvas)]">
          <p className="text-[11px] text-[var(--riven-text-muted)]">Failed sends</p>
          <p className="text-base font-mono font-semibold text-[var(--riven-text-primary)] mt-0.5 tabular-nums">
            {summary?.failedCount ?? 0}
          </p>
        </div>
        <div className="p-3 rounded-[var(--riven-radius-md)] border border-[var(--riven-border)] bg-[var(--riven-bg-canvas)]">
          <p className="text-[11px] text-[var(--riven-text-muted)]">Saved media</p>
          <p className="text-base font-mono font-semibold text-[var(--riven-text-primary)] mt-0.5 tabular-nums">
            {formatBytes(summary?.offlineMediaBytes ?? 0)}
          </p>
        </div>
      </div>

      {summary && summary.browserUsageBytes !== null && summary.browserQuotaBytes !== null && (
        <p className="text-[11px] font-mono text-[var(--riven-text-muted)]">
          Browser storage used: {formatBytes(summary.browserUsageBytes)} of{' '}
          {formatBytes(summary.browserQuotaBytes)} · Offline media cap:{' '}
          {formatBytes(OFFLINE_MEDIA_MAX_BYTES)} (auto-expires after 7 days)
        </p>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
        <Button
          type="button"
          variant="secondary"
          size="sm"
          loading={syncing}
          disabled={!isOnline}
          leftIcon={<RefreshCw className="size-3.5" />}
          onClick={() => void handleSyncNow()}
        >
          Sync queued messages
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          loading={clearing}
          leftIcon={<Trash2 className="size-3.5" />}
          onClick={() => void handleClearCaches()}
          className="text-[var(--riven-danger)] hover:bg-[var(--riven-danger-soft)]"
        >
          Clear cached media
        </Button>
      </div>

      <div className="pt-4 border-t border-[var(--riven-border)]">
        <p className="text-xs font-semibold text-[var(--riven-text-primary)] mb-1.5">
          Features that always require internet
        </p>
        <p className="text-xs text-[var(--riven-text-muted)] leading-relaxed">
          Live voice and video calls, Live Rooms, RIVEN AI assistant and semantic memory search,
          server-side discovery search, community moderation and permission changes, binary file
          and voice uploads, real-time presence, and account security actions.
        </p>
      </div>
    </Surface>
  );
}
