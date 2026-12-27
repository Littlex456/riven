import { useEffect, useMemo, useState } from 'react';
import {
  Camera,
  CheckCircle2,
  Clock,
  Eye,
  Film,
  Plus,
  RefreshCw,
  ShieldCheck,
  Trash2,
  Type,
} from 'lucide-react';
import { useSearchParams } from 'react-router-dom';
import { useFirebase } from '../../app/providers/FirebaseProvider';
import { useGestures } from '../../app/providers/GestureProvider';
import { PullToRefreshIndicator } from '../../components/gestures/PullToRefreshIndicator';
import { PageHeader } from '../../components/shared/PageHeader';
import { Avatar } from '../../components/ui/Avatar';
import { Button } from '../../components/ui/Button';
import { Dialog } from '../../components/ui/Dialog';
import { Surface } from '../../components/ui/Surface';
import { GESTURE_NEW_MOMENT_EVENT } from '../../constants/gestures';
import { usePullToRefresh } from '../../hooks/gestures/usePullToRefresh';
import { useDocumentTitle } from '../../hooks/useDocumentTitle';
import { cn } from '../../lib/utilities/cn';
import {
  deleteMoment,
  fetchMomentCleanupStatus,
  formatMomentRelativeTime,
  formatMomentTimeRemaining,
  triggerMomentCleanup,
} from '../../services/momentService';
import type { MomentCleanupStatusEntry, MomentFeedItem } from '../../types/domain';
import { MomentComposerModal } from './MomentComposerModal';
import { MomentViewerModal } from './MomentViewerModal';
import { MomentViewersDrawer } from './MomentViewersDrawer';
import { getMomentTextTheme } from './momentThemes';
import { useMomentsFeed } from './useMomentsFeed';

export function MomentsPage() {
  useDocumentTitle('Moments');
  const { profile, settings } = useFirebase();
  const enabled = Boolean(profile && profile.accountStatus === 'active');

  const {
    stacks,
    loading,
    error,
    refresh,
    handleMomentViewed,
    handleReactionUpdated,
    handleMomentRemoved,
    handleBlockedOwner,
  } = useMomentsFeed(enabled);

  const [searchParams, setSearchParams] = useSearchParams();
  const { prefs, thresholds, haptic } = useGestures();
  const [composerOpen, setComposerOpen] = useState(false);
  const [viewerOwnerUid, setViewerOwnerUid] = useState<string | null>(null);
  const [viewersTarget, setViewersTarget] = useState<MomentFeedItem | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<MomentFeedItem | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [cleanupJobs, setCleanupJobs] = useState<MomentCleanupStatusEntry[]>([]);
  const [cleaningUp, setCleaningUp] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    if (searchParams.get('compose') === '1') {
      setComposerOpen(true);
      const next = new URLSearchParams(searchParams);
      next.delete('compose');
      setSearchParams(next, { replace: true });
    }
  }, [searchParams, setSearchParams]);

  useEffect(() => {
    const onNewMoment = () => setComposerOpen(true);
    window.addEventListener(GESTURE_NEW_MOMENT_EVENT, onNewMoment);
    return () => window.removeEventListener(GESTURE_NEW_MOMENT_EVENT, onNewMoment);
  }, []);

  const pullToRefresh = usePullToRefresh({
    enabled: prefs.enabled && prefs.pullToRefreshEnabled,
    thresholdPx: thresholds.pullRefreshPx,
    onThresholdCrossed: () => haptic('light'),
    onRefresh: () => refresh(),
  });

  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  const loadCleanupJobs = async () => {
    if (!enabled) return;
    try {
      const res = await fetchMomentCleanupStatus();
      setCleanupJobs(res.jobs);
    } catch {
      // Non-blocking status check
    }
  };

  useEffect(() => {
    void loadCleanupJobs();
  }, [enabled]);

  const ownMoments = useMemo(
    () => stacks.find((s) => s.isOwnStack)?.moments ?? [],
    [stacks]
  );
  const peerStacks = useMemo(
    () => stacks.filter((s) => !s.isOwnStack),
    [stacks]
  );

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    setActionError(null);
    try {
      await deleteMoment(deleteTarget.id);
      handleMomentRemoved(deleteTarget.id);
      setDeleteTarget(null);
      void loadCleanupJobs();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to delete this Moment.');
    } finally {
      setDeleting(false);
    }
  };

  const handleRunCleanup = async () => {
    setCleaningUp(true);
    setActionError(null);
    try {
      const res = await triggerMomentCleanup();
      setCleanupJobs(res.jobs);
      await refresh();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to sweep expired Moments.');
    } finally {
      setCleaningUp(false);
    }
  };

  return (
    <div className="flex flex-col gap-6" {...pullToRefresh.handlers}>
      <PullToRefreshIndicator
        pullDistance={pullToRefresh.pullDistance}
        progress={pullToRefresh.progress}
        refreshing={pullToRefresh.refreshing}
        ready={pullToRefresh.readyToRefresh}
      />
      <PageHeader
        title="Moments"
        subtitle="Temporary photo, video, and text updates that expire automatically after 24 hours."
        action={
          <div className="flex items-center gap-2">
            <Button
              variant="secondary"
              size="md"
              leftIcon={<RefreshCw className={cn('size-4', loading && 'animate-spin')} />}
              onClick={() => void refresh()}
              disabled={loading}
            >
              Refresh
            </Button>
            <Button
              variant="primary"
              size="md"
              leftIcon={<Plus className="size-4" />}
              onClick={() => setComposerOpen(true)}
            >
              New Moment
            </Button>
          </div>
        }
      />

      {(error || actionError) && (
        <Surface padding="sm" className="border-[var(--riven-danger)]/40 text-xs text-[var(--riven-danger)]">
          {actionError || error}
        </Surface>
      )}

      {/* Active Peer Moments Grid */}
      <Surface padding="none" className="overflow-hidden">
        <div className="px-5 py-4 border-b border-[var(--riven-border)] flex items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-[var(--riven-text-primary)]">
              Active updates from RIVEN ({peerStacks.length})
            </h2>
            <p className="text-xs text-[var(--riven-text-muted)]">
              Filtered strictly by audience permissions, community membership, and blocks.
            </p>
          </div>
        </div>

        {loading && peerStacks.length === 0 ? (
          <div className="p-8 text-center text-xs text-[var(--riven-text-muted)]">
            Loading active Moments...
          </div>
        ) : peerStacks.length === 0 ? (
          <div className="p-8 text-center flex flex-col items-center gap-2">
            <Clock className="size-7 text-[var(--riven-text-muted)]" />
            <p className="text-sm font-medium text-[var(--riven-text-primary)]">
              No active Moments from other members right now
            </p>
            <p className="text-xs text-[var(--riven-text-muted)] max-w-md">
              When people in your audience or communities share a 24-hour update, it appears here.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 p-5">
            {peerStacks.map((stack) => {
              const latest = stack.moments[stack.moments.length - 1];
              const theme = getMomentTextTheme(latest?.textTheme);
              return (
                <button
                  key={stack.ownerUid}
                  type="button"
                  onClick={() => setViewerOwnerUid(stack.ownerUid)}
                  className="text-left rounded-[var(--riven-radius-lg)] border border-[var(--riven-border)] bg-[var(--riven-bg-surface)] hover:border-[var(--riven-border-strong)] hover:-translate-y-0.5 hover:shadow-[var(--riven-shadow-md)] overflow-hidden transition-all flex flex-col cursor-pointer"
                >
                  <div className="h-44 w-full bg-neutral-950 relative overflow-hidden flex items-center justify-center">
                    {latest?.contentType === 'text' ? (
                      <div className={cn('size-full p-5 flex items-center justify-center text-center', theme.backgroundClass)}>
                        <p className={cn('text-sm font-semibold line-clamp-4', theme.textClass)}>
                          {latest.textContent}
                        </p>
                      </div>
                    ) : latest?.thumbnailDataUrl ? (
                      <img
                        src={latest.thumbnailDataUrl}
                        alt={latest.caption || `Moment by ${stack.owner.displayName}`}
                        className="size-full object-cover"
                      />
                    ) : (
                      <div className="flex flex-col items-center gap-1.5 text-neutral-300 text-xs">
                        {latest?.contentType === 'video' ? (
                          <Film className="size-6" />
                        ) : (
                          <Camera className="size-6" />
                        )}
                        <span>Tap to open</span>
                      </div>
                    )}

                    <span
                      className={cn(
                        'absolute top-2.5 right-2.5 px-2.5 py-0.5 rounded-full text-[11px] font-medium backdrop-blur-md shadow-xs',
                        stack.hasUnseen
                          ? 'bg-[var(--riven-accent)] text-[var(--riven-accent-ink)]'
                          : 'bg-black/55 text-white/90'
                      )}
                    >
                      {stack.hasUnseen ? 'New' : 'Seen'}
                    </span>
                  </div>

                  <div className="p-3.5 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <Avatar
                        name={stack.owner.displayName || stack.owner.username}
                        src={stack.owner.avatarUrl || undefined}
                        size="sm"
                      />
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-[var(--riven-text-primary)] truncate">
                          {stack.owner.displayName}
                        </p>
                        <p className="text-[11px] text-[var(--riven-text-muted)] truncate">
                          @{stack.owner.username} · {stack.moments.length}{' '}
                          {stack.moments.length === 1 ? 'update' : 'updates'}
                        </p>
                      </div>
                    </div>
                    {latest && (
                      <span className="text-[11px] text-[var(--riven-text-muted)] whitespace-nowrap">
                        {formatMomentTimeRemaining(latest.expiresAtMs, nowMs)}
                      </span>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </Surface>

      {/* Your Active Moments */}
      <Surface padding="none" className="overflow-hidden">
        <div className="px-5 py-4 border-b border-[var(--riven-border)] flex items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-[var(--riven-text-primary)]">
              Your active Moments ({ownMoments.length})
            </h2>
            <p className="text-xs text-[var(--riven-text-muted)]">
              Review remaining 24-hour time, unique viewers, or delete immediately before expiration.
            </p>
          </div>
          {ownMoments.length > 0 && (
            <Button
              variant="secondary"
              size="sm"
              onClick={() => profile?.uid && setViewerOwnerUid(profile.uid)}
            >
              Play yours
            </Button>
          )}
        </div>

        {ownMoments.length === 0 ? (
          <div className="p-6 text-xs text-[var(--riven-text-muted)] flex flex-wrap items-center justify-between gap-3">
            <span>You have no active Moments right now.</span>
            <Button variant="secondary" size="sm" onClick={() => setComposerOpen(true)}>
              Publish a Moment
            </Button>
          </div>
        ) : (
          <ul className="divide-y divide-[var(--riven-border)]">
            {ownMoments.map((moment) => {
              const Icon =
                moment.contentType === 'photo'
                  ? Camera
                  : moment.contentType === 'video'
                    ? Film
                    : Type;
              const audienceText =
                moment.audienceType === 'public'
                  ? 'Public'
                  : moment.audienceType === 'communities'
                    ? moment.audienceCommunityNames.join(', ') || 'Communities'
                    : `${moment.audienceUserCount} selected ${
                        moment.audienceUserCount === 1 ? 'person' : 'people'
                      }`;
              return (
                <li
                  key={moment.id}
                  className="px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="flex items-start gap-3 min-w-0">
                    <div className="size-10 rounded-[var(--riven-radius-md)] bg-[var(--riven-bg-subtle)] border border-[var(--riven-border)] inline-flex items-center justify-center shrink-0 text-[var(--riven-accent)]">
                      <Icon className="size-4" />
                    </div>
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-[var(--riven-text-primary)] truncate">
                        {moment.contentType === 'text'
                          ? moment.textContent
                          : moment.caption || `${moment.contentType.toUpperCase()} Moment`}
                      </p>
                      <p className="text-xs text-[var(--riven-text-muted)] mt-0.5">
                        Published {formatMomentRelativeTime(moment.publishedAtMs, nowMs)} ·{' '}
                        <span className="font-medium text-[var(--riven-text-primary)]">
                          {formatMomentTimeRemaining(moment.expiresAtMs, nowMs)}
                        </span>{' '}
                        · Audience: {audienceText}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <Button
                      variant="secondary"
                      size="sm"
                      leftIcon={<Eye className="size-3.5" />}
                      onClick={() => setViewersTarget(moment)}
                    >
                      Viewers ({moment.viewerCount ?? 0})
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => setDeleteTarget(moment)}
                      className="text-[var(--riven-danger)]"
                      aria-label="Delete Moment"
                    >
                      <Trash2 className="size-4" />
                    </Button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </Surface>

      {/* Expiration & Physical Cleanup Transparency */}
      <Surface className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <ShieldCheck className="size-4 text-[var(--riven-accent)]" />
            <h2 className="text-sm font-semibold text-[var(--riven-text-primary)]">
              Temporary storage &amp; cleanup status
            </h2>
          </div>
          <Button
            variant="secondary"
            size="sm"
            loading={cleaningUp}
            onClick={() => void handleRunCleanup()}
          >
            Sweep expired Moments
          </Button>
        </div>

        <p className="text-xs text-[var(--riven-text-muted)] leading-relaxed">
          Expired and deleted Moments immediately become unavailable and are permanently removed along with their media, reactions, and viewer lists.
        </p>

        {cleanupJobs.length > 0 && (
          <ul className="divide-y divide-[var(--riven-border)] border-t border-[var(--riven-border)]">
            {cleanupJobs.slice(0, 6).map((job) => (
              <li key={job.momentId} className="py-2.5 flex items-center justify-between gap-3 text-xs">
                <span className="font-mono text-[var(--riven-text-secondary)] truncate">
                  {job.momentId}
                </span>
                <span className="inline-flex items-center gap-1.5 font-medium shrink-0">
                  {job.status === 'completed' ? (
                    <CheckCircle2 className="size-3.5 text-[var(--riven-success)]" />
                  ) : (
                    <Clock className="size-3.5 text-[var(--riven-warning)]" />
                  )}
                  <span className="text-[var(--riven-text-primary)] capitalize">{job.status}</span>
                  <span className="text-[var(--riven-text-muted)]">
                    ({job.attempts} {job.attempts === 1 ? 'attempt' : 'attempts'})
                  </span>
                </span>
              </li>
            ))}
          </ul>
        )}
      </Surface>

      <MomentComposerModal
        open={composerOpen}
        callerProfile={profile}
        onClose={() => setComposerOpen(false)}
        onPublished={() => void refresh()}
      />

      <MomentViewerModal
        open={viewerOwnerUid !== null}
        stacks={stacks}
        initialOwnerUid={viewerOwnerUid}
        callerProfile={profile}
        readReceiptsEnabled={settings?.read_receipts_enabled !== false}
        onClose={() => setViewerOwnerUid(null)}
        onMomentViewed={handleMomentViewed}
        onReactionUpdated={handleReactionUpdated}
        onMomentRemoved={handleMomentRemoved}
        onBlockedOwner={handleBlockedOwner}
      />

      <MomentViewersDrawer
        open={viewersTarget !== null}
        moment={viewersTarget}
        onClose={() => setViewersTarget(null)}
        onExpired={(expiredId) => {
          handleMomentRemoved(expiredId);
          setViewersTarget(null);
        }}
      />

      <Dialog
        open={deleteTarget !== null}
        onClose={() => setDeleteTarget(null)}
        title="Delete Moment now?"
        description="Immediately revokes access and purges temporary Moment media and viewer records."
        footer={
          <div className="flex items-center gap-2">
            <Button variant="ghost" size="sm" onClick={() => setDeleteTarget(null)}>
              Cancel
            </Button>
            <Button
              variant="danger"
              size="sm"
              loading={deleting}
              onClick={() => void handleConfirmDelete()}
            >
              Delete now
            </Button>
          </div>
        }
      >
        <p className="text-xs text-[var(--riven-text-secondary)]">
          This action is permanent and leaves no archive of this Moment.
        </p>
      </Dialog>
    </div>
  );
}
