import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { motion } from 'motion/react';
import { useNavigate } from 'react-router-dom';
import {
  Compass,
  Mail,
  Plus,
  Search,
  Sparkles,
  Users,
  X,
} from 'lucide-react';
import { useGestures } from '../../app/providers/GestureProvider';
import { PullToRefreshIndicator } from '../../components/gestures/PullToRefreshIndicator';
import { EmptyState } from '../../components/feedback/EmptyState';
import { ErrorState } from '../../components/feedback/ErrorState';
import { LoadingState } from '../../components/feedback/LoadingState';
import { PageHeader } from '../../components/shared/PageHeader';
import { Button } from '../../components/ui/Button';
import { Dialog } from '../../components/ui/Dialog';
import { Input } from '../../components/ui/Input';
import { Surface } from '../../components/ui/Surface';
import { DEFAULT_COMMUNITY_CATEGORIES } from '../../constants/communityCategories';
import { usePullToRefresh } from '../../hooks/gestures/usePullToRefresh';
import { useDocumentTitle } from '../../hooks/useDocumentTitle';
import { cn } from '../../lib/utilities/cn';
import {
  dismissCommunityRecommendation,
  fetchCommunityCategories,
  fetchCommunityRecommendations,
  fetchDiscoverCommunities,
  fetchMyCommunities,
  fetchPendingCommunityInvitations,
  joinCommunityViaApi,
  setCommunityRecommendationPref,
  submitCommunityJoinRequest,
} from '../../services/communityService';
import type {
  CommunityCategoryRecord,
  CommunityDiscoveryCard,
} from '../../types/domain';
import { CommunityCard } from './CommunityCard';
import { CreateCommunityDialog } from './CreateCommunityDialog';

type SortOption = 'popular' | 'new' | 'active';
const PAGE_SIZE = 12;

export function CommunityDiscoveryPage() {
  useDocumentTitle('Communities');
  const navigate = useNavigate();

  const [categories, setCategories] = useState<CommunityCategoryRecord[]>(() => [
    ...DEFAULT_COMMUNITY_CATEGORIES,
  ]);
  const [selectedCategory, setSelectedCategory] = useState<string>('all');
  const [sort, setSort] = useState<SortOption>('popular');
  const [searchInput, setSearchInput] = useState('');
  const [activeQuery, setActiveQuery] = useState('');

  const [items, setItems] = useState<CommunityDiscoveryCard[]>([]);
  const [total, setTotal] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [suggestions, setSuggestions] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [myCommunities, setMyCommunities] = useState<CommunityDiscoveryCard[]>([]);
  const [recommendations, setRecommendations] = useState<CommunityDiscoveryCard[]>([]);
  const [recommendationsEnabled, setRecommendationsEnabled] = useState(true);
  const [recBusy, setRecBusy] = useState(false);
  const [pendingInvites, setPendingInvites] = useState<
    Array<{ id: string; targetId: string; targetLabel: string; creatorUid: string; expiresAt: unknown }>
  >([]);

  const [actionBusyId, setActionBusyId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [createOpen, setCreateOpen] = useState(false);

  const [requestTarget, setRequestTarget] = useState<CommunityDiscoveryCard | null>(null);
  const [requestMessage, setRequestMessage] = useState('');
  const [requestSubmitting, setRequestSubmitting] = useState(false);
  const [requestError, setRequestError] = useState<string | null>(null);

  const loadMeta = useCallback(async () => {
    try {
      const [catRes, mineRes, recRes, invRes] = await Promise.allSettled([
        fetchCommunityCategories(),
        fetchMyCommunities(),
        fetchCommunityRecommendations(),
        fetchPendingCommunityInvitations(),
      ]);
      if (catRes.status === 'fulfilled' && catRes.value.categories.length > 0) {
        setCategories(catRes.value.categories);
      }
      if (mineRes.status === 'fulfilled') {
        setMyCommunities(mineRes.value.items);
      }
      if (recRes.status === 'fulfilled') {
        setRecommendationsEnabled(recRes.value.enabled);
        setRecommendations(recRes.value.items);
      }
      if (invRes.status === 'fulfilled') {
        setPendingInvites(invRes.value.items);
      }
    } catch {
      // Individual settled results handle partial errors gracefully
    }
  }, []);

  const loadDirectory = useCallback(
    async (opts: { offset?: number; append?: boolean; q?: string; category?: string; sortBy?: SortOption } = {}) => {
      const offset = opts.offset ?? 0;
      const append = opts.append ?? false;
      const q = opts.q ?? activeQuery;
      const category = opts.category ?? selectedCategory;
      const sortBy = opts.sortBy ?? sort;

      if (append) {
        setLoadingMore(true);
      } else {
        setLoading(true);
      }
      setError(null);

      try {
        const res = await fetchDiscoverCommunities({
          q: q.trim() || undefined,
          category: category === 'all' ? undefined : category,
          sort: sortBy,
          offset,
          limit: PAGE_SIZE,
        });
        setItems((prev) => (append ? [...prev, ...res.items] : res.items));
        setTotal(res.total);
        setHasMore(res.hasMore);
        setSuggestions(res.suggestions ?? []);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to load communities.');
      } finally {
        setLoading(false);
        setLoadingMore(false);
      }
    },
    [activeQuery, selectedCategory, sort]
  );

  useEffect(() => {
    void loadMeta();
  }, [loadMeta]);

  useEffect(() => {
    void loadDirectory({ offset: 0, append: false, q: activeQuery, category: selectedCategory, sortBy: sort });
  }, [activeQuery, selectedCategory, sort, loadDirectory]);

  const handleSearchSubmit = (e: FormEvent) => {
    e.preventDefault();
    setActiveQuery(searchInput.trim());
  };

  const handleClearSearch = () => {
    setSearchInput('');
    setActiveQuery('');
  };

  const handleJoin = async (community: CommunityDiscoveryCard) => {
    setActionBusyId(community.id);
    setFeedback(null);
    setError(null);
    try {
      await joinCommunityViaApi(community.id);
      setFeedback(`You joined ${community.name}.`);
      await Promise.all([loadMeta(), loadDirectory({ offset: 0, append: false })]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to join community.');
    } finally {
      setActionBusyId(null);
    }
  };

  const openRequestDialog = (community: CommunityDiscoveryCard) => {
    setRequestTarget(community);
    setRequestMessage('');
    setRequestError(null);
  };

  const handleSubmitJoinRequest = async (e: FormEvent) => {
    e.preventDefault();
    if (!requestTarget) return;
    setRequestSubmitting(true);
    setRequestError(null);
    try {
      await submitCommunityJoinRequest(requestTarget.id, requestMessage.trim());
      const name = requestTarget.name;
      setRequestTarget(null);
      setRequestMessage('');
      setFeedback(`Join request sent to ${name}. Moderators will review it soon.`);
      await loadDirectory({ offset: 0, append: false });
    } catch (err) {
      setRequestError(err instanceof Error ? err.message : 'Unable to send join request.');
    } finally {
      setRequestSubmitting(false);
    }
  };

  const handleDismissRecommendation = async (communityId: string) => {
    setRecommendations((prev) => prev.filter((item) => item.id !== communityId));
    try {
      await dismissCommunityRecommendation(communityId);
    } catch {
      void loadMeta();
    }
  };

  const handleToggleRecommendations = async () => {
    const next = !recommendationsEnabled;
    setRecBusy(true);
    try {
      const res = await setCommunityRecommendationPref(next);
      setRecommendationsEnabled(res.enabled);
      await loadMeta();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update recommendation preference.');
    } finally {
      setRecBusy(false);
    }
  };

  const activeCategoryName =
    selectedCategory === 'all'
      ? 'All categories'
      : categories.find((c) => c.id === selectedCategory || c.name === selectedCategory)?.name ??
        selectedCategory;

  const { prefs, thresholds, haptic } = useGestures();
  const pullToRefresh = usePullToRefresh({
    enabled: prefs.enabled && prefs.pullToRefreshEnabled,
    thresholdPx: thresholds.pullRefreshPx,
    onThresholdCrossed: () => haptic('light'),
    onRefresh: async () => {
      await Promise.allSettled([loadMeta(), loadDirectory({ offset: 0 })]);
    },
  });

  return (
    <div className="flex flex-col gap-6" {...pullToRefresh.handlers}>
      <PullToRefreshIndicator
        pullDistance={pullToRefresh.pullDistance}
        progress={pullToRefresh.progress}
        refreshing={pullToRefresh.refreshing}
        ready={pullToRefresh.readyToRefresh}
      />
      <PageHeader
        title="Communities"
        subtitle="Discover public spaces, explore topics, join discussions, and request access to private groups."
        action={
          <Button
            variant="primary"
            size="md"
            leftIcon={<Plus className="size-4" />}
            onClick={() => setCreateOpen(true)}
          >
            Create community
          </Button>
        }
      />

      {feedback && (
        <div
          role="status"
          className="flex items-center justify-between gap-3 px-4 py-3 rounded-[var(--riven-radius-md)] border border-[var(--riven-accent)]/40 bg-[var(--riven-accent-soft)] text-xs text-[var(--riven-text-primary)]"
        >
          <span>{feedback}</span>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            aria-label="Dismiss notice"
            className="text-[var(--riven-text-muted)] hover:text-[var(--riven-text-primary)] cursor-pointer"
          >
            <X className="size-4" />
          </button>
        </div>
      )}

      {pendingInvites.length > 0 && (
        <Surface className="flex flex-col gap-3 border-[var(--riven-accent)]/40">
          <div className="flex items-center gap-2">
            <Mail className="size-4 text-[var(--riven-accent)]" aria-hidden="true" />
            <h2 className="text-sm font-semibold text-[var(--riven-text-primary)]">
              Pending community invitations ({pendingInvites.length})
            </h2>
          </div>
          <p className="text-xs text-[var(--riven-text-muted)]">
            Open the invitation link shared with you to accept safely and join.
          </p>
          <ul className="divide-y divide-[var(--riven-border)]">
            {pendingInvites.map((inv) => (
              <li key={inv.id} className="py-2.5 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-sm font-medium text-[var(--riven-text-primary)] truncate">
                    {inv.targetLabel}
                  </p>
                  <p className="text-xs text-[var(--riven-text-muted)] font-mono truncate">
                    Invite ID: {inv.id}
                  </p>
                </div>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => navigate(`/communities/${encodeURIComponent(inv.targetId)}`)}
                >
                  Preview
                </Button>
              </li>
            ))}
          </ul>
        </Surface>
      )}

      {myCommunities.length > 0 && (
        <section aria-labelledby="my-communities-heading" className="flex flex-col gap-3">
          <div className="flex items-center gap-2">
            <Users className="size-4 text-[var(--riven-text-secondary)]" aria-hidden="true" />
            <h2
              id="my-communities-heading"
              className="text-base font-semibold text-[var(--riven-text-primary)]"
            >
              Your communities ({myCommunities.length})
            </h2>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            {myCommunities.map((comm) => (
              <CommunityCard
                key={comm.id}
                community={comm}
                onOpen={(id) => navigate(`/communities/${encodeURIComponent(id)}`)}
              />
            ))}
          </div>
        </section>
      )}

      <section aria-labelledby="recommended-heading" className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="flex items-center gap-2">
              <Sparkles className="size-4 text-[var(--riven-accent)]" aria-hidden="true" />
              <h2
                id="recommended-heading"
                className="text-base font-semibold text-[var(--riven-text-primary)]"
              >
                Recommended for you
              </h2>
            </div>
            <p className="text-xs text-[var(--riven-text-muted)] mt-0.5">
              Based only on your profile interests and public communities you join. Private spaces are never used.
            </p>
          </div>
          <Button
            variant="ghost"
            size="sm"
            loading={recBusy}
            onClick={() => void handleToggleRecommendations()}
          >
            {recommendationsEnabled ? 'Turn off recommendations' : 'Enable recommendations'}
          </Button>
        </div>

        {!recommendationsEnabled ? (
          <Surface subtle className="text-xs text-[var(--riven-text-secondary)]">
            Personalized community recommendations are turned off. You can still browse and search all communities below.
          </Surface>
        ) : recommendations.length === 0 ? (
          <Surface subtle className="text-xs text-[var(--riven-text-secondary)]">
            No new recommendations right now. Add interests in You or explore public categories below.
          </Surface>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            {recommendations.map((comm) => (
              <CommunityCard
                key={comm.id}
                community={comm}
                busy={actionBusyId === comm.id}
                onOpen={(id) => navigate(`/communities/${encodeURIComponent(id)}`)}
                onJoin={handleJoin}
                onRequest={openRequestDialog}
                onDismiss={handleDismissRecommendation}
              />
            ))}
          </div>
        )}
      </section>

      <section aria-labelledby="directory-heading" className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2
            id="directory-heading"
            className="text-base font-semibold text-[var(--riven-text-primary)]"
          >
            Explore directory · {activeCategoryName}
          </h2>
          <div className="inline-flex items-center gap-1 p-1 rounded-[var(--riven-radius-md)] bg-[var(--riven-bg-subtle)] border border-[var(--riven-border)]">
            {(
              [
                { id: 'popular', label: 'Popular' },
                { id: 'new', label: 'New' },
                { id: 'active', label: 'Active' },
              ] as const
            ).map((opt) => {
              const active = sort === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setSort(opt.id)}
                  className={cn(
                    'relative z-0 px-3 py-1.5 rounded-[var(--riven-radius-sm)] text-xs font-medium transition-colors cursor-pointer whitespace-nowrap',
                    active
                      ? 'text-[var(--riven-text-primary)] font-semibold'
                      : 'text-[var(--riven-text-muted)] hover:text-[var(--riven-text-primary)]'
                  )}
                >
                  {active && (
                    <motion.span
                      layoutId="community-sort-pill"
                      transition={{ type: 'spring', stiffness: 460, damping: 36 }}
                      className="absolute inset-0 -z-10 rounded-[var(--riven-radius-sm)] bg-[var(--riven-bg-surface)] shadow-[var(--riven-shadow-sm)] border border-[var(--riven-border)]"
                    />
                  )}
                  <span className="relative z-10">{opt.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        <Surface className="flex flex-col gap-4">
          <form onSubmit={handleSearchSubmit} className="flex flex-col sm:flex-row gap-2.5">
            <div className="flex-1">
              <Input
                placeholder="Search communities by name, topic, category, or tag..."
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                leftAdornment={<Search className="size-4" />}
                aria-label="Search communities"
              />
            </div>
            <div className="flex items-center gap-2">
              <Button type="submit" variant="primary" size="md" className="min-h-[42px]">
                Search
              </Button>
              {(searchInput || activeQuery) && (
                <Button
                  type="button"
                  variant="ghost"
                  size="md"
                  onClick={handleClearSearch}
                  className="min-h-[42px]"
                >
                  Clear
                </Button>
              )}
            </div>
          </form>

          <div
            role="tablist"
            aria-label="Filter by category"
            className="flex items-center gap-1.5 overflow-x-auto pb-1 pr-6 no-scrollbar scroll-fade-r"
          >
            <button
              type="button"
              role="tab"
              aria-selected={selectedCategory === 'all'}
              onClick={() => setSelectedCategory('all')}
              className={cn(
                'px-3 py-1.5 rounded-[var(--riven-radius-sm)] text-xs font-medium border whitespace-nowrap transition-colors cursor-pointer shrink-0',
                selectedCategory === 'all'
                  ? 'border-[var(--riven-accent)] bg-[var(--riven-accent-soft)] text-[var(--riven-accent)]'
                  : 'border-[var(--riven-border)] text-[var(--riven-text-secondary)] hover:bg-[var(--riven-bg-subtle)]'
              )}
            >
              All
            </button>
            {categories
              .filter((c) => c.active !== false)
              .map((cat) => {
                const isSelected =
                  selectedCategory === cat.name || selectedCategory === cat.id;
                return (
                  <button
                    key={cat.id}
                    type="button"
                    role="tab"
                    aria-selected={isSelected}
                    onClick={() => setSelectedCategory(cat.name)}
                    className={cn(
                      'px-3 py-1.5 rounded-[var(--riven-radius-sm)] text-xs font-medium border whitespace-nowrap transition-colors cursor-pointer shrink-0',
                      isSelected
                        ? 'border-[var(--riven-accent)] bg-[var(--riven-accent-soft)] text-[var(--riven-accent)]'
                        : 'border-[var(--riven-border)] text-[var(--riven-text-secondary)] hover:bg-[var(--riven-bg-subtle)]'
                    )}
                  >
                    {cat.name}
                  </button>
                );
              })}
          </div>
        </Surface>

        {error && (
          <ErrorState
            title="Unable to load communities"
            message={error}
            onRetry={() => void loadDirectory({ offset: 0, append: false })}
          />
        )}

        {loading ? (
          <LoadingState label="Loading communities..." />
        ) : items.length === 0 ? (
          <div className="flex flex-col gap-3">
            <EmptyState
              icon={<Compass className="size-5" />}
              title={activeQuery ? 'No matching communities found' : 'No communities in this category yet'}
              description={
                activeQuery
                  ? `No public communities matched "${activeQuery}". Try a broader topic or start a new community.`
                  : 'Be the first to create a community in this category.'
              }
              action={
                <Button variant="primary" size="sm" onClick={() => setCreateOpen(true)}>
                  Create community
                </Button>
              }
            />
            {suggestions.length > 0 && (
              <div className="flex flex-wrap items-center justify-center gap-2 text-xs text-[var(--riven-text-muted)]">
                <span>Try searching:</span>
                {suggestions.map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => {
                      setSearchInput(s);
                      setActiveQuery(s);
                    }}
                    className="px-2.5 py-1 rounded-[var(--riven-radius-sm)] border border-[var(--riven-border)] text-[var(--riven-text-secondary)] hover:bg-[var(--riven-bg-subtle)] cursor-pointer"
                  >
                    {s}
                  </button>
                ))}
              </div>
            )}
          </div>
        ) : (
          <>
            <p className="text-xs text-[var(--riven-text-muted)] tabular-nums">
              Showing {items.length} of {total} communities
            </p>
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
              {items.map((comm) => (
                <CommunityCard
                  key={comm.id}
                  community={comm}
                  busy={actionBusyId === comm.id}
                  onOpen={(id) => navigate(`/communities/${encodeURIComponent(id)}`)}
                  onJoin={handleJoin}
                  onRequest={openRequestDialog}
                />
              ))}
            </div>
            {hasMore && (
              <div className="flex justify-center pt-2">
                <Button
                  variant="secondary"
                  size="md"
                  loading={loadingMore}
                  onClick={() => void loadDirectory({ offset: items.length, append: true })}
                >
                  Load more communities
                </Button>
              </div>
            )}
          </>
        )}
      </section>

      <CreateCommunityDialog
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        categories={categories}
        onCreated={(community) => {
          navigate(`/communities/${encodeURIComponent(community.id)}`);
        }}
      />

      <Dialog
        open={requestTarget !== null}
        onClose={() => setRequestTarget(null)}
        title={`Request to join ${requestTarget?.name ?? 'community'}`}
        description="A moderator or owner will review your request before granting access."
      >
        <form onSubmit={handleSubmitJoinRequest} className="flex flex-col gap-4">
          {requestError && (
            <div
              role="alert"
              className="p-3 rounded-[var(--riven-radius-md)] border border-[var(--riven-danger)]/40 bg-[var(--riven-danger-soft)] text-xs text-[var(--riven-danger)]"
            >
              {requestError}
            </div>
          )}
          <div className="flex flex-col gap-1.5">
            <label className="text-sm font-medium text-[var(--riven-text-primary)]">
              Short note (optional)
            </label>
            <textarea
              rows={3}
              maxLength={300}
              value={requestMessage}
              onChange={(e) => setRequestMessage(e.target.value)}
              placeholder="Share why you would like to join..."
              className="w-full px-3 py-2 rounded-[var(--riven-radius-md)] border border-[var(--riven-border)] bg-[var(--riven-bg-surface)] text-sm text-[var(--riven-text-primary)]"
            />
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setRequestTarget(null)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" loading={requestSubmitting}>
              Send request
            </Button>
          </div>
        </form>
      </Dialog>
    </div>
  );
}
