import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Ban,
  Check,
  Compass,
  Copy,
  Flag,
  Hash,
  Link2,
  Mail,
  MessageSquarePlus,
  Plus,
  QrCode,
  Radio,
  Search,
  Sparkles,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { useFirebase } from '../../app/providers/FirebaseProvider';
import { useGestures } from '../../app/providers/GestureProvider';
import { PullToRefreshIndicator } from '../../components/gestures/PullToRefreshIndicator';
import { EmptyState } from '../../components/feedback/EmptyState';
import { ErrorState } from '../../components/feedback/ErrorState';
import { LoadingState } from '../../components/feedback/LoadingState';
import { PageHeader } from '../../components/shared/PageHeader';
import { QrCodeModal } from '../../components/shared/QrCodeModal';
import { Avatar } from '../../components/ui/Avatar';
import { Button } from '../../components/ui/Button';
import { Dialog } from '../../components/ui/Dialog';
import { Input } from '../../components/ui/Input';
import { Surface } from '../../components/ui/Surface';
import { usePullToRefresh } from '../../hooks/gestures/usePullToRefresh';
import { useDocumentTitle } from '../../hooks/useDocumentTitle';
import { cn } from '../../lib/utilities/cn';
import {
  communityCreateSchema,
  discoverySearchQuerySchema,
  messageRequestCreateSchema,
  reportCreateSchema,
} from '../../lib/validation/primitives';
import {
  createCommunity,
  joinPublicCommunity,
  leaveCommunity,
  listCommunityRooms,
  listMyJoinedCommunities,
  listPublicCommunities,
} from '../../services/communityService';
import {
  blockUserAccount,
  createInvitationLink,
  fetchPeopleSuggestions,
  listMyInvitations,
  preflightDirectMessage,
  revokeInvitation,
  searchDiscovery,
  sendFirstMessageRequest,
  submitAbuseReport,
} from '../../services/discoveryService';
import { dismissSuggestionForUser } from '../../services/identityService';
import {
  fetchConversationById,
  openOrCreateDirectConversation,
  sendConversationMessage,
} from '../../services/messagingService';
import { dispatchNotification } from '../../services/notificationService';
import type {
  Community,
  CommunityRoom,
  Invitation,
  PersonSummary,
  SuggestedPerson,
} from '../../types/domain';

type DiscoverTab = 'search' | 'communities' | 'invitations';
type SearchFilter = 'all' | 'people' | 'communities';

const RECENT_SEARCH_LIMIT = 6;

function getRecentStorageKey(uid: string): string {
  return `riven.recentSearches.${uid}`;
}

export function DiscoverPage() {
  useDocumentTitle('Discover');
  const navigate = useNavigate();
  const { user, profile, settings, refreshAccount } = useFirebase();

  const [tab, setTab] = useState<DiscoverTab>('search');

  // Search state
  const [queryText, setQueryText] = useState('');
  const [filter, setFilter] = useState<SearchFilter>('all');
  const [searchError, setSearchError] = useState<string | undefined>();
  const [searching, setSearching] = useState(false);
  const [searchResult, setSearchResult] = useState<{
    people: PersonSummary[];
    communities: Community[];
  } | null>(null);
  const [recentSearches, setRecentSearches] = useState<string[]>([]);

  // Suggestions state
  const [suggestions, setSuggestions] = useState<SuggestedPerson[]>([]);
  const [suggestionsLoading, setSuggestionsLoading] = useState(true);
  const [suggestionsError, setSuggestionsError] = useState<string | null>(null);

  // Communities state
  const [publicCommunities, setPublicCommunities] = useState<Community[]>([]);
  const [joinedCommunities, setJoinedCommunities] = useState<Community[]>([]);
  const [communitiesLoading, setCommunitiesLoading] = useState(true);
  const [communitiesError, setCommunitiesError] = useState<string | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [commName, setCommName] = useState('');
  const [commSlug, setCommSlug] = useState('');
  const [commCategory, setCommCategory] = useState('Technology');
  const [commVisibility, setCommVisibility] = useState<'public' | 'private'>('public');
  const [commDesc, setCommDesc] = useState('');
  const [commImageUrl, setCommImageUrl] = useState('');
  const [commSaving, setCommSaving] = useState(false);
  const [commFormError, setCommFormError] = useState<string | null>(null);

  // Selected community detail modal
  const [selectedCommunity, setSelectedCommunity] = useState<Community | null>(null);
  const [selectedRooms, setSelectedRooms] = useState<CommunityRoom[]>([]);
  const [roomsLoading] = useState(false);
  const [communityBusy, setCommunityBusy] = useState(false);

  // Person detail / message request / block / report modal
  const [selectedPerson, setSelectedPerson] = useState<PersonSummary | null>(null);
  const [messageText, setMessageText] = useState('');
  const [sendingMessage, setSendingMessage] = useState(false);
  const [personFeedback, setPersonFeedback] = useState<string | null>(null);
  const [personError, setPersonError] = useState<string | null>(null);
  const [reportOpen, setReportOpen] = useState(false);
  const [reportReason, setReportReason] = useState('Harassment or unwanted contact');
  const [reportExplanation, setReportExplanation] = useState('');
  const [submittingReport, setSubmittingReport] = useState(false);

  // Invitations state
  const [invitations, setInvitations] = useState<Invitation[]>([]);
  const [invitationsLoading, setInvitationsLoading] = useState(false);
  const [inviteType, setInviteType] = useState<'profile' | 'community'>('profile');
  const [inviteCommunityId, setInviteCommunityId] = useState('');
  const [inviteMaxUses, setInviteMaxUses] = useState(10);
  const [inviteExpiryHours, setInviteExpiryHours] = useState(168);
  const [creatingInvite, setCreatingInvite] = useState(false);
  const [createdShareUrl, setCreatedShareUrl] = useState<string | null>(null);
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [inviteQrOpen, setInviteQrOpen] = useState(false);
  const [inviteError, setInviteError] = useState<string | null>(null);

  const uid = user?.uid ?? '';

  // Load recent searches from localStorage
  useEffect(() => {
    if (!uid) return;
    try {
      const raw = localStorage.getItem(getRecentStorageKey(uid));
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          setRecentSearches(parsed.filter((x): x is string => typeof x === 'string').slice(0, RECENT_SEARCH_LIMIT));
        }
      }
    } catch {
      // Ignore storage errors
    }
  }, [uid]);

  const recordRecentSearch = useCallback(
    (term: string) => {
      if (!uid) return;
      const next = [term, ...recentSearches.filter((item) => item !== term)].slice(
        0,
        RECENT_SEARCH_LIMIT
      );
      setRecentSearches(next);
      try {
        localStorage.setItem(getRecentStorageKey(uid), JSON.stringify(next));
      } catch {
        // Ignore storage errors
      }
    },
    [uid, recentSearches]
  );

  const clearRecentSearches = () => {
    setRecentSearches([]);
    if (!uid) return;
    try {
      localStorage.removeItem(getRecentStorageKey(uid));
    } catch {
      // Ignore storage errors
    }
  };

  const loadSuggestions = useCallback(async () => {
    setSuggestionsLoading(true);
    setSuggestionsError(null);
    try {
      const res = await fetchPeopleSuggestions();
      setSuggestions(res.suggestions);
    } catch (err) {
      setSuggestionsError(
        err instanceof Error ? err.message : 'Unable to load people suggestions.'
      );
    } finally {
      setSuggestionsLoading(false);
    }
  }, []);

  const loadCommunities = useCallback(async () => {
    if (!uid) return;
    setCommunitiesLoading(true);
    setCommunitiesError(null);
    try {
      const [pubList, joinedList] = await Promise.all([
        listPublicCommunities(),
        listMyJoinedCommunities(uid),
      ]);
      setPublicCommunities(pubList);
      setJoinedCommunities(joinedList);
      if (joinedList.length > 0) {
        setInviteCommunityId((prev) => prev || joinedList[0].id);
      }
    } catch (err) {
      setCommunitiesError(err instanceof Error ? err.message : 'Unable to load communities.');
    } finally {
      setCommunitiesLoading(false);
    }
  }, [uid]);

  const loadInvitations = useCallback(async () => {
    if (!uid) return;
    setInvitationsLoading(true);
    try {
      const list = await listMyInvitations(uid);
      setInvitations(list);
    } catch (err) {
      setInviteError(err instanceof Error ? err.message : 'Unable to load invitations.');
    } finally {
      setInvitationsLoading(false);
    }
  }, [uid]);

  useEffect(() => {
    void loadSuggestions();
    void loadCommunities();
    void loadInvitations();
  }, [loadSuggestions, loadCommunities, loadInvitations]);

  const executeSearch = async (term: string, activeFilter: SearchFilter) => {
    const parsed = discoverySearchQuerySchema.safeParse(term);
    if (!parsed.success) {
      setSearchError(parsed.error.issues[0]?.message ?? 'Enter a valid search query.');
      return;
    }
    setSearchError(undefined);
    setSearching(true);
    try {
      const res = await searchDiscovery(parsed.data, activeFilter);
      setSearchResult(res);
      recordRecentSearch(parsed.data);
    } catch (err) {
      setSearchError(err instanceof Error ? err.message : 'Search failed.');
    } finally {
      setSearching(false);
    }
  };

  const handleSearchSubmit = (e: FormEvent) => {
    e.preventDefault();
    void executeSearch(queryText, filter);
  };

  const handleDismissSuggestion = async (targetUid: string) => {
    if (!profile) return;
    setSuggestions((prev) => prev.filter((item) => item.uid !== targetUid));
    try {
      await dismissSuggestionForUser(profile, targetUid);
      await refreshAccount();
    } catch {
      void loadSuggestions();
    }
  };

  const openPersonModal = (person: PersonSummary) => {
    setSelectedPerson(person);
    setMessageText('');
    setPersonFeedback(null);
    setPersonError(null);
    setReportOpen(false);
  };

  const handleSendMessageRequest = async (e: FormEvent) => {
    e.preventDefault();
    if (!uid || !selectedPerson) return;
    setPersonError(null);
    setPersonFeedback(null);

    const parsed = messageRequestCreateSchema.safeParse({
      recipientUid: selectedPerson.uid,
      initialMessagePreview: messageText,
    });
    if (!parsed.success) {
      setPersonError(parsed.error.issues[0]?.message ?? 'Enter an initial message.');
      return;
    }

    setSendingMessage(true);
    try {
      const preflight = await preflightDirectMessage(selectedPerson.uid);
      if (!preflight.allowed) {
        setPersonError(preflight.reason || 'This member cannot receive messages from you right now.');
        return;
      }

      if (preflight.existingConversationId || preflight.route === 'direct') {
        const convId =
          preflight.existingConversationId ||
          (await openOrCreateDirectConversation(uid, selectedPerson.uid));
        const conv = await fetchConversationById(convId);
        if (conv) {
          await sendConversationMessage({
            conversation: conv,
            senderUid: uid,
            senderName: profile?.displayName || profile?.username || 'Member',
            type: 'text',
            text: parsed.data.initialMessagePreview,
            readReceiptsEnabled: settings?.read_receipts_enabled !== false,
          });
        }
        setMessageText('');
        setSelectedPerson(null);
        navigate(`/chats?c=${encodeURIComponent(convId)}`);
        return;
      }

      await sendFirstMessageRequest(
        uid,
        parsed.data.recipientUid,
        parsed.data.initialMessagePreview
      );
      void dispatchNotification({
        recipientUid: selectedPerson.uid,
        senderUid: uid,
        type: 'message_request',
        title: `${profile?.displayName || profile?.username || 'Someone'} sent a message request`,
        body: parsed.data.initialMessagePreview.slice(0, 140),
        referenceId: uid,
      });
      setMessageText('');
      setPersonFeedback(
        `Message request sent to @${selectedPerson.username}. They can accept it in Chats.`
      );
    } catch (err) {
      setPersonError(err instanceof Error ? err.message : 'Unable to send message request.');
    } finally {
      setSendingMessage(false);
    }
  };

  const handleBlockPerson = async () => {
    if (!uid || !selectedPerson) return;
    setPersonError(null);
    try {
      await blockUserAccount(uid, selectedPerson.uid, 'Blocked from discovery');
      setSuggestions((prev) => prev.filter((p) => p.uid !== selectedPerson.uid));
      setSearchResult((prev) =>
        prev
          ? {
              ...prev,
              people: prev.people.filter((p) => p.uid !== selectedPerson.uid),
            }
          : null
      );
      setSelectedPerson(null);
    } catch (err) {
      setPersonError(err instanceof Error ? err.message : 'Unable to block user.');
    }
  };

  const handleReportSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!uid || !selectedPerson) return;
    setPersonError(null);

    const parsed = reportCreateSchema.safeParse({
      reportedUid: selectedPerson.uid,
      reason: reportReason,
      explanation: reportExplanation,
      referenceType: 'user',
      referenceId: selectedPerson.uid,
    });
    if (!parsed.success) {
      setPersonError(parsed.error.issues[0]?.message ?? 'Review your report details.');
      return;
    }

    setSubmittingReport(true);
    try {
      await submitAbuseReport({
        reporterUid: uid,
        ...parsed.data,
      });
      setReportOpen(false);
      setReportExplanation('');
      setPersonFeedback('Report submitted for moderation review. You can track it in You.');
    } catch (err) {
      setPersonError(err instanceof Error ? err.message : 'Unable to submit report.');
    } finally {
      setSubmittingReport(false);
    }
  };

  const handleCreateCommunity = async (e: FormEvent) => {
    e.preventDefault();
    if (!uid) return;
    setCommFormError(null);

    const normalizedSlug =
      commSlug.trim() ||
      commName
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '');

    const parsed = communityCreateSchema.safeParse({
      name: commName,
      slug: normalizedSlug,
      category: commCategory,
      visibility: commVisibility,
      description: commDesc,
      imageUrl: commImageUrl,
    });

    if (!parsed.success) {
      setCommFormError(parsed.error.issues[0]?.message ?? 'Review your community fields.');
      return;
    }

    setCommSaving(true);
    try {
      await createCommunity(uid, parsed.data);
      setCreateOpen(false);
      setCommName('');
      setCommSlug('');
      setCommDesc('');
      setCommImageUrl('');
      await loadCommunities();
    } catch (err) {
      setCommFormError(err instanceof Error ? err.message : 'Unable to create community.');
    } finally {
      setCommSaving(false);
    }
  };

  const joinedIds = new Set(joinedCommunities.map((c) => c.id));

  const handleJoinCommunity = async (community: Community) => {
    if (!uid) return;
    setCommunityBusy(true);
    try {
      await joinPublicCommunity(uid, community.id);
      await loadCommunities();
      if (selectedCommunity?.id === community.id) {
        const rooms = await listCommunityRooms(community.id);
        setSelectedRooms(rooms);
      }
    } catch (err) {
      setCommunitiesError(err instanceof Error ? err.message : 'Unable to join community.');
    } finally {
      setCommunityBusy(false);
    }
  };

  const handleLeaveCommunity = async (community: Community) => {
    if (!uid) return;
    setCommunityBusy(true);
    try {
      await leaveCommunity(uid, community.id);
      await loadCommunities();
      setSelectedCommunity(null);
    } catch (err) {
      setCommunitiesError(err instanceof Error ? err.message : 'Unable to leave community.');
    } finally {
      setCommunityBusy(false);
    }
  };

  const handleCreateInvitation = async (e: FormEvent) => {
    e.preventDefault();
    if (!uid || !profile) return;
    setInviteError(null);
    setCreatedShareUrl(null);
    setCopiedUrl(false);

    const targetId = inviteType === 'profile' ? uid : inviteCommunityId;
    if (!targetId) {
      setInviteError('Select a community you own or moderate.');
      return;
    }

    const targetComm = joinedCommunities.find((c) => c.id === targetId);
    const targetLabel =
      inviteType === 'profile'
        ? `${profile.displayName} (@${profile.username})`
        : targetComm?.name ?? 'Community';

    setCreatingInvite(true);
    try {
      const created = await createInvitationLink({
        creatorUid: uid,
        type: inviteType,
        targetId,
        targetLabel,
        maxUses: inviteMaxUses,
        expiresInHours: inviteExpiryHours,
      });
      setCreatedShareUrl(`${window.location.origin}${created.sharePath}`);
      await loadInvitations();
    } catch (err) {
      setInviteError(err instanceof Error ? err.message : 'Unable to create invitation link.');
    } finally {
      setCreatingInvite(false);
    }
  };

  const handleRevokeInvitation = async (invitationId: string) => {
    try {
      await revokeInvitation(invitationId);
      await loadInvitations();
    } catch (err) {
      setInviteError(err instanceof Error ? err.message : 'Unable to revoke invitation.');
    }
  };

  const handleCopyShareUrl = async () => {
    if (!createdShareUrl) return;
    try {
      await navigator.clipboard.writeText(createdShareUrl);
      setCopiedUrl(true);
      window.setTimeout(() => setCopiedUrl(false), 2000);
    } catch {
      // Clipboard blocked
    }
  };

  const { prefs, thresholds, haptic } = useGestures();
  const pullToRefresh = usePullToRefresh({
    enabled: prefs.enabled && prefs.pullToRefreshEnabled,
    thresholdPx: thresholds.pullRefreshPx,
    onThresholdCrossed: () => haptic('light'),
    onRefresh: async () => {
      await Promise.allSettled([loadSuggestions(), loadCommunities(), loadInvitations()]);
    },
  });

  return (
    <div className="flex flex-col gap-5" {...pullToRefresh.handlers}>
      <PullToRefreshIndicator
        pullDistance={pullToRefresh.pullDistance}
        progress={pullToRefresh.progress}
        refreshing={pullToRefresh.refreshing}
        ready={pullToRefresh.readyToRefresh}
      />
      <PageHeader
        title="Discover"
        subtitle="Find people by @username or permanent RVN- ID, explore communities, and share secure invitations."
      />

      <div
        role="tablist"
        aria-label="Discovery sections"
        className="inline-flex flex-wrap items-center gap-1 p-1 rounded-[var(--riven-radius-md)] bg-[var(--riven-bg-subtle)] border border-[var(--riven-border)] w-fit"
      >
        {(
          [
            { id: 'search', label: 'Search & People' },
            { id: 'communities', label: `Communities (${joinedCommunities.length})` },
            { id: 'invitations', label: 'Invitations' },
          ] as const
        ).map((item) => (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={tab === item.id}
            onClick={() => setTab(item.id)}
            className={cn(
              'min-h-[38px] px-3.5 py-1.5 rounded-[var(--riven-radius-sm)] text-xs font-medium whitespace-nowrap transition-colors cursor-pointer',
              tab === item.id
                ? 'bg-[var(--riven-bg-surface)] text-[var(--riven-text-primary)] shadow-[var(--riven-shadow-sm)]'
                : 'text-[var(--riven-text-muted)] hover:text-[var(--riven-text-primary)]'
            )}
          >
            {item.label}
          </button>
        ))}
      </div>

      {tab === 'search' && (
        <div className="flex flex-col gap-6">
          <Surface className="flex flex-col gap-4">
            <form onSubmit={handleSearchSubmit} className="flex flex-col sm:flex-row gap-3 items-start">
              <div className="w-full flex-1">
                <Input
                  placeholder="Search @username, RVN-XXXXXX ID, display name, or community"
                  value={queryText}
                  onChange={(e) => {
                    setQueryText(e.target.value);
                    if (searchError) setSearchError(undefined);
                  }}
                  error={searchError}
                  leftAdornment={<Search className="size-4" />}
                  aria-label="Discovery search"
                />
              </div>
              <Button type="submit" size="md" loading={searching} className="w-full sm:w-auto min-h-[42px]">
                Search
              </Button>
            </form>

            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="inline-flex items-center gap-1.5">
                {(['all', 'people', 'communities'] as const).map((item) => (
                  <button
                    key={item}
                    type="button"
                    onClick={() => setFilter(item)}
                    className={cn(
                      'px-3 py-1.5 rounded-[var(--riven-radius-sm)] text-xs font-medium border transition-colors cursor-pointer capitalize',
                      filter === item
                        ? 'border-[var(--riven-accent)] bg-[var(--riven-accent-soft)] text-[var(--riven-accent)]'
                        : 'border-[var(--riven-border)] text-[var(--riven-text-secondary)] hover:bg-[var(--riven-bg-subtle)]'
                    )}
                  >
                    {item}
                  </button>
                ))}
              </div>

              {recentSearches.length > 0 && (
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="text-[var(--riven-text-muted)]">Recent:</span>
                  {recentSearches.map((term) => (
                    <button
                      key={term}
                      type="button"
                      onClick={() => {
                        setQueryText(term);
                        void executeSearch(term, filter);
                      }}
                      className="px-2 py-1 rounded-[var(--riven-radius-sm)] bg-[var(--riven-bg-subtle)] text-[var(--riven-text-secondary)] hover:text-[var(--riven-text-primary)] cursor-pointer"
                    >
                      {term}
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={clearRecentSearches}
                    className="text-[var(--riven-text-muted)] hover:text-[var(--riven-danger)] cursor-pointer inline-flex items-center gap-1"
                    aria-label="Clear recent searches"
                  >
                    <Trash2 className="size-3" />
                  </button>
                </div>
              )}
            </div>
          </Surface>

          {searchResult && (
            <section aria-label="Search results" className="flex flex-col gap-3">
              <div className="flex items-center justify-between">
                <h2 className="text-base font-semibold text-[var(--riven-text-primary)]">
                  Search results
                </h2>
                <Button variant="ghost" size="sm" onClick={() => setSearchResult(null)}>
                  Clear results
                </Button>
              </div>

              {searchResult.people.length === 0 && searchResult.communities.length === 0 ? (
                <EmptyState
                  icon={<Users className="size-5" />}
                  title="No matching people or communities"
                  description="Check the spelling of the @username or RVN- ID, or broaden your search filter."
                />
              ) : (
                <Surface padding="none" className="overflow-hidden">
                  <ul className="divide-y divide-[var(--riven-border)]">
                    {searchResult.people.map((person) => (
                      <li
                        key={person.uid}
                        className="px-5 py-4 flex items-center justify-between gap-4 hover:bg-[var(--riven-bg-subtle)]/60 transition-colors"
                      >
                        <div className="flex items-start gap-3.5 min-w-0">
                          <Avatar
                            name={person.displayName || person.username}
                            src={person.avatarUrl || undefined}
                            size="md"
                          />
                          <div className="min-w-0">
                            <p className="text-sm font-semibold text-[var(--riven-text-primary)] truncate">
                              {person.displayName}
                            </p>
                            <p className="text-xs font-mono text-[var(--riven-text-muted)] truncate">
                              @{person.username} · {person.publicId}
                            </p>
                            {person.bio && (
                              <p className="mt-1 text-xs text-[var(--riven-text-secondary)] line-clamp-1">
                                {person.bio}
                              </p>
                            )}
                          </div>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <Button
                            variant="secondary"
                            size="sm"
                            onClick={() => navigate(`/u/@${encodeURIComponent(person.username)}`)}
                          >
                            Profile
                          </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => openPersonModal(person)}
                          >
                            Message
                          </Button>
                        </div>
                      </li>
                    ))}

                    {searchResult.communities.map((comm) => {
                      const isMember = joinedIds.has(comm.id);
                      return (
                        <li
                          key={comm.id}
                          className="px-5 py-4 flex items-center justify-between gap-4 hover:bg-[var(--riven-bg-subtle)]/60 transition-colors"
                        >
                          <div className="min-w-0">
                            <p className="text-sm font-semibold text-[var(--riven-text-primary)] truncate">
                              {comm.name}
                            </p>
                            <p className="text-xs text-[var(--riven-text-muted)] mt-0.5">
                              /{comm.slug} · {comm.category} · {comm.memberCount} members
                            </p>
                            {comm.description && (
                              <p className="mt-1 text-xs text-[var(--riven-text-secondary)] line-clamp-1">
                                {comm.description}
                              </p>
                            )}
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            {isMember ? (
                              <Button
                                variant="secondary"
                                size="sm"
                                onClick={() => navigate(`/communities/${encodeURIComponent(comm.id)}`)}
                              >
                                Open
                              </Button>
                            ) : (
                              <Button
                                variant="primary"
                                size="sm"
                                loading={communityBusy}
                                onClick={() => void handleJoinCommunity(comm)}
                              >
                                Join
                              </Button>
                            )}
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                </Surface>
              )}
            </section>
          )}

          <section aria-labelledby="suggestions-heading" className="flex flex-col gap-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Sparkles className="size-4 text-[var(--riven-accent)]" aria-hidden="true" />
                <h2
                  id="suggestions-heading"
                  className="text-base font-semibold text-[var(--riven-text-primary)]"
                >
                  Suggested people
                </h2>
              </div>
              <Button variant="ghost" size="sm" onClick={() => void loadSuggestions()}>
                Refresh
              </Button>
            </div>

            {suggestionsLoading ? (
              <LoadingState label="Finding people with shared interests..." />
            ) : suggestionsError ? (
              <ErrorState
                title="Unable to load suggestions"
                message={suggestionsError}
                onRetry={loadSuggestions}
              />
            ) : suggestions.length === 0 ? (
              <EmptyState
                icon={<Users className="size-5" />}
                title="No suggestions right now"
                description="Add interests in You or join public communities to discover people with overlapping topics."
              />
            ) : (
              <Surface padding="none" className="overflow-hidden">
                <ul className="divide-y divide-[var(--riven-border)]">
                  {suggestions.map((person) => (
                    <li
                      key={person.uid}
                      className="px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-[var(--riven-bg-subtle)]/60 transition-colors"
                    >
                      <div className="flex items-start gap-3.5 min-w-0">
                        <Avatar
                          name={person.displayName || person.username}
                          src={person.avatarUrl || undefined}
                          size="md"
                        />
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-[var(--riven-text-primary)] truncate">
                            {person.displayName}
                          </p>
                          <p className="text-xs font-mono text-[var(--riven-text-muted)] truncate">
                            @{person.username} · {person.publicId}
                          </p>
                          <p className="mt-1 text-xs text-[var(--riven-accent)] font-medium">
                            {person.reason}
                          </p>
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0 self-end sm:self-center">
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() => navigate(`/u/@${encodeURIComponent(person.username)}`)}
                        >
                          View profile
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => openPersonModal(person)}
                        >
                          Message
                        </Button>
                        <button
                          type="button"
                          onClick={() => void handleDismissSuggestion(person.uid)}
                          aria-label={`Dismiss suggestion for ${person.displayName}`}
                          className="p-2 rounded-[var(--riven-radius-sm)] text-[var(--riven-text-muted)] hover:bg-[var(--riven-bg-subtle)] hover:text-[var(--riven-text-primary)] cursor-pointer"
                        >
                          <X className="size-4" />
                        </button>
                      </div>
                    </li>
                  ))}
                </ul>
              </Surface>
            )}
          </section>
        </div>
      )}

      {tab === 'communities' && (
        <div className="flex flex-col gap-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-[var(--riven-text-primary)]">
                Explore &amp; manage communities
              </h2>
              <p className="text-xs text-[var(--riven-text-muted)] mt-0.5">
                Join public interest spaces or create a private invite-only community.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                variant="secondary"
                size="md"
                leftIcon={<Compass className="size-4" />}
                onClick={() => navigate('/communities')}
              >
                Open full directory
              </Button>
              <Button
                variant="primary"
                size="md"
                leftIcon={<Plus className="size-4" />}
                onClick={() => setCreateOpen(true)}
              >
                Create community
              </Button>
            </div>
          </div>

          {communitiesError && (
            <ErrorState
              title="Community update issue"
              message={communitiesError}
              onRetry={loadCommunities}
            />
          )}

          {communitiesLoading ? (
            <LoadingState label="Loading communities..." />
          ) : (
            <>
              {joinedCommunities.length > 0 && (
                <section className="flex flex-col gap-3">
                  <h3 className="text-sm font-semibold text-[var(--riven-text-secondary)]">
                    Your communities
                  </h3>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    {joinedCommunities.map((comm) => (
                      <Surface key={comm.id} className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-[var(--riven-text-primary)] truncate">
                            {comm.name}
                          </p>
                          <p className="text-xs text-[var(--riven-text-muted)] mt-0.5">
                            {comm.visibility} · {comm.category} · {comm.memberCount} members
                          </p>
                          {comm.description && (
                            <p className="mt-1.5 text-xs text-[var(--riven-text-secondary)] line-clamp-2">
                              {comm.description}
                            </p>
                          )}
                        </div>
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() => navigate(`/communities/${encodeURIComponent(comm.id)}`)}
                        >
                          Open
                        </Button>
                      </Surface>
                    ))}
                  </div>
                </section>
              )}

              <section className="flex flex-col gap-3">
                <h3 className="text-sm font-semibold text-[var(--riven-text-secondary)]">
                  Public directory
                </h3>
                {publicCommunities.length === 0 ? (
                  <EmptyState
                    icon={<Compass className="size-5" />}
                    title="No public communities yet"
                    description="Create the first public community to start topic-based discussions."
                  />
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    {publicCommunities.map((comm) => {
                      const isMember = joinedIds.has(comm.id);
                      return (
                        <Surface key={comm.id} className="flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <p className="text-sm font-semibold text-[var(--riven-text-primary)] truncate">
                              {comm.name}
                            </p>
                            <p className="text-xs text-[var(--riven-text-muted)] mt-0.5">
                              /{comm.slug} · {comm.category} · {comm.memberCount} members
                            </p>
                            {comm.description && (
                              <p className="mt-1.5 text-xs text-[var(--riven-text-secondary)] line-clamp-2">
                                {comm.description}
                              </p>
                            )}
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => navigate(`/communities/${encodeURIComponent(comm.id)}`)}
                            >
                              Details
                            </Button>
                            {!isMember && (
                              <Button
                                variant="primary"
                                size="sm"
                                loading={communityBusy}
                                onClick={() => void handleJoinCommunity(comm)}
                              >
                                Join
                              </Button>
                            )}
                          </div>
                        </Surface>
                      );
                    })}
                  </div>
                )}
              </section>
            </>
          )}
        </div>
      )}

      {tab === 'invitations' && (
        <div className="flex flex-col gap-6">
          <Surface className="flex flex-col gap-4">
            <div>
              <h2 className="text-base font-semibold text-[var(--riven-text-primary)]">
                Create an invitation link
              </h2>
              <p className="text-xs text-[var(--riven-text-muted)] mt-0.5">
                Shareable links verify against a cryptographic token hash and never expose private
                email addresses or permanent IDs in URLs.
              </p>
            </div>

            {inviteError && (
              <div
                role="alert"
                className="p-3 rounded-[var(--riven-radius-md)] border border-[var(--riven-danger)]/40 bg-[var(--riven-danger)]/10 text-xs text-[var(--riven-danger)]"
              >
                {inviteError}
              </div>
            )}

            <form onSubmit={handleCreateInvitation} className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="flex flex-col gap-1.5">
                <label className="text-sm font-medium text-[var(--riven-text-primary)]">
                  Invitation type
                </label>
                <select
                  value={inviteType}
                  onChange={(e) => setInviteType(e.target.value as 'profile' | 'community')}
                  className="min-h-[42px] px-3 rounded-[var(--riven-radius-md)] border border-[var(--riven-border)] bg-[var(--riven-bg-surface)] text-sm text-[var(--riven-text-primary)]"
                >
                  <option value="profile">Profile invite (connect with me)</option>
                  <option value="community">Community invite</option>
                </select>
              </div>

              {inviteType === 'community' ? (
                <div className="flex flex-col gap-1.5">
                  <label className="text-sm font-medium text-[var(--riven-text-primary)]">
                    Community
                  </label>
                  <select
                    value={inviteCommunityId}
                    onChange={(e) => setInviteCommunityId(e.target.value)}
                    className="min-h-[42px] px-3 rounded-[var(--riven-radius-md)] border border-[var(--riven-border)] bg-[var(--riven-bg-surface)] text-sm text-[var(--riven-text-primary)]"
                  >
                    {joinedCommunities.length === 0 && <option value="">No joined communities</option>}
                    {joinedCommunities.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name} ({c.visibility})
                      </option>
                    ))}
                  </select>
                </div>
              ) : (
                <div className="flex flex-col gap-1.5">
                  <span className="text-sm font-medium text-[var(--riven-text-primary)]">
                    Target
                  </span>
                  <div className="min-h-[42px] px-3 flex items-center rounded-[var(--riven-radius-md)] border border-[var(--riven-border)] bg-[var(--riven-bg-subtle)] text-sm text-[var(--riven-text-secondary)]">
                    {profile?.displayName} (@{profile?.username})
                  </div>
                </div>
              )}

              <Input
                label="Maximum uses"
                type="number"
                min={1}
                max={1000}
                value={inviteMaxUses}
                onChange={(e) => setInviteMaxUses(Math.max(1, Number(e.target.value) || 1))}
              />

              <div className="flex flex-col gap-1.5">
                <label className="text-sm font-medium text-[var(--riven-text-primary)]">
                  Expires after
                </label>
                <select
                  value={inviteExpiryHours}
                  onChange={(e) => setInviteExpiryHours(Number(e.target.value))}
                  className="min-h-[42px] px-3 rounded-[var(--riven-radius-md)] border border-[var(--riven-border)] bg-[var(--riven-bg-surface)] text-sm text-[var(--riven-text-primary)]"
                >
                  <option value={24}>24 hours</option>
                  <option value={72}>3 days</option>
                  <option value={168}>7 days</option>
                  <option value={720}>30 days</option>
                </select>
              </div>

              <div className="sm:col-span-2 flex justify-end">
                <Button
                  type="submit"
                  size="md"
                  loading={creatingInvite}
                  leftIcon={<Link2 className="size-4" />}
                >
                  Generate invite link
                </Button>
              </div>
            </form>

            {createdShareUrl && (
              <div className="p-3.5 rounded-[var(--riven-radius-md)] border border-[var(--riven-accent)]/40 bg-[var(--riven-accent-soft)] flex flex-col gap-2">
                <p className="text-xs font-semibold text-[var(--riven-text-primary)]">
                  Copy your invitation link now (the raw secret token is not stored after creation):
                </p>
                <div className="flex items-center gap-2">
                  <code className="flex-1 text-xs font-mono break-all text-[var(--riven-text-primary)] bg-[var(--riven-bg-surface)] px-2.5 py-2 rounded-[var(--riven-radius-sm)] border border-[var(--riven-border)]">
                    {createdShareUrl}
                  </code>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={handleCopyShareUrl}
                    leftIcon={copiedUrl ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
                  >
                    {copiedUrl ? 'Copied' : 'Copy'}
                  </Button>
                  <Button
                    variant="primary"
                    size="sm"
                    onClick={() => setInviteQrOpen(true)}
                    leftIcon={<QrCode className="size-3.5" />}
                  >
                    QR
                  </Button>
                </div>
                <QrCodeModal
                  open={inviteQrOpen}
                  onClose={() => setInviteQrOpen(false)}
                  title={inviteType === 'community' ? 'Community Invite QR' : 'Profile Invite QR'}
                  subtitle="Scan to accept this RIVEN invitation link."
                  value={createdShareUrl}
                  fileName={`riven-invite-${inviteType}-qr.png`}
                />
              </div>
            )}
          </Surface>

          <section className="flex flex-col gap-3">
            <h3 className="text-sm font-semibold text-[var(--riven-text-secondary)]">
              Your created invitations
            </h3>
            {invitationsLoading ? (
              <LoadingState label="Loading invitations..." />
            ) : invitations.length === 0 ? (
              <EmptyState
                icon={<Mail className="size-5" />}
                title="No invitations created"
                description="Generate a profile or community link above to invite others safely."
              />
            ) : (
              <div className="flex flex-col gap-2.5">
                {invitations.map((inv) => (
                  <Surface
                    key={inv.id}
                    className="flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-[var(--riven-text-primary)] truncate">
                        {inv.targetLabel}
                      </p>
                      <p className="text-xs text-[var(--riven-text-muted)] font-mono mt-0.5">
                        {inv.type} · {inv.usageCount}/{inv.maxUses} uses ·{' '}
                        {inv.revoked ? 'Revoked' : 'Active'}
                      </p>
                    </div>
                    {!inv.revoked && (
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => void handleRevokeInvitation(inv.id)}
                      >
                        Revoke
                      </Button>
                    )}
                  </Surface>
                ))}
              </div>
            )}
          </section>
        </div>
      )}

      {/* Person Profile, Message Request, Block, and Report Dialog */}
      <Dialog
        open={selectedPerson !== null}
        onClose={() => setSelectedPerson(null)}
        title={selectedPerson?.displayName || 'Profile'}
        description={
          selectedPerson ? `@${selectedPerson.username} · ${selectedPerson.publicId}` : undefined
        }
        footer={
          selectedPerson && (
            <div className="flex w-full items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => setReportOpen((prev) => !prev)}
                  leftIcon={<Flag className="size-3.5" />}
                >
                  Report
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => void handleBlockPerson()}
                  leftIcon={<Ban className="size-3.5" />}
                >
                  Block
                </Button>
              </div>
              <div className="flex items-center gap-2">
                <Button
                  variant="primary"
                  size="sm"
                  onClick={() => {
                    const uname = selectedPerson.username;
                    setSelectedPerson(null);
                    navigate(`/u/@${encodeURIComponent(uname)}`);
                  }}
                >
                  Open full profile
                </Button>
                <Button variant="secondary" size="sm" onClick={() => setSelectedPerson(null)}>
                  Close
                </Button>
              </div>
            </div>
          )
        }
      >
        {selectedPerson && (
          <div className="flex flex-col gap-4">
            <div className="flex items-start gap-3.5">
              <Avatar
                name={selectedPerson.displayName || selectedPerson.username}
                src={selectedPerson.avatarUrl || undefined}
                size="lg"
              />
              <div className="min-w-0">
                <p className="text-sm text-[var(--riven-text-primary)]">
                  {selectedPerson.bio || 'No bio added yet.'}
                </p>
                {selectedPerson.location && (
                  <p className="text-xs text-[var(--riven-text-muted)] mt-1">
                    {selectedPerson.location}
                  </p>
                )}
              </div>
            </div>

            {personFeedback && (
              <div
                role="status"
                className="p-3 rounded-[var(--riven-radius-md)] border border-[var(--riven-accent)]/40 bg-[var(--riven-accent-soft)] text-xs text-[var(--riven-text-primary)]"
              >
                {personFeedback}
              </div>
            )}

            {personError && (
              <div
                role="alert"
                className="p-3 rounded-[var(--riven-radius-md)] border border-[var(--riven-danger)]/40 bg-[var(--riven-danger)]/10 text-xs text-[var(--riven-danger)]"
              >
                {personError}
              </div>
            )}

            {!reportOpen ? (
              selectedPerson.messagePermission === 'nobody' ? (
                <p className="text-xs text-[var(--riven-text-muted)] p-3 rounded-[var(--riven-radius-md)] bg-[var(--riven-bg-subtle)] border border-[var(--riven-border)]">
                  @{selectedPerson.username} is not accepting new messages from discovery right now.
                </p>
              ) : (
                <form onSubmit={handleSendMessageRequest} className="flex flex-col gap-3">
                  <label
                    htmlFor="first-message-input"
                    className="text-xs font-semibold text-[var(--riven-text-primary)]"
                  >
                    {selectedPerson.firstMessageMode === 'direct'
                      ? 'Send a first message (delivers to their inbox)'
                      : 'Send a message request'}
                  </label>
                  <textarea
                    id="first-message-input"
                    rows={3}
                    maxLength={500}
                    placeholder={`Introduce yourself to ${selectedPerson.displayName}...`}
                    value={messageText}
                    onChange={(e) => setMessageText(e.target.value)}
                    className="w-full px-3 py-2 rounded-[var(--riven-radius-md)] border border-[var(--riven-border)] bg-[var(--riven-bg-surface)] text-sm text-[var(--riven-text-primary)] focus:outline-none focus:border-[var(--riven-accent)]"
                  />
                  <Button
                    type="submit"
                    size="md"
                    loading={sendingMessage}
                    leftIcon={<MessageSquarePlus className="size-4" />}
                  >
                    {selectedPerson.firstMessageMode === 'direct'
                      ? 'Send & open chat'
                      : 'Send message request'}
                  </Button>
                </form>
              )
            ) : (
              <form
                onSubmit={handleReportSubmit}
                className="flex flex-col gap-3 p-3.5 rounded-[var(--riven-radius-md)] border border-[var(--riven-border)] bg-[var(--riven-bg-subtle)]"
              >
                <p className="text-xs font-semibold text-[var(--riven-text-primary)]">
                  Report @{selectedPerson.username}
                </p>
                <select
                  value={reportReason}
                  onChange={(e) => setReportReason(e.target.value)}
                  className="min-h-[38px] px-2.5 rounded-[var(--riven-radius-sm)] border border-[var(--riven-border)] bg-[var(--riven-bg-surface)] text-xs text-[var(--riven-text-primary)]"
                >
                  <option value="Harassment or unwanted contact">Harassment or unwanted contact</option>
                  <option value="Impersonation">Impersonation</option>
                  <option value="Spam or automated abuse">Spam or automated abuse</option>
                  <option value="Other policy violation">Other policy violation</option>
                </select>
                <textarea
                  rows={2}
                  maxLength={600}
                  placeholder="Optional details for moderation review..."
                  value={reportExplanation}
                  onChange={(e) => setReportExplanation(e.target.value)}
                  className="w-full px-2.5 py-2 rounded-[var(--riven-radius-sm)] border border-[var(--riven-border)] bg-[var(--riven-bg-surface)] text-xs text-[var(--riven-text-primary)]"
                />
                <div className="flex justify-end gap-2">
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => setReportOpen(false)}
                  >
                    Cancel
                  </Button>
                  <Button type="submit" variant="danger" size="sm" loading={submittingReport}>
                    Submit report
                  </Button>
                </div>
              </form>
            )}
          </div>
        )}
      </Dialog>

      {/* Create Community Dialog */}
      <Dialog
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Create a community"
        description="Launch a public space anyone can discover, or a private invite-only space."
      >
        <form onSubmit={handleCreateCommunity} className="flex flex-col gap-4" noValidate>
          {commFormError && (
            <div
              role="alert"
              className="p-3 rounded-[var(--riven-radius-md)] border border-[var(--riven-danger)]/40 bg-[var(--riven-danger)]/10 text-xs text-[var(--riven-danger)]"
            >
              {commFormError}
            </div>
          )}

          <Input
            label="Community name"
            placeholder="e.g. TypeScript Builders"
            value={commName}
            onChange={(e) => setCommName(e.target.value)}
          />
          <Input
            label="URL slug (optional)"
            placeholder="typescript-builders"
            value={commSlug}
            onChange={(e) => setCommSlug(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ''))}
            hint="Lowercase letters, numbers, and hyphens."
          />

          <div className="grid grid-cols-2 gap-3">
            <Input
              label="Category"
              value={commCategory}
              onChange={(e) => setCommCategory(e.target.value)}
            />
            <div className="flex flex-col gap-1.5">
              <label className="text-sm font-medium text-[var(--riven-text-primary)]">
                Visibility
              </label>
              <select
                value={commVisibility}
                onChange={(e) => setCommVisibility(e.target.value as 'public' | 'private')}
                className="min-h-[42px] px-3 rounded-[var(--riven-radius-md)] border border-[var(--riven-border)] bg-[var(--riven-bg-surface)] text-sm text-[var(--riven-text-primary)]"
              >
                <option value="public">Public</option>
                <option value="private">Private (invite only)</option>
              </select>
            </div>
          </div>

          <div className="flex flex-col gap-1.5">
            <label className="text-sm font-medium text-[var(--riven-text-primary)]">
              Description
            </label>
            <textarea
              rows={3}
              maxLength={600}
              placeholder="What is this community about?"
              value={commDesc}
              onChange={(e) => setCommDesc(e.target.value)}
              className="w-full px-3 py-2 rounded-[var(--riven-radius-md)] border border-[var(--riven-border)] bg-[var(--riven-bg-surface)] text-sm text-[var(--riven-text-primary)]"
            />
          </div>

          <Input
            label="Cover image URL (optional)"
            placeholder="https://example.com/cover.png"
            value={commImageUrl}
            onChange={(e) => setCommImageUrl(e.target.value)}
          />

          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setCreateOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" loading={commSaving}>
              Create community
            </Button>
          </div>
        </form>
      </Dialog>

      {/* Community Details & Rooms Dialog */}
      <Dialog
        open={selectedCommunity !== null}
        onClose={() => setSelectedCommunity(null)}
        title={selectedCommunity?.name || 'Community'}
        description={
          selectedCommunity
            ? `/${selectedCommunity.slug} · ${selectedCommunity.visibility} · ${selectedCommunity.memberCount} members`
            : undefined
        }
        footer={
          selectedCommunity && (
            <div className="flex w-full items-center justify-between gap-2">
              {joinedIds.has(selectedCommunity.id) ? (
                selectedCommunity.ownerUid === uid ? (
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => {
                      setInviteType('community');
                      setInviteCommunityId(selectedCommunity.id);
                      setSelectedCommunity(null);
                      setTab('invitations');
                    }}
                    leftIcon={<Link2 className="size-3.5" />}
                  >
                    Create invite
                  </Button>
                ) : (
                  <Button
                    variant="danger"
                    size="sm"
                    loading={communityBusy}
                    onClick={() => void handleLeaveCommunity(selectedCommunity)}
                  >
                    Leave community
                  </Button>
                )
              ) : (
                <Button
                  variant="primary"
                  size="sm"
                  loading={communityBusy}
                  onClick={() => void handleJoinCommunity(selectedCommunity)}
                >
                  Join community
                </Button>
              )}
              {joinedIds.has(selectedCommunity.id) && (
                <Button
                  variant="secondary"
                  size="sm"
                  leftIcon={<Radio className="size-3.5" />}
                  onClick={() => {
                    const cid = selectedCommunity.id;
                    setSelectedCommunity(null);
                    navigate(`/rooms?community=${encodeURIComponent(cid)}`);
                  }}
                >
                  Live Rooms
                </Button>
              )}
              <Button variant="secondary" size="sm" onClick={() => setSelectedCommunity(null)}>
                Close
              </Button>
            </div>
          )
        }
      >
        {selectedCommunity && (
          <div className="flex flex-col gap-4">
            <p className="text-sm text-[var(--riven-text-secondary)]">
              {selectedCommunity.description || 'No description provided.'}
            </p>
            <div className="flex flex-col gap-2">
              <p className="text-xs font-semibold text-[var(--riven-text-primary)]">
                Community rooms
              </p>
              {roomsLoading ? (
                <LoadingState label="Loading rooms..." />
              ) : selectedRooms.length === 0 ? (
                <p className="text-xs text-[var(--riven-text-muted)]">
                  {selectedCommunity.visibility === 'private' && !joinedIds.has(selectedCommunity.id)
                    ? 'Join via invitation to view rooms.'
                    : 'No rooms available yet.'}
                </p>
              ) : (
                <ul className="divide-y divide-[var(--riven-border)] border border-[var(--riven-border)] rounded-[var(--riven-radius-md)]">
                  {selectedRooms.map((room) => (
                    <li key={room.id} className="px-3 py-2.5 flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <Hash className="size-4 text-[var(--riven-text-muted)] shrink-0" />
                        <div className="min-w-0">
                          <p className="text-xs font-semibold text-[var(--riven-text-primary)] truncate">
                            {room.name}
                          </p>
                          <p className="text-[11px] text-[var(--riven-text-muted)] truncate">
                            {room.topic}
                          </p>
                        </div>
                      </div>
                      <span className="text-[11px] font-mono text-[var(--riven-text-muted)] shrink-0">
                        {room.roomType}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        )}
      </Dialog>
    </div>
  );
}
