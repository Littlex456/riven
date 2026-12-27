import { useEffect, useState } from 'react';
import { Clock, Eye, RefreshCw } from 'lucide-react';
import { Avatar } from '../../components/ui/Avatar';
import { Button } from '../../components/ui/Button';
import { Dialog } from '../../components/ui/Dialog';
import {
  fetchMomentViewers,
  formatMomentRelativeTime,
  formatMomentTimeRemaining,
} from '../../services/momentService';
import type { MomentFeedItem, MomentViewerEntry } from '../../types/domain';

interface MomentViewersDrawerProps {
  open: boolean;
  moment: MomentFeedItem | null;
  onClose: () => void;
  onExpired?: (momentId: string) => void;
}

export function MomentViewersDrawer({
  open,
  moment,
  onClose,
  onExpired,
}: MomentViewersDrawerProps) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [viewers, setViewers] = useState<MomentViewerEntry[]>([]);
  const [viewerCount, setViewerCount] = useState(0);

  const loadViewers = async () => {
    if (!moment) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetchMomentViewers(moment.id);
      setViewers(res.viewers);
      setViewerCount(res.viewerCount);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to load viewers.';
      setError(msg);
      if (msg.toLowerCase().includes('expired')) {
        onExpired?.(moment.id);
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (open && moment) {
      void loadViewers();
    } else {
      setViewers([]);
      setError(null);
    }
  }, [open, moment?.id]);

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={`Moment viewers (${viewerCount})`}
      description={
        moment
          ? `Only visible to you while active (${formatMomentTimeRemaining(moment.expiresAtMs)}). Purged automatically after expiration.`
          : undefined
      }
      footer={
        <div className="flex items-center gap-2">
          <Button
            variant="secondary"
            size="sm"
            onClick={() => void loadViewers()}
            leftIcon={<RefreshCw className="size-3.5" />}
            disabled={loading}
          >
            Refresh
          </Button>
          <Button variant="primary" size="sm" onClick={onClose}>
            Done
          </Button>
        </div>
      }
    >
      {loading && viewers.length === 0 ? (
        <div className="py-8 text-center text-xs text-[var(--riven-text-muted)]">
          Loading unique viewers...
        </div>
      ) : error ? (
        <div className="py-6 text-center text-sm text-[var(--riven-danger)]">{error}</div>
      ) : viewers.length === 0 ? (
        <div className="py-8 flex flex-col items-center text-center gap-2">
          <Eye className="size-6 text-[var(--riven-text-muted)]" />
          <p className="text-sm font-medium text-[var(--riven-text-primary)]">No views yet</p>
          <p className="text-xs text-[var(--riven-text-muted)] max-w-xs">
            Unique viewers from your selected audience will appear here while this Moment stays active.
          </p>
        </div>
      ) : (
        <ul className="divide-y divide-[var(--riven-border)]">
          {viewers.map((entry) => (
            <li key={entry.viewerUid} className="py-3 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <Avatar
                  name={entry.displayName || entry.username}
                  src={entry.avatarUrl || undefined}
                  size="sm"
                />
                <div className="min-w-0">
                  <p className="text-sm font-medium text-[var(--riven-text-primary)] truncate">
                    {entry.displayName}
                  </p>
                  <p className="text-xs text-[var(--riven-text-muted)] truncate">
                    @{entry.username} ·{' '}
                    <span className="inline-flex items-center gap-1">
                      <Clock className="size-3 inline" aria-hidden="true" />
                      {formatMomentRelativeTime(entry.viewedAtMs)}
                    </span>
                  </p>
                </div>
              </div>
              {entry.reactionEmoji && (
                <span
                  className="text-lg shrink-0 select-none"
                  title={`Reacted with ${entry.reactionEmoji}`}
                >
                  {entry.reactionEmoji}
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
    </Dialog>
  );
}
