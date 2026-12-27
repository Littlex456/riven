import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowUpRight,
  Calendar,
  Check,
  CheckCircle2,
  CheckSquare,
  ChevronDown,
  ChevronUp,
  Edit3,
  FolderKanban,
  HelpCircle,
  Layers,
  MessageSquare,
  Search,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { cn } from '../../lib/utilities/cn';
import type { MemoryCategory, MemoryRecord } from '../../types/domain';

type TimelineFilterTab =
  | 'all'
  | 'decisions'
  | 'tasks'
  | 'dates'
  | 'projects'
  | 'saved';

type DateRangeFilter = 'all' | '7d' | '30d' | 'month';
type GroupMode = 'date' | 'conversation';

interface ConversationTimelinePanelProps {
  memories: MemoryRecord[];
  authorizedConversations: Array<{ id: string; title: string }>;
  busyMemoryId: string | null;
  buildChatMessageLink: (conversationId: string, messageId: string) => string;
  onEdit: (memory: MemoryRecord) => void;
  onReview: (memory: MemoryRecord, decision: 'approved' | 'rejected') => void;
  onDelete: (memory: MemoryRecord) => void;
}

const TIMELINE_TABS: Array<{ id: TimelineFilterTab; label: string }> = [
  { id: 'all', label: 'All activity' },
  { id: 'decisions', label: 'Decisions' },
  { id: 'tasks', label: 'Tasks' },
  { id: 'dates', label: 'Important dates' },
  { id: 'projects', label: 'Projects' },
  { id: 'saved', label: 'Saved memories' },
];

function toTimestampMs(value: unknown): number {
  if (!value) return 0;
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string') {
    const parsed = Date.parse(value);
    return Number.isFinite(parsed) ? parsed : 0;
  }
  if (typeof value === 'object') {
    const obj = value as { toMillis?: () => number; seconds?: number };
    if (typeof obj.toMillis === 'function') {
      try {
        return obj.toMillis();
      } catch {
        return 0;
      }
    }
    if (typeof obj.seconds === 'number') return obj.seconds * 1000;
  }
  return 0;
}

function formatDateHeading(ms: number): string {
  if (!ms) return 'Earlier activity';
  const date = new Date(ms);
  const now = new Date();
  const todayKey = now.toDateString();
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (date.toDateString() === todayKey) return 'Today';
  if (date.toDateString() === yesterday.toDateString()) return 'Yesterday';
  return date.toLocaleDateString(undefined, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: date.getFullYear() !== now.getFullYear() ? 'numeric' : undefined,
  });
}

function formatTime(ms: number): string {
  if (!ms) return '';
  return new Date(ms).toLocaleTimeString(undefined, {
    hour: 'numeric',
    minute: '2-digit',
  });
}

function isProjectEntry(mem: MemoryRecord): boolean {
  const haystack = `${mem.title} ${mem.content} ${mem.tags.join(' ')}`.toLowerCase();
  return (
    mem.category === 'reference' ||
    mem.category === 'summary' ||
    mem.tags.some((t) => /project|milestone|launch|release|roadmap|plan/i.test(t)) ||
    /\b(milestone|roadmap|launch|release|project)\b/.test(haystack)
  );
}

function getCategoryMeta(category: MemoryCategory) {
  switch (category) {
    case 'decision':
      return {
        label: 'Decision',
        icon: CheckCircle2,
        tone: 'text-emerald-600 dark:text-emerald-400 bg-emerald-500/10 border-emerald-500/20',
      };
    case 'task':
      return {
        label: 'Assigned Task',
        icon: CheckSquare,
        tone: 'text-blue-600 dark:text-blue-400 bg-blue-500/10 border-blue-500/20',
      };
    case 'commitment':
      return {
        label: 'Commitment',
        icon: CheckSquare,
        tone: 'text-indigo-600 dark:text-indigo-400 bg-indigo-500/10 border-indigo-500/20',
      };
    case 'date':
      return {
        label: 'Important Date',
        icon: Calendar,
        tone: 'text-amber-600 dark:text-amber-400 bg-amber-500/10 border-amber-500/20',
      };
    case 'summary':
      return {
        label: 'Update',
        icon: Sparkles,
        tone: 'text-violet-600 dark:text-violet-400 bg-violet-500/10 border-violet-500/20',
      };
    case 'reference':
      return {
        label: 'Shared Reference',
        icon: FolderKanban,
        tone: 'text-cyan-600 dark:text-cyan-400 bg-cyan-500/10 border-cyan-500/20',
      };
    case 'faq':
      return {
        label: 'Q&A',
        icon: HelpCircle,
        tone: 'text-zinc-600 dark:text-zinc-300 bg-zinc-500/10 border-zinc-500/20',
      };
    default:
      return {
        label: 'Key Fact',
        icon: MessageSquare,
        tone: 'text-[var(--riven-text-secondary)] bg-[var(--riven-bg-subtle)] border-[var(--riven-border)]',
      };
  }
}

function getCertaintyBadge(mem: MemoryRecord): {
  label: string;
  uncertain: boolean;
  verified: boolean;
} {
  if (mem.reviewStatus === 'approved' || mem.status === 'approved') {
    return { label: 'Verified', uncertain: false, verified: true };
  }
  const uncertainEvidence =
    mem.evidenceType === 'uncertain' ||
    mem.evidenceType === 'opinion' ||
    mem.evidenceType === 'suggestion' ||
    mem.evidenceType === 'inferred' ||
    mem.actionClassification === 'suggestion' ||
    mem.actionClassification === 'proposal' ||
    mem.actionClassification === 'uncertain' ||
    mem.actionClassification === 'unresolved_question';
  if (uncertainEvidence || mem.confidence < 0.7) {
    return { label: 'AI suggestion · Unconfirmed', uncertain: true, verified: false };
  }
  return { label: 'Pending review', uncertain: true, verified: false };
}

export function ConversationTimelinePanel({
  memories,
  authorizedConversations,
  busyMemoryId,
  buildChatMessageLink,
  onEdit,
  onReview,
  onDelete,
}: ConversationTimelinePanelProps) {
  const [tab, setTab] = useState<TimelineFilterTab>('all');
  const [search, setSearch] = useState('');
  const [dateRange, setDateRange] = useState<DateRangeFilter>('all');
  const [conversationFilter, setConversationFilter] = useState('');
  const [scopeFilter, setScopeFilter] = useState<'all' | 'personal' | 'shared' | 'community'>('all');
  const [groupMode, setGroupMode] = useState<GroupMode>('date');
  const [expandedId, setExpandedId] = useState<string | null>(null);

  // Deduplicate by sourceFingerprint (keeping newest/verified entry)
  const dedupedMemories = useMemo(() => {
    const byKey = new Map<string, MemoryRecord>();
    for (const mem of memories) {
      if (mem.status === 'deleted' || mem.status === 'rejected') continue;
      const key = mem.sourceFingerprint || `${mem.conversationId}:${mem.title.trim().toLowerCase()}`;
      const existing = byKey.get(key);
      if (!existing) {
        byKey.set(key, mem);
      } else {
        const existingVerified = existing.reviewStatus === 'approved' || existing.status === 'approved';
        const nextVerified = mem.reviewStatus === 'approved' || mem.status === 'approved';
        if (nextVerified && !existingVerified) {
          byKey.set(key, mem);
        } else if (
          nextVerified === existingVerified &&
          toTimestampMs(mem.updatedAt || mem.createdAt) >
            toTimestampMs(existing.updatedAt || existing.createdAt)
        ) {
          byKey.set(key, mem);
        }
      }
    }
    return Array.from(byKey.values()).sort(
      (a, b) =>
        toTimestampMs(b.updatedAt || b.createdAt) - toTimestampMs(a.updatedAt || a.createdAt)
    );
  }, [memories]);

  const filtered = useMemo(() => {
    const now = Date.now();
    const startOfMonth = new Date(new Date().getFullYear(), new Date().getMonth(), 1).getTime();
    const query = search.trim().toLowerCase();

    return dedupedMemories.filter((mem) => {
      if (tab === 'decisions' && mem.category !== 'decision') return false;
      if (tab === 'tasks' && mem.category !== 'task' && mem.category !== 'commitment') return false;
      if (tab === 'dates' && mem.category !== 'date' && !mem.dueDateText && !mem.eventDateText) return false;
      if (tab === 'projects' && !isProjectEntry(mem)) return false;
      if (tab === 'saved' && mem.reviewStatus !== 'approved' && mem.status !== 'approved') return false;

      if (scopeFilter !== 'all' && mem.scope !== scopeFilter) return false;
      if (conversationFilter && mem.conversationId !== conversationFilter) return false;

      const ts = toTimestampMs(mem.updatedAt || mem.createdAt);
      if (dateRange === '7d' && ts && now - ts > 7 * 86_400_000) return false;
      if (dateRange === '30d' && ts && now - ts > 30 * 86_400_000) return false;
      if (dateRange === 'month' && ts && ts < startOfMonth) return false;

      if (query) {
        const hay = [
          mem.title,
          mem.content,
          mem.conversationTitle,
          mem.responsibleName,
          mem.dueDateText,
          mem.eventDateText,
          ...mem.tags,
        ]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(query)) return false;
      }

      return true;
    });
  }, [dedupedMemories, tab, scopeFilter, conversationFilter, dateRange, search]);

  const grouped = useMemo(() => {
    const groups = new Map<string, MemoryRecord[]>();
    for (const mem of filtered) {
      const key =
        groupMode === 'date'
          ? formatDateHeading(toTimestampMs(mem.updatedAt || mem.createdAt))
          : mem.conversationTitle || 'Direct & Group Conversations';
      const list = groups.get(key) ?? [];
      list.push(mem);
      groups.set(key, list);
    }
    return Array.from(groups.entries());
  }, [filtered, groupMode]);

  return (
    <div className="rounded-xl border border-[var(--riven-border)] bg-[var(--riven-bg-surface)] p-4 sm:p-5 flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-[var(--riven-text-primary)]">
            Conversation Timeline
          </h2>
          <p className="text-xs text-[var(--riven-text-muted)]">
            Chronological view of decisions, tasks, important dates, updates, and saved memories from conversations you can access.
          </p>
        </div>

        <div className="inline-flex rounded-lg border border-[var(--riven-border)] bg-[var(--riven-bg-canvas)] p-0.5 text-xs">
          <button
            type="button"
            onClick={() => setGroupMode('date')}
            className={cn(
              'px-2.5 py-1 rounded-md font-medium cursor-pointer transition-colors',
              groupMode === 'date'
                ? 'bg-[var(--riven-accent-soft)] text-[var(--riven-accent)]'
                : 'text-[var(--riven-text-secondary)] hover:text-[var(--riven-text-primary)]'
            )}
          >
            By date
          </button>
          <button
            type="button"
            onClick={() => setGroupMode('conversation')}
            className={cn(
              'px-2.5 py-1 rounded-md font-medium cursor-pointer transition-colors',
              groupMode === 'conversation'
                ? 'bg-[var(--riven-accent-soft)] text-[var(--riven-accent)]'
                : 'text-[var(--riven-text-secondary)] hover:text-[var(--riven-text-primary)]'
            )}
          >
            By topic / chat
          </button>
        </div>
      </div>

      {/* Category Filter Tabs */}
      <div
        role="tablist"
        aria-label="Timeline filters"
        className="flex items-center gap-1.5 overflow-x-auto pb-1"
      >
        {TIMELINE_TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={tab === t.id}
            onClick={() => setTab(t.id)}
            className={cn(
              'px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap cursor-pointer border transition-colors',
              tab === t.id
                ? 'bg-[var(--riven-accent)] text-white border-[var(--riven-accent)]'
                : 'bg-[var(--riven-bg-canvas)] text-[var(--riven-text-secondary)] border-[var(--riven-border)] hover:text-[var(--riven-text-primary)]'
            )}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* Search & Secondary Filters */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
        <div className="relative">
          <Search className="size-3.5 text-[var(--riven-text-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search timeline entries..."
            aria-label="Search timeline entries"
            className="w-full min-h-[38px] pl-8 pr-7 rounded-lg border border-[var(--riven-border)] bg-[var(--riven-bg-canvas)] text-xs text-[var(--riven-text-primary)] placeholder:text-[var(--riven-text-muted)]"
          />
          {search && (
            <button
              type="button"
              onClick={() => setSearch('')}
              aria-label="Clear timeline search"
              className="absolute right-2 top-1/2 -translate-y-1/2 text-[var(--riven-text-muted)] hover:text-[var(--riven-text-primary)] cursor-pointer"
            >
              <X className="size-3.5" />
            </button>
          )}
        </div>

        <select
          value={dateRange}
          onChange={(e) => setDateRange(e.target.value as DateRangeFilter)}
          aria-label="Filter by date range"
          className="min-h-[38px] px-2.5 rounded-lg border border-[var(--riven-border)] bg-[var(--riven-bg-canvas)] text-xs text-[var(--riven-text-primary)]"
        >
          <option value="all">All time</option>
          <option value="7d">Last 7 days</option>
          <option value="30d">Last 30 days</option>
          <option value="month">This month</option>
        </select>

        <select
          value={conversationFilter}
          onChange={(e) => setConversationFilter(e.target.value)}
          aria-label="Filter by conversation"
          className="min-h-[38px] px-2.5 rounded-lg border border-[var(--riven-border)] bg-[var(--riven-bg-canvas)] text-xs text-[var(--riven-text-primary)]"
        >
          <option value="">All conversations</option>
          {authorizedConversations.map((c) => (
            <option key={c.id} value={c.id}>
              {c.title}
            </option>
          ))}
        </select>

        <select
          value={scopeFilter}
          onChange={(e) =>
            setScopeFilter(e.target.value as 'all' | 'personal' | 'shared' | 'community')
          }
          aria-label="Filter by scope"
          className="min-h-[38px] px-2.5 rounded-lg border border-[var(--riven-border)] bg-[var(--riven-bg-canvas)] text-xs text-[var(--riven-text-primary)]"
        >
          <option value="all">All scopes</option>
          <option value="personal">Personal only</option>
          <option value="shared">Shared chats</option>
          <option value="community">Communities</option>
        </select>
      </div>

      {/* Timeline Body */}
      {grouped.length === 0 ? (
        <div className="py-10 text-center space-y-1.5 border border-dashed border-[var(--riven-border)] rounded-xl">
          <Layers className="size-5 mx-auto text-[var(--riven-text-muted)]" />
          <p className="text-sm font-medium text-[var(--riven-text-primary)]">
            No timeline entries match these filters
          </p>
          <p className="text-xs text-[var(--riven-text-muted)]">
            Try switching categories, expanding the date range, or clearing your search.
          </p>
        </div>
      ) : (
        <div className="space-y-6">
          {grouped.map(([groupLabel, entries]) => (
            <section key={groupLabel} className="space-y-2.5">
              <div className="flex items-center gap-2.5">
                <span className="text-xs font-semibold text-[var(--riven-text-primary)] whitespace-nowrap">
                  {groupLabel}
                </span>
                <span className="h-px flex-1 bg-[var(--riven-border)]" />
                <span className="text-[11px] font-mono tabular-nums text-[var(--riven-text-muted)]">
                  {entries.length}
                </span>
              </div>

              <div className="relative pl-4 sm:pl-5 space-y-2.5 before:content-[''] before:absolute before:left-[7px] before:top-2 before:bottom-2 before:w-px before:bg-[var(--riven-border)]">
                {entries.map((mem) => {
                  const cat = getCategoryMeta(mem.category);
                  const CatIcon = cat.icon;
                  const certainty = getCertaintyBadge(mem);
                  const isExpanded = expandedId === mem.id;
                  const isBusy = busyMemoryId === mem.id;
                  const ts = toTimestampMs(mem.updatedAt || mem.createdAt);

                  return (
                    <article
                      key={mem.id}
                      className="relative rounded-xl border border-[var(--riven-border)] bg-[var(--riven-bg-canvas)] p-3 sm:p-3.5 transition-colors hover:border-[var(--riven-border-strong)]"
                    >
                      <span
                        aria-hidden="true"
                        className={cn(
                          'size-2.5 rounded-full border-2 border-[var(--riven-bg-surface)] absolute -left-[13px] sm:-left-[17px] top-4',
                          certainty.verified
                            ? 'bg-[var(--riven-accent)]'
                            : 'bg-amber-500'
                        )}
                      />

                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-medium">
                            <span
                              className={cn(
                                'inline-flex items-center gap-1 px-1.5 py-0.5 rounded border',
                                cat.tone
                              )}
                            >
                              <CatIcon className="size-3" />
                              {cat.label}
                            </span>

                            <span
                              className={cn(
                                'inline-flex items-center gap-1 px-1.5 py-0.5 rounded border',
                                certainty.verified
                                  ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border-emerald-500/20'
                                  : 'bg-amber-500/10 text-amber-700 dark:text-amber-400 border-amber-500/25'
                              )}
                            >
                              {certainty.verified ? (
                                <Check className="size-2.5" />
                              ) : (
                                <AlertTriangle className="size-2.5" />
                              )}
                              {certainty.label}
                            </span>

                            <span className="capitalize text-[var(--riven-text-muted)] px-1.5 py-0.5 rounded border border-[var(--riven-border)]">
                              {mem.scope}
                            </span>

                            {ts > 0 && (
                              <span className="font-mono tabular-nums text-[var(--riven-text-muted)]">
                                {formatTime(ts)}
                              </span>
                            )}
                          </div>

                          <h3 className="text-sm font-semibold text-[var(--riven-text-primary)] leading-snug">
                            {mem.title}
                          </h3>

                          <p className="text-xs text-[var(--riven-text-secondary)] flex flex-wrap items-center gap-x-2 gap-y-0.5">
                            <span>{mem.conversationTitle || 'Conversation'}</span>
                            {mem.responsibleName && (
                              <span>· Owner: {mem.responsibleName}</span>
                            )}
                            {mem.dueDateText && <span>· Due: {mem.dueDateText}</span>}
                            {mem.eventDateText && <span>· Event: {mem.eventDateText}</span>}
                          </p>
                        </div>

                        <div className="flex items-center gap-1 shrink-0">
                          {mem.conversationId && mem.sourceMessageIds[0] && (
                            <Link
                              to={buildChatMessageLink(mem.conversationId, mem.sourceMessageIds[0])}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-[var(--riven-border)] text-[11px] font-medium text-[var(--riven-accent)] hover:bg-[var(--riven-accent-soft)] transition-colors"
                            >
                              <span>Source</span>
                              <ArrowUpRight className="size-3" />
                            </Link>
                          )}
                          <button
                            type="button"
                            onClick={() => setExpandedId(isExpanded ? null : mem.id)}
                            aria-expanded={isExpanded}
                            aria-label={isExpanded ? 'Collapse details' : 'Expand details'}
                            className="p-1.5 rounded-md text-[var(--riven-text-muted)] hover:bg-[var(--riven-bg-surface)] hover:text-[var(--riven-text-primary)] cursor-pointer"
                          >
                            {isExpanded ? (
                              <ChevronUp className="size-4" />
                            ) : (
                              <ChevronDown className="size-4" />
                            )}
                          </button>
                        </div>
                      </div>

                      {isExpanded && (
                        <div className="mt-3 pt-3 border-t border-[var(--riven-border)] space-y-2.5 text-xs">
                          <p className="text-[var(--riven-text-primary)] leading-relaxed whitespace-pre-wrap">
                            {mem.content}
                          </p>

                          {mem.aiReasoning && (
                            <p className="text-[11px] text-[var(--riven-text-muted)] italic">
                              Why this was captured: {mem.aiReasoning}
                            </p>
                          )}

                          {mem.tags.length > 0 && (
                            <div className="flex flex-wrap gap-1">
                              {mem.tags.map((tag) => (
                                <span
                                  key={tag}
                                  className="px-1.5 py-0.5 rounded bg-[var(--riven-bg-surface)] border border-[var(--riven-border)] text-[10px] text-[var(--riven-text-secondary)]"
                                >
                                  #{tag}
                                </span>
                              ))}
                            </div>
                          )}

                          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                            <span className="text-[11px] text-[var(--riven-text-muted)]">
                              Confidence: {Math.round((mem.confidence ?? 0) * 100)}%
                              {mem.sourceMessageIds.length > 0
                                ? ` · ${mem.sourceMessageIds.length} source message${mem.sourceMessageIds.length === 1 ? '' : 's'}`
                                : ''}
                            </span>
                            <div className="flex flex-wrap items-center gap-1.5">
                              {!certainty.verified && (
                                <>
                                  <button
                                    type="button"
                                    disabled={isBusy}
                                    onClick={() => onReview(mem, 'approved')}
                                    className="px-2.5 py-1 rounded-md bg-[var(--riven-accent)] text-white text-[11px] font-medium hover:opacity-90 disabled:opacity-50 cursor-pointer"
                                  >
                                    Verify
                                  </button>
                                  <button
                                    type="button"
                                    disabled={isBusy}
                                    onClick={() => onReview(mem, 'rejected')}
                                    className="px-2.5 py-1 rounded-md border border-[var(--riven-border)] text-[11px] text-[var(--riven-text-secondary)] hover:bg-[var(--riven-bg-surface)] disabled:opacity-50 cursor-pointer"
                                  >
                                    Dismiss
                                  </button>
                                </>
                              )}
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => onEdit(mem)}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-[var(--riven-border)] text-[11px] text-[var(--riven-text-primary)] hover:bg-[var(--riven-bg-surface)] disabled:opacity-50 cursor-pointer"
                              >
                                <Edit3 className="size-3" />
                                Edit
                              </button>
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => onDelete(mem)}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-rose-500/30 text-[11px] text-rose-600 hover:bg-rose-500/10 disabled:opacity-50 cursor-pointer"
                              >
                                <Trash2 className="size-3" />
                                Remove
                              </button>
                            </div>
                          </div>
                        </div>
                      )}
                    </article>
                  );
                })}
              </div>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}
