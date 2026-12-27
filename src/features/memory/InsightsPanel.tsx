import { useEffect, useMemo, useState } from 'react';
import { ExternalLink, RefreshCw, ShieldCheck, X } from 'lucide-react';
import { cn } from '../../lib/utilities/cn';
import { refreshAiInsightsApi, subscribeAiInsights } from '../../services/intelligenceService';
import type { AiInsightsRecord, InsightItem } from '../../types/domain';

interface InsightsPanelProps {
  uid: string;
  aiConfigured: boolean;
  onJumpToMessage: (conversationId: string, messageId?: string) => void;
}

const CATEGORY_META: Record<InsightItem['category'], { label: string; style: string }> = {
  decision: { label: 'Confirmed Decisions', style: 'bg-emerald-500/12 text-emerald-700 border-emerald-500/25' },
  commitment: { label: 'Commitments', style: 'bg-blue-500/12 text-blue-700 border-blue-500/25' },
  project: { label: 'Active Projects', style: 'bg-indigo-500/12 text-indigo-700 border-indigo-500/25' },
  question: { label: 'Unresolved Questions', style: 'bg-amber-500/12 text-amber-700 border-amber-500/25' },
  date: { label: 'Important Dates', style: 'bg-purple-500/12 text-purple-700 border-purple-500/25' },
  topic: { label: 'Recurring Topics', style: 'bg-slate-500/12 text-slate-700 border-slate-500/25' },
  theme: { label: 'Conversation Themes', style: 'bg-zinc-500/12 text-zinc-700 border-zinc-500/25' },
};

export function InsightsPanel({ uid, aiConfigured, onJumpToMessage }: InsightsPanelProps) {
  const [insights, setInsights] = useState<AiInsightsRecord | null>(null);
  const [loading, setLoading] = useState(false);
  const [dismissingKey, setDismissingKey] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const unsub = subscribeAiInsights(uid, (doc) => setInsights(doc));
    return () => unsub();
  }, [uid]);

  const visibleItems = useMemo(() => {
    if (!insights) return [];
    const dismissed = new Set(insights.dismissedKeys ?? []);
    return (insights.items ?? []).filter((item) => !dismissed.has(item.key));
  }, [insights]);

  const grouped = useMemo(() => {
    const map = new Map<InsightItem['category'], InsightItem[]>();
    for (const item of visibleItems) {
      const list = map.get(item.category) ?? [];
      list.push(item);
      map.set(item.category, list);
    }
    return Array.from(map.entries());
  }, [visibleItems]);

  async function handleRefresh() {
    setError(null);
    setLoading(true);
    try {
      const res = await refreshAiInsightsApi({ forceRefresh: true });
      setInsights(res.insights);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to refresh insights.');
    } finally {
      setLoading(false);
    }
  }

  async function handleDismiss(key: string) {
    setDismissingKey(key);
    try {
      const res = await refreshAiInsightsApi({ dismissKey: key });
      setInsights(res.insights);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not dismiss insight.');
    } finally {
      setDismissingKey(null);
    }
  }

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-[var(--riven-border-subtle)] bg-[var(--riven-bg-surface)] p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-emerald-600" />
            <h2 className="text-sm font-semibold text-[var(--riven-text-primary)]">
              Private Conversation Insights
            </h2>
          </div>
          <p className="text-xs text-[var(--riven-text-muted)] max-w-2xl">
            Only visible to you. Highlights factual topics, projects, decisions, commitments, dates, and open questions backed by exact source messages. Never creates personality scores, relationship rankings, or sensitive personal profiles.
          </p>
        </div>

        <button
          type="button"
          onClick={() => void handleRefresh()}
          disabled={loading || !aiConfigured}
          className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--riven-accent)] text-white px-3.5 py-2 text-xs font-medium hover:opacity-95 disabled:opacity-50 cursor-pointer"
        >
          <RefreshCw className={cn('w-3.5 h-3.5', loading && 'animate-spin')} />
          {loading ? 'Refreshing...' : 'Refresh Insights'}
        </button>
      </div>

      {error && (
        <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-700">
          {error}
        </div>
      )}

      {visibleItems.length === 0 ? (
        <div className="rounded-xl border border-[var(--riven-border-subtle)] bg-[var(--riven-bg-surface)] p-10 text-center space-y-2">
          <p className="text-sm font-medium text-[var(--riven-text-primary)]">
            No private insights generated yet
          </p>
          <p className="text-xs text-[var(--riven-text-muted)] max-w-md mx-auto">
            Click Refresh Insights to synthesize factual themes, decisions, and open questions from your authorized conversations.
          </p>
        </div>
      ) : (
        <div className="space-y-5">
          {grouped.map(([category, items]) => {
            const meta = CATEGORY_META[category] ?? {
              label: category,
              style: 'bg-zinc-500/12 text-zinc-700 border-zinc-500/25',
            };
            return (
              <section key={category} className="space-y-2">
                <div className="flex items-center gap-2 px-1">
                  <span className={cn('text-[11px] font-medium px-2 py-0.5 rounded border', meta.style)}>
                    {meta.label}
                  </span>
                  <span className="text-[11px] text-[var(--riven-text-muted)]">{items.length}</span>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {items.map((item) => (
                    <article
                      key={item.key}
                      className="rounded-xl border border-[var(--riven-border-subtle)] bg-[var(--riven-bg-surface)] p-4 flex flex-col justify-between gap-3"
                    >
                      <div className="space-y-1.5">
                        <div className="flex items-start justify-between gap-2">
                          <h3 className="text-sm font-semibold text-[var(--riven-text-primary)] leading-snug">
                            {item.title}
                          </h3>
                          <button
                            type="button"
                            onClick={() => void handleDismiss(item.key)}
                            disabled={dismissingKey === item.key}
                            className="p-1 rounded text-[var(--riven-text-muted)] hover:bg-[var(--riven-bg-canvas)] hover:text-[var(--riven-text-primary)] cursor-pointer shrink-0"
                            title="Dismiss insight"
                            aria-label="Dismiss insight"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                        <p className="text-xs text-[var(--riven-text-secondary)] leading-relaxed">
                          {item.summary}
                        </p>
                      </div>

                      <div className="flex flex-wrap gap-1.5 pt-2 border-t border-[var(--riven-border-subtle)]">
                        {item.sourceRefs.map((ref, idx) => (
                          <button
                            key={`${ref.conversationId}_${ref.messageId}_${idx}`}
                            type="button"
                            onClick={() => onJumpToMessage(ref.conversationId, ref.messageId)}
                            className="inline-flex items-center gap-1 rounded-md border border-[var(--riven-border-subtle)] bg-[var(--riven-bg-canvas)] px-2 py-1 text-[11px] text-[var(--riven-text-primary)] hover:border-[var(--riven-accent)]/50 cursor-pointer"
                            title={ref.snippet || 'Open source message'}
                          >
                            {ref.conversationTitle}
                            <ExternalLink className="w-3 h-3 text-[var(--riven-text-muted)]" />
                          </button>
                        ))}
                      </div>
                    </article>
                  ))}
                </div>
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}
