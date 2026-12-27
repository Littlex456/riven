import { useCallback, useEffect, useState } from 'react';
import {
  Phone,
  PhoneIncoming,
  PhoneMissed,
  PhoneOutgoing,
  RefreshCw,
  Trash2,
  Video,
} from 'lucide-react';
import { Avatar } from '../../components/ui/Avatar';
import { Button } from '../../components/ui/Button';
import { LoadingState } from '../../components/feedback/LoadingState';
import { cn } from '../../lib/utilities/cn';
import { deleteCallHistoryEntry, fetchCallHistory } from '../../services/callService';
import type { CallHistoryItem, CallType } from '../../types/domain';
import { useCalls } from './CallContext';

function formatDuration(sec: number): string {
  if (!sec || sec <= 0) return '';
  const mins = Math.floor(sec / 60);
  const rem = sec % 60;
  if (mins === 0) return `${rem}s`;
  return `${mins}m ${String(rem).padStart(2, '0')}s`;
}

function formatCallDate(iso: string): string {
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return '';
  const d = new Date(ms);
  const now = new Date();
  if (d.toDateString() === now.toDateString()) {
    return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  }
  return d.toLocaleDateString([], { month: 'short', day: 'numeric' });
}

export function CallHistoryPanel({
  onSelectConversation,
}: {
  onSelectConversation?: (conversationId: string) => void;
}) {
  const { openCallPreview, capabilities } = useCalls();
  const [history, setHistory] = useState<CallHistoryItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<'all' | 'missed'>('all');
  const [removingId, setRemovingId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetchCallHistory();
      setHistory(res.history);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load call history.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const handleRemove = async (callId: string) => {
    setRemovingId(callId);
    setError(null);
    try {
      await deleteCallHistoryEntry(callId);
      setHistory((prev) => prev.filter((item) => item.callId !== callId));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to remove call history entry.');
    } finally {
      setRemovingId(null);
    }
  };

  const handleCallback = (item: CallHistoryItem, callType: CallType) => {
    openCallPreview({
      conversationId: item.conversationId,
      title: item.conversationType === 'group' ? item.conversationTitle : item.peerName,
      avatarUrl: item.peerAvatarUrl,
      conversationType: item.conversationType,
      callType,
    });
  };

  const visible =
    filter === 'missed'
      ? history.filter((item) => item.outcome === 'missed' || item.outcome === 'declined')
      : history;

  return (
    <div className="flex flex-col h-full bg-[var(--riven-bg-surface)]">
      <div className="p-3.5 border-b border-[var(--riven-border)] flex flex-col gap-2.5">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-[var(--riven-text-primary)]">Call log</h2>
          <button
            type="button"
            onClick={() => void load()}
            aria-label="Refresh call log"
            className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded-[var(--riven-radius-sm)] text-[var(--riven-text-secondary)] hover:bg-[var(--riven-bg-subtle)] cursor-pointer"
          >
            <RefreshCw className="size-3.5" />
          </button>
        </div>

        <div className="grid grid-cols-2 gap-1 p-1 rounded-[var(--riven-radius-sm)] bg-[var(--riven-bg-subtle)] border border-[var(--riven-border)]">
          {(
            [
              { id: 'all', label: 'All calls' },
              { id: 'missed', label: 'Missed' },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setFilter(t.id)}
              className={cn(
                'min-h-[32px] px-2 rounded-[var(--riven-radius-sm)] text-xs font-medium cursor-pointer transition-colors',
                filter === t.id
                  ? 'bg-[var(--riven-bg-surface)] text-[var(--riven-text-primary)] shadow-xs'
                  : 'text-[var(--riven-text-muted)] hover:text-[var(--riven-text-primary)]'
              )}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      <div className="flex-1 overflow-y-auto">
        {loading ? (
          <div className="py-10">
            <LoadingState label="Loading call history..." />
          </div>
        ) : error ? (
          <div className="p-5 text-center flex flex-col items-center gap-2 text-xs text-[var(--riven-danger)]">
            <p>{error}</p>
            <Button type="button" variant="secondary" size="sm" onClick={() => void load()}>
              Retry
            </Button>
          </div>
        ) : visible.length === 0 ? (
          <div className="p-6 text-center text-xs text-[var(--riven-text-muted)]">
            {filter === 'missed' ? 'No missed calls.' : 'No call history yet.'}
          </div>
        ) : (
          <ul className="divide-y divide-[var(--riven-border)]">
            {visible.map((item) => {
              const title =
                item.conversationType === 'group' ? item.conversationTitle : item.peerName;
              const isMissed = item.outcome === 'missed' || item.outcome === 'declined';
              const duration = formatDuration(item.durationSec);
              const groupDisabled =
                item.conversationType === 'group' && Boolean(capabilities && !capabilities.sfuConfigured);

              return (
                <li
                  key={item.callId}
                  className="px-3.5 py-3 flex items-center justify-between gap-2.5 hover:bg-[var(--riven-bg-subtle)]/50 transition-colors"
                >
                  <button
                    type="button"
                    onClick={() => onSelectConversation?.(item.conversationId)}
                    className="flex items-center gap-3 min-w-0 flex-1 text-left cursor-pointer"
                  >
                    <Avatar name={title} src={item.peerAvatarUrl || undefined} size="md" />
                    <div className="min-w-0 flex-1">
                      <p
                        className={cn(
                          'text-sm font-semibold truncate',
                          isMissed
                            ? 'text-[var(--riven-danger)]'
                            : 'text-[var(--riven-text-primary)]'
                        )}
                      >
                        {title}
                      </p>
                      <div className="mt-0.5 flex items-center gap-1.5 text-[11px] text-[var(--riven-text-muted)] truncate">
                        {isMissed ? (
                          <PhoneMissed className="size-3 text-[var(--riven-danger)] shrink-0" />
                        ) : item.direction === 'incoming' ? (
                          <PhoneIncoming className="size-3 text-[var(--riven-accent)] shrink-0" />
                        ) : (
                          <PhoneOutgoing className="size-3 text-[var(--riven-accent)] shrink-0" />
                        )}
                        <span className="capitalize">{item.callType}</span>
                        <span aria-hidden="true">·</span>
                        <span className="capitalize">{item.outcome}</span>
                        {duration && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono tabular-nums">{duration}</span>
                          </>
                        )}
                        <span aria-hidden="true">·</span>
                        <span className="font-mono tabular-nums">
                          {formatCallDate(item.startedAtIso)}
                        </span>
                      </div>
                    </div>
                  </button>

                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      disabled={groupDisabled}
                      onClick={() => handleCallback(item, 'voice')}
                      aria-label={`Voice call ${title}`}
                      className="min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-[var(--riven-radius-sm)] text-[var(--riven-text-secondary)] hover:bg-[var(--riven-bg-subtle)] hover:text-[var(--riven-accent)] cursor-pointer disabled:opacity-40"
                    >
                      <Phone className="size-4" />
                    </button>
                    <button
                      type="button"
                      disabled={groupDisabled}
                      onClick={() => handleCallback(item, 'video')}
                      aria-label={`Video call ${title}`}
                      className="min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-[var(--riven-radius-sm)] text-[var(--riven-text-secondary)] hover:bg-[var(--riven-bg-subtle)] hover:text-[var(--riven-accent)] cursor-pointer disabled:opacity-40"
                    >
                      <Video className="size-4" />
                    </button>
                    <button
                      type="button"
                      disabled={removingId === item.callId}
                      onClick={() => void handleRemove(item.callId)}
                      aria-label="Remove call from history"
                      className="min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-[var(--riven-radius-sm)] text-[var(--riven-text-muted)] hover:bg-[var(--riven-danger-soft)] hover:text-[var(--riven-danger)] cursor-pointer disabled:opacity-40"
                    >
                      <Trash2 className="size-3.5" />
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}
