import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  Activity as ActivityIcon,
  ArrowLeft,
  Clock,
  Compass,
  Film,
  Lock,
  MessageSquarePlus,
  Music2,
  Pin,
  Plus,
  Shield,
  Sparkles,
  Trash2,
  UserX,
  Users,
  X,
} from 'lucide-react';
import { useFirebase } from '../../app/providers/FirebaseProvider';
import { EmptyState } from '../../components/feedback/EmptyState';
import { ErrorState } from '../../components/feedback/ErrorState';
import { LoadingState } from '../../components/feedback/LoadingState';
import { Button } from '../../components/ui/Button';
import { Dialog } from '../../components/ui/Dialog';
import { Input } from '../../components/ui/Input';
import { Surface } from '../../components/ui/Surface';
import { useDocumentTitle } from '../../hooks/useDocumentTitle';
import { cn } from '../../lib/utilities/cn';
import { messageRequestCreateSchema, reportCreateSchema } from '../../lib/validation/primitives';
import {
  blockUserAccount,
  preflightDirectMessage,
  sendFirstMessageRequest,
  submitAbuseReport,
} from '../../services/discoveryService';
import {
  fetchConversationById,
  openOrCreateDirectConversation,
  sendConversationMessage,
} from '../../services/messagingService';
import { listMomentHighlights } from '../../services/momentHighlightService';
import {
  formatMomentRelativeTime,
  formatMomentTimeRemaining,
} from '../../services/momentService';
import { dispatchNotification } from '../../services/notificationService';
import {
  deleteProfileActivity,
  fetchResolvedProfile,
  publishProfileActivity,
} from '../../services/profileService';
import { realtimeManager } from '../../services/realtimeService';
import type {
  EffectivePresenceStatus,
  MomentHighlight,
  ResolvedProfileView,
} from '../../types/domain';
import {
  MomentComposerModal,
  MomentViewerModal,
  useMomentsFeed,
} from '../moments';
import { MomentHighlightViewerModal } from '../moments/MomentHighlightViewerModal';
import { getMomentTextTheme } from '../moments/momentThemes';
import { ProfileEditModal } from './ProfileEditModal';
import { ProfileHeader } from './ProfileHeader';
import { useCalls } from '../calls';

type ProfileTab = 'overview' | 'moments' | 'communities' | 'activity';

function formatDateTime(iso: unknown): string {
  if (typeof iso !== 'string' || !iso) return '';
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return '';
  return new Date(ms).toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

function getVisibilityLabel(val: string): string {
  if (val === 'communities') return 'Shared communities';
  if (val === 'nobody') return 'Private';
  return 'Everyone';
}

export function ProfilePage() {
  const { identifier } = useParams<{ identifier?: string }>();
  const navigate = useNavigate();
  const { user, profile: ownAuthProfile, settings, interests, refreshAccount } = useFirebase();
  const { openCallPreview } = useCalls();

  const targetIdentifier = identifier ? decodeURIComponent(identifier) : 'me';

  const [resolved, setResolved] = useState<ResolvedProfileView | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<ProfileTab>('overview');
  const [presenceStatus, setPresenceStatus] = useState<EffectivePresenceStatus>('offline');

  const [editOpen, setEditOpen] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  // Owner activity composer
  const [activityComposerOpen, setActivityComposerOpen] = useState(false);
  const [activityKind, setActivityKind] = useState<'milestone' | 'profile_update'>('milestone');
  const [activityTitle, setActivityTitle] = useState('');
  const [activityDetail, setActivityDetail] = useState('');
  const [activityBusy, setActivityBusy] = useState(false);

  // Visitor message dialog
  const [messageOpen, setMessageOpen] = useState(false);
  const [messageDraft, setMessageDraft] = useState('');
  const [messageBusy, setMessageBusy] = useState(false);
  const [messageError, setMessageError] = useState<string | null>(null);

  // Visitor report & block dialogs
  const [reportOpen, setReportOpen] = useState(false);
  const [reportReason, setReportReason] = useState('Harassment or unwanted contact');
  const [reportExplanation, setReportExplanation] = useState('');
  const [reportBusy, setReportBusy] = useState(false);
  const [blockOpen, setBlockOpen] = useState(false);
  const [blockBusy, setBlockBusy] = useState(false);

  // Active Moments & Pinned Highlights on profile
  const [momentViewerOwnerUid, setMomentViewerOwnerUid] = useState<string | null>(null);
  const [momentComposerOpen, setMomentComposerOpen] = useState(false);
  const [highlights, setHighlights] = useState<MomentHighlight[]>([]);
  const [activeHighlight, setActiveHighlight] = useState<MomentHighlight | null>(null);

  const momentsEnabled = Boolean(user && resolved && !resolved.restricted);
  const {
    stacks: momentStacks,
    loading: momentsLoading,
    error: momentsError,
    refresh: refreshMoments,
    handleMomentViewed,
    handleReactionUpdated,
    handleMomentRemoved,
    handleBlockedOwner,
  } = useMomentsFeed(momentsEnabled);

  const refreshHighlights = useCallback(async (uid: string | undefined) => {
    if (!uid) {
      setHighlights([]);
      return;
    }
    const items = await listMomentHighlights(uid);
    setHighlights(items);
  }, []);

  useEffect(() => {
    if (!resolved || resolved.restricted) {
      setHighlights([]);
      return;
    }
    void refreshHighlights(resolved.uid);
  }, [resolved?.uid, resolved?.restricted, refreshHighlights]);

  const profileMomentStack = useMemo(
    () => (resolved ? momentStacks.find((s) => s.ownerUid === resolved.uid) ?? null : null),
    [momentStacks, resolved]
  );

  useDocumentTitle(resolved ? `${resolved.displayName} (@${resolved.username})` : 'Profile');

  const loadProfile = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetchResolvedProfile(targetIdentifier);
      setResolved(res.profile);
    } catch (err) {
      setResolved(null);
      setError(err instanceof Error ? err.message : 'Unable to load this profile.');
    } finally {
      setLoading(false);
    }
  }, [targetIdentifier]);

  useEffect(() => {
    setTab('overview');
    setFeedback(null);
    void loadProfile();
  }, [loadProfile]);

  useEffect(() => {
    if (!resolved || resolved.isOwnProfile || !resolved.canViewPresence) {
      setPresenceStatus('offline');
      return;
    }
    realtimeManager.watchPeers([resolved.uid]);
    return realtimeManager.subscribePresence((map) => {
      setPresenceStatus(map[resolved.uid]?.status ?? 'offline');
    });
  }, [resolved]);

  const sharedInterestIdSet = useMemo(
    () => new Set((resolved?.sharedInterests ?? []).map((item) => item.interestId)),
    [resolved]
  );

  const handleSavedProfile = async () => {
    await refreshAccount();
    if (
      identifier &&
      ownAuthProfile &&
      identifier.replace(/^@/, '').toLowerCase() !== ownAuthProfile.username.toLowerCase() &&
      resolved?.isOwnProfile
    ) {
      navigate('/profile', { replace: true });
      return;
    }
    await loadProfile();
    setFeedback('Your personal profile has been updated.');
  };

  const handlePublishActivity = async (e: FormEvent) => {
    e.preventDefault();
    if (!user || !activityTitle.trim()) return;
    setActivityBusy(true);
    try {
      await publishProfileActivity({
        ownerUid: user.uid,
        kind: activityKind,
        title: activityTitle,
        detail: activityDetail,
        visibility: 'public',
      });
      setActivityTitle('');
      setActivityDetail('');
      setActivityComposerOpen(false);
      await loadProfile();
      setFeedback('Activity entry published to your profile.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to publish activity update.');
    } finally {
      setActivityBusy(false);
    }
  };

  const handleDeleteActivity = async (activityId: string) => {
    try {
      await deleteProfileActivity(activityId);
      setResolved((prev) =>
        prev
          ? {
              ...prev,
              activities: prev.activities.filter((item) => item.id !== activityId),
            }
          : prev
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to remove activity entry.');
    }
  };

  const handlePrimaryMessageClick = () => {
    if (!resolved || resolved.isOwnProfile) return;
    if (resolved.existingConversationId) {
      navigate(`/chats?c=${encodeURIComponent(resolved.existingConversationId)}`);
      return;
    }
    setMessageDraft('');
    setMessageError(null);
    setMessageOpen(true);
  };

  const handleProfileCallClick = (callType: 'voice' | 'video') => {
    if (!resolved || resolved.isOwnProfile || !resolved.canCall) return;
    openCallPreview({
      conversationId: resolved.existingConversationId ?? undefined,
      targetUid: resolved.existingConversationId ? undefined : resolved.uid,
      title: resolved.displayName || resolved.username,
      avatarUrl: resolved.avatarUrl,
      conversationType: 'direct',
      callType,
    });
  };

  const handleSendInitialMessage = async (e: FormEvent) => {
    e.preventDefault();
    if (!user || !resolved) return;
    setMessageError(null);

    const parsed = messageRequestCreateSchema.safeParse({
      recipientUid: resolved.uid,
      initialMessagePreview: messageDraft,
    });
    if (!parsed.success) {
      setMessageError(parsed.error.issues[0]?.message ?? 'Enter a message.');
      return;
    }

    setMessageBusy(true);
    try {
      const preflight = await preflightDirectMessage(resolved.uid);
      if (!preflight.allowed) {
        setMessageError(preflight.reason || 'This member cannot receive messages right now.');
        return;
      }

      if (preflight.existingConversationId || preflight.route === 'direct') {
        const convId =
          preflight.existingConversationId ||
          (await openOrCreateDirectConversation(user.uid, resolved.uid));
        const conv = await fetchConversationById(convId);
        if (conv) {
          await sendConversationMessage({
            conversation: conv,
            senderUid: user.uid,
            senderName: ownAuthProfile?.displayName || ownAuthProfile?.username || 'Member',
            type: 'text',
            text: parsed.data.initialMessagePreview,
            readReceiptsEnabled: settings?.read_receipts_enabled !== false,
          });
        }
        setMessageOpen(false);
        navigate(`/chats?c=${encodeURIComponent(convId)}`);
        return;
      }

      await sendFirstMessageRequest(
        user.uid,
        parsed.data.recipientUid,
        parsed.data.initialMessagePreview
      );
      void dispatchNotification({
        recipientUid: resolved.uid,
        senderUid: user.uid,
        type: 'message_request',
        title: `${ownAuthProfile?.displayName || ownAuthProfile?.username || 'Someone'} sent a message request`,
        body: parsed.data.initialMessagePreview.slice(0, 140),
        referenceId: user.uid,
      });
      setMessageOpen(false);
      setMessageDraft('');
      setFeedback(`Message request sent to @${resolved.username}.`);
    } catch (err) {
      setMessageError(err instanceof Error ? err.message : 'Unable to send message.');
    } finally {
      setMessageBusy(false);
    }
  };

  const handleReportSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!user || !resolved) return;

    const parsed = reportCreateSchema.safeParse({
      reportedUid: resolved.uid,
      reason: reportReason,
      explanation: reportExplanation,
      referenceType: 'user',
      referenceId: resolved.uid,
    });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? 'Review your report details.');
      return;
    }

    setReportBusy(true);
    try {
      await submitAbuseReport({
        reporterUid: user.uid,
        ...parsed.data,
      });
      setReportOpen(false);
      setReportExplanation('');
      setFeedback('Report submitted for moderation review. You can review it in You.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to submit report.');
    } finally {
      setReportBusy(false);
    }
  };

  const handleBlockConfirm = async () => {
    if (!user || !resolved) return;
    setBlockBusy(true);
    try {
      await blockUserAccount(user.uid, resolved.uid, 'Blocked from personal profile');
      setBlockOpen(false);
      setResolved(null);
      setError('You blocked this account. Their profile and direct messages are now hidden.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to block account.');
    } finally {
      setBlockBusy(false);
    }
  };

  if (loading) {
    return (
      <div className="mx-auto max-w-5xl py-10">
        <LoadingState label="Loading personal profile..." />
      </div>
    );
  }

  if (!resolved) {
    return (
      <div className="mx-auto max-w-2xl py-6 flex flex-col gap-5">
        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => navigate(-1)}
            leftIcon={<ArrowLeft className="size-4" />}
          >
            Back
          </Button>
        </div>

        <EmptyState
          icon={<UserX className="size-5" />}
          title="Profile unavailable"
          description={
            error ||
            'This profile may be private, non-discoverable, deactivated, or unavailable to your account.'
          }
          action={
            <div className="flex flex-wrap items-center justify-center gap-2">
              <Button variant="primary" size="md" onClick={() => navigate('/discover')}>
                Explore Discover
              </Button>
              <Button variant="secondary" size="md" onClick={() => navigate('/profile')}>
                View your profile
              </Button>
            </div>
          }
        />
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-5xl flex flex-col gap-6">
      {/* Top breadcrumb bar when viewing another member */}
      {!resolved.isOwnProfile && (
        <div className="flex items-center justify-between gap-3">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => navigate(-1)}
            leftIcon={<ArrowLeft className="size-4" />}
          >
            Back
          </Button>
          <Link
            to="/profile"
            className="text-xs font-medium text-[var(--riven-accent)] hover:underline whitespace-nowrap"
          >
            View your profile
          </Link>
        </div>
      )}

      {feedback && (
        <div
          role="status"
          className="px-4 py-3 rounded-[var(--riven-radius-md)] border border-[var(--riven-accent)]/40 bg-[var(--riven-accent-soft)] text-xs sm:text-sm text-[var(--riven-text-primary)] flex items-center justify-between gap-3"
        >
          <span>{feedback}</span>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            aria-label="Dismiss notification"
            className="p-1 text-[var(--riven-text-muted)] hover:text-[var(--riven-text-primary)] cursor-pointer"
          >
            <X className="size-4" />
          </button>
        </div>
      )}

      {error && (
        <ErrorState title="Profile update issue" message={error} onRetry={loadProfile} />
      )}

      <ProfileHeader
        profile={resolved}
        presenceStatus={presenceStatus}
        activeMomentStack={profileMomentStack}
        onOpenMoment={
          profileMomentStack && profileMomentStack.moments.length > 0
            ? () => setMomentViewerOwnerUid(resolved.uid)
            : undefined
        }
        onEdit={resolved.isOwnProfile ? () => setEditOpen(true) : undefined}
        onMessageAction={!resolved.isOwnProfile ? handlePrimaryMessageClick : undefined}
        onCallAction={!resolved.isOwnProfile ? handleProfileCallClick : undefined}
        onReport={!resolved.isOwnProfile ? () => setReportOpen(true) : undefined}
        onBlock={!resolved.isOwnProfile ? () => setBlockOpen(true) : undefined}
      />

      {/* Restricted View Notice */}
      {resolved.restricted ? (
        <Surface subtle className="flex items-start gap-3">
          <Lock className="size-4 text-[var(--riven-text-muted)] shrink-0 mt-0.5" aria-hidden="true" />
          <div>
            <h2 className="text-sm font-semibold text-[var(--riven-text-primary)]">
              Limited profile visibility
            </h2>
            <p className="mt-1 text-xs text-[var(--riven-text-secondary)] leading-relaxed">
              {resolved.restrictionReason}
            </p>
          </div>
        </Surface>
      ) : (
        <>
          {/* Profile Section Navigation */}
          <div className="flex items-center justify-between gap-3 border-b border-[var(--riven-border)] pb-3">
            <div
              role="tablist"
              aria-label="Personal profile sections"
              className="inline-flex items-center gap-1 p-1 rounded-[var(--riven-radius-md)] bg-[var(--riven-bg-subtle)] border border-[var(--riven-border)] overflow-x-auto no-scrollbar max-w-full"
            >
              {(
                [
                  { id: 'overview', label: 'Overview' },
                  {
                    id: 'moments',
                    label:
                      profileMomentStack && profileMomentStack.moments.length > 0
                        ? `Moments (${profileMomentStack.moments.length})`
                        : 'Moments',
                  },
                  { id: 'communities', label: `Communities (${resolved.communities.length})` },
                  { id: 'activity', label: `Activity (${resolved.activities.length})` },
                ] as const
              ).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  role="tab"
                  aria-selected={tab === item.id}
                  onClick={() => setTab(item.id)}
                  className={cn(
                    'min-h-[38px] px-3.5 py-1.5 rounded-[var(--riven-radius-sm)] text-xs font-medium whitespace-nowrap transition-colors cursor-pointer shrink-0',
                    tab === item.id
                      ? 'bg-[var(--riven-bg-surface)] text-[var(--riven-text-primary)] shadow-[var(--riven-shadow-sm)]'
                      : 'text-[var(--riven-text-muted)] hover:text-[var(--riven-text-primary)]'
                  )}
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>

          {tab === 'overview' && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
              {/* Main Column */}
              <div className="lg:col-span-8 flex flex-col gap-6">
                {/* About */}
                <Surface className="flex flex-col gap-3">
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="text-base font-semibold text-[var(--riven-text-primary)]">
                      About
                    </h2>
                    {resolved.isOwnProfile && (
                      <span className="text-xs text-[var(--riven-text-muted)]">
                        Bio: {getVisibilityLabel(resolved.bioVisibility)}
                      </span>
                    )}
                  </div>

                  {!resolved.canViewBio ? (
                    <p className="text-xs text-[var(--riven-text-muted)]">
                      Bio is hidden according to this member&apos;s privacy settings.
                    </p>
                  ) : resolved.bio ? (
                    <p className="text-sm text-[var(--riven-text-secondary)] leading-relaxed whitespace-pre-line">
                      {resolved.bio}
                    </p>
                  ) : (
                    <p className="text-xs text-[var(--riven-text-muted)]">
                      {resolved.isOwnProfile
                        ? 'Add a short bio so others know what you are building or exploring.'
                        : 'No bio added yet.'}
                    </p>
                  )}
                </Surface>

                {/* Interests */}
                <Surface className="flex flex-col gap-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Sparkles className="size-4 text-[var(--riven-accent)]" aria-hidden="true" />
                      <h2 className="text-base font-semibold text-[var(--riven-text-primary)]">
                        Interests
                      </h2>
                    </div>
                    {!resolved.isOwnProfile && resolved.sharedInterests.length > 0 && (
                      <span className="text-xs font-medium text-[var(--riven-accent)] tabular-nums">
                        {resolved.sharedInterests.length} shared with you
                      </span>
                    )}
                  </div>

                  {!resolved.canViewInterests ? (
                    <p className="text-xs text-[var(--riven-text-muted)]">
                      Interests are hidden according to this member&apos;s privacy settings.
                    </p>
                  ) : resolved.interests.length === 0 ? (
                    <p className="text-xs text-[var(--riven-text-muted)]">
                      {resolved.isOwnProfile
                        ? 'Select topics in Edit profile to connect with people who share your focus.'
                        : 'No topics listed.'}
                    </p>
                  ) : (
                    <ul className="divide-y divide-[var(--riven-border)]">
                      {resolved.interests.map((item) => {
                        const isShared = !resolved.isOwnProfile && sharedInterestIdSet.has(item.interestId);
                        return (
                          <li
                            key={item.interestId}
                            className="py-2.5 flex items-center justify-between gap-3 text-sm"
                          >
                            <span className="text-[var(--riven-text-primary)] font-medium">
                              {item.label}
                            </span>
                            {isShared && (
                              <span className="text-xs font-medium text-[var(--riven-accent)] shrink-0">
                                Shared interest
                              </span>
                            )}
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </Surface>

                {/* Featured Public Communities */}
                <Surface className="flex flex-col gap-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Users className="size-4 text-[var(--riven-accent)]" aria-hidden="true" />
                      <h2 className="text-base font-semibold text-[var(--riven-text-primary)]">
                        Public communities
                      </h2>
                    </div>
                    {resolved.canViewCommunities && resolved.communities.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setTab('communities')}
                        className="text-xs font-medium text-[var(--riven-accent)] hover:underline cursor-pointer"
                      >
                        View all ({resolved.communities.length})
                      </button>
                    )}
                  </div>

                  {!resolved.canViewCommunities ? (
                    <p className="text-xs text-[var(--riven-text-muted)]">
                      Community memberships are hidden according to privacy settings.
                    </p>
                  ) : resolved.communities.length === 0 ? (
                    <p className="text-xs text-[var(--riven-text-muted)]">
                      {resolved.isOwnProfile
                        ? 'Join public communities in Discover or select which ones to feature in Edit profile.'
                        : 'No public communities displayed.'}
                    </p>
                  ) : (
                    <ul className="divide-y divide-[var(--riven-border)]">
                      {resolved.communities.slice(0, 4).map((comm) => {
                        const isShared = resolved.sharedCommunityIds.includes(comm.id);
                        return (
                          <li key={comm.id} className="py-3 flex items-start justify-between gap-3">
                            <div className="min-w-0">
                              <p className="text-sm font-semibold text-[var(--riven-text-primary)] truncate">
                                {comm.name}
                              </p>
                              <p className="text-xs text-[var(--riven-text-muted)] mt-0.5">
                                {comm.category} · {comm.memberCount} members
                                {isShared ? ' · You both belong here' : ''}
                              </p>
                            </div>
                            <Link
                              to="/discover"
                              className="text-xs font-medium text-[var(--riven-accent)] hover:underline shrink-0"
                            >
                              Open Discover
                            </Link>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </Surface>
              </div>

              {/* Right Details & Privacy Summary Rail */}
              <Surface className="lg:col-span-4 flex flex-col gap-4">
                <div className="flex items-center gap-2">
                  <Shield className="size-4 text-[var(--riven-accent)]" aria-hidden="true" />
                  <h2 className="text-sm font-semibold text-[var(--riven-text-primary)]">
                    Identity &amp; access
                  </h2>
                </div>

                <dl className="divide-y divide-[var(--riven-border)] text-xs">
                  <div className="py-2.5 flex items-center justify-between gap-2">
                    <dt className="text-[var(--riven-text-muted)]">Permanent ID</dt>
                    <dd className="font-mono font-semibold text-[var(--riven-text-primary)] tabular-nums">
                      {resolved.publicId}
                    </dd>
                  </div>
                  <div className="py-2.5 flex items-center justify-between gap-2">
                    <dt className="text-[var(--riven-text-muted)]">Profile visibility</dt>
                    <dd className="font-medium text-[var(--riven-text-primary)]">
                      {getVisibilityLabel(resolved.profileVisibility)}
                    </dd>
                  </div>
                  <div className="py-2.5 flex items-center justify-between gap-2">
                    <dt className="text-[var(--riven-text-muted)]">Messaging</dt>
                    <dd className="font-medium text-[var(--riven-text-primary)]">
                      {resolved.messagePermission === 'nobody'
                        ? 'Disabled'
                        : resolved.firstMessageMode === 'direct'
                          ? 'Main Inbox'
                          : 'Message Requests'}
                    </dd>
                  </div>
                  <div className="py-2.5 flex items-center justify-between gap-2">
                    <dt className="text-[var(--riven-text-muted)]">Calling</dt>
                    <dd className="font-medium text-[var(--riven-text-primary)]">
                      {resolved.callPermission === 'nobody'
                        ? 'Disabled'
                        : resolved.callPermission === 'conversations'
                          ? 'Existing chats'
                          : 'Everyone'}
                    </dd>
                  </div>
                  {resolved.isOwnProfile && resolved.previousUsernames.length > 0 && (
                    <div className="py-2.5 flex flex-col gap-1">
                      <dt className="text-[var(--riven-text-muted)]">Previous handles</dt>
                      <dd className="font-mono text-[var(--riven-text-secondary)] break-words">
                        {resolved.previousUsernames.map((u) => `@${u}`).join(' · ')}
                      </dd>
                    </div>
                  )}
                </dl>

                {resolved.isOwnProfile ? (
                  <div className="flex flex-col gap-2 pt-1">
                    <Button
                      type="button"
                      variant="secondary"
                      size="md"
                      onClick={() => setEditOpen(true)}
                    >
                      Edit profile &amp; privacy
                    </Button>
                    <Link to="/you" className="w-full">
                      <Button type="button" variant="ghost" size="sm" className="w-full">
                        Open full account settings
                      </Button>
                    </Link>
                  </div>
                ) : (
                  <p className="text-[11px] text-[var(--riven-text-muted)] leading-relaxed">
                    Profile sections shown above strictly respect @{resolved.username}&apos;s privacy
                    settings and never include private chats or AI memory records.
                  </p>
                )}
              </Surface>
            </div>
          )}

          {tab === 'moments' && (
            <div className="flex flex-col gap-4">
              {resolved.isOwnProfile && (
                <div className="flex items-center justify-between gap-3">
                  <p className="text-xs text-[var(--riven-text-muted)]">
                    Active 24-hour updates and pinned Highlights kept past expiration.
                  </p>
                  <Button
                    type="button"
                    variant="primary"
                    size="sm"
                    leftIcon={<Plus className="size-3.5" />}
                    onClick={() => setMomentComposerOpen(true)}
                  >
                    New Moment
                  </Button>
                </div>
              )}

              {highlights.length > 0 && (
                <Surface className="flex flex-col gap-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-xs font-semibold uppercase tracking-wide text-[var(--riven-text-muted)] inline-flex items-center gap-1.5">
                      <Pin className="size-3.5 text-[var(--riven-accent)]" />
                      Pinned Highlights
                    </h3>
                    <span className="text-[11px] text-[var(--riven-text-muted)]">
                      Saved past 24h
                    </span>
                  </div>
                  <div className="flex items-start gap-3 overflow-x-auto pb-1">
                    {highlights.map((hl) => {
                      const theme = getMomentTextTheme(hl.textTheme);
                      return (
                        <button
                          key={hl.id}
                          type="button"
                          onClick={() => setActiveHighlight(hl)}
                          className="group flex flex-col items-center gap-1.5 w-[72px] shrink-0 text-center cursor-pointer focus-visible:outline-none"
                        >
                          <div className="size-16 rounded-full p-[2.5px] bg-[var(--riven-accent)] group-hover:scale-105 transition-transform">
                            <div className="size-full rounded-full overflow-hidden border-2 border-[var(--riven-bg-surface)] flex items-center justify-center bg-[var(--riven-bg-subtle)]">
                              {hl.contentType === 'text' ? (
                                <div className={cn('size-full flex items-center justify-center p-1.5 text-[9px] font-semibold leading-tight', theme.backgroundClass, theme.textClass)}>
                                  <span className="line-clamp-2">{hl.textContent}</span>
                                </div>
                              ) : hl.thumbnailDataUrl || hl.mediaDataUrl ? (
                                <img
                                  src={hl.thumbnailDataUrl || hl.mediaDataUrl}
                                  alt={hl.title}
                                  className="size-full object-cover"
                                />
                              ) : (
                                <Film className="size-5 text-[var(--riven-text-muted)]" />
                              )}
                            </div>
                          </div>
                          <span className="text-[11px] font-medium text-[var(--riven-text-primary)] line-clamp-1 w-full">
                            {hl.title}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </Surface>
              )}

              {momentsError && (
                <ErrorState
                  title="Could not load Moments"
                  message={momentsError}
                  onRetry={() => void refreshMoments()}
                />
              )}

              {momentsLoading && !profileMomentStack ? (
                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3.5">
                  {[0, 1, 2].map((i) => (
                    <div
                      key={i}
                      className="aspect-[4/5] rounded-[var(--riven-radius-lg)] riven-skeleton"
                    />
                  ))}
                </div>
              ) : !profileMomentStack || profileMomentStack.moments.length === 0 ? (
                <EmptyState
                  icon={<Clock className="size-5" />}
                  title="No active Moments"
                  description={
                    resolved.isOwnProfile
                      ? 'Share a 24-hour photo, video, or text update to appear on your profile.'
                      : `@${resolved.username} has no active Moments visible to you right now.`
                  }
                  action={
                    resolved.isOwnProfile ? (
                      <Button
                        type="button"
                        variant="primary"
                        size="md"
                        leftIcon={<Plus className="size-4" />}
                        onClick={() => setMomentComposerOpen(true)}
                      >
                        Share a Moment
                      </Button>
                    ) : (
                      <Link to="/moments">
                        <Button type="button" variant="secondary" size="md">
                          Browse all Moments
                        </Button>
                      </Link>
                    )
                  }
                />
              ) : (
                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3.5">
                  {profileMomentStack.moments.map((moment) => {
                    const theme = getMomentTextTheme(moment.textTheme);
                    const isUnseen = !moment.isOwner && !moment.viewedByCaller;
                    return (
                      <button
                        key={moment.id}
                        type="button"
                        onClick={() => setMomentViewerOwnerUid(resolved.uid)}
                        className={cn(
                          'group relative aspect-[4/5] w-full rounded-[var(--riven-radius-lg)] overflow-hidden text-left border transition-all hover:-translate-y-0.5 hover:shadow-[var(--riven-shadow-md)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--riven-accent)] cursor-pointer',
                          isUnseen
                            ? 'border-[var(--riven-accent)] ring-1 ring-[var(--riven-accent)]/40'
                            : 'border-[var(--riven-border)]'
                        )}
                      >
                        {moment.contentType === 'text' ? (
                          <div
                            className={cn(
                              'size-full p-4 flex items-center justify-center text-center',
                              theme.backgroundClass,
                              theme.textClass
                            )}
                          >
                            <p className="text-sm font-medium leading-snug line-clamp-6">
                              {moment.textContent}
                            </p>
                          </div>
                        ) : moment.thumbnailDataUrl ? (
                          <img
                            src={moment.thumbnailDataUrl}
                            alt={moment.caption || `Moment by ${resolved.displayName}`}
                            className="size-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                          />
                        ) : (
                          <div className="size-full bg-[#111615] text-white/80 flex items-center justify-center">
                            <Film className="size-7" aria-hidden="true" />
                          </div>
                        )}

                        <div
                          aria-hidden="true"
                          className="absolute inset-x-0 bottom-0 h-24 bg-gradient-to-t from-black/75 via-black/30 to-transparent"
                        />

                        {moment.contentType === 'video' && (
                          <span className="absolute top-2.5 right-2.5 px-2 py-0.5 rounded-full bg-black/55 backdrop-blur-md text-[10px] font-medium text-white inline-flex items-center gap-1">
                            <Film className="size-3" aria-hidden="true" />
                            Video
                          </span>
                        )}

                        {moment.hasAudio && (
                          <span className="absolute top-2.5 right-2.5 px-2 py-0.5 rounded-full bg-black/55 backdrop-blur-md text-[10px] font-medium text-emerald-200 inline-flex items-center gap-1">
                            <Music2 className="size-3" aria-hidden="true" />
                            Audio
                          </span>
                        )}

                        {isUnseen && (
                          <span className="absolute top-2.5 left-2.5 px-2 py-0.5 rounded-full bg-[var(--riven-accent)] text-[10px] font-semibold text-white">
                            New
                          </span>
                        )}

                        <div className="absolute inset-x-0 bottom-0 p-3 flex flex-col gap-0.5 text-white">
                          {moment.caption && moment.contentType !== 'text' && (
                            <p className="text-xs font-medium line-clamp-2 leading-snug">
                              {moment.caption}
                            </p>
                          )}
                          <p className="text-[11px] text-white/80 truncate">
                            {formatMomentRelativeTime(moment.publishedAtMs)} ·{' '}
                            {formatMomentTimeRemaining(moment.expiresAtMs)}
                          </p>
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {tab === 'communities' && (
            <div className="flex flex-col gap-4">
              {!resolved.canViewCommunities ? (
                <EmptyState
                  icon={<Lock className="size-5" />}
                  title="Communities are private"
                  description={`@${resolved.username} restricts who can view their community memberships.`}
                />
              ) : resolved.communities.length === 0 ? (
                <EmptyState
                  icon={<Compass className="size-5" />}
                  title="No public communities displayed"
                  description={
                    resolved.isOwnProfile
                      ? 'Join public communities in Discover or choose which ones to showcase in Edit profile.'
                      : `@${resolved.username} has no public communities displayed on their profile.`
                  }
                  action={
                    <Link to="/discover">
                      <Button variant="primary" size="md">
                        Browse Communities
                      </Button>
                    </Link>
                  }
                />
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {resolved.communities.map((comm) => (
                    <Surface key={comm.id} className="flex flex-col justify-between gap-3">
                      <div>
                        <h3 className="text-sm font-semibold text-[var(--riven-text-primary)]">
                          {comm.name}
                        </h3>
                        <p className="text-xs text-[var(--riven-text-muted)] mt-0.5">
                          /{comm.slug} · {comm.category} · {comm.memberCount} members
                        </p>
                        {comm.description && (
                          <p className="mt-2 text-xs text-[var(--riven-text-secondary)] leading-relaxed line-clamp-2">
                            {comm.description}
                          </p>
                        )}
                      </div>
                      <div className="flex items-center justify-between pt-2 border-t border-[var(--riven-border)]">
                        <span className="text-[11px] text-[var(--riven-text-muted)]">
                          {resolved.sharedCommunityIds.includes(comm.id)
                            ? 'Shared community'
                            : 'Public space'}
                        </span>
                        <Link
                          to="/discover"
                          className="text-xs font-medium text-[var(--riven-accent)] hover:underline"
                        >
                          Open in Discover
                        </Link>
                      </div>
                    </Surface>
                  ))}
                </div>
              )}
            </div>
          )}

          {tab === 'activity' && (
            <div className="flex flex-col gap-4">
              {resolved.isOwnProfile && (
                <Surface className="flex flex-col gap-3">
                  <div className="flex items-center justify-between gap-3">
                    <div>
                      <h2 className="text-sm font-semibold text-[var(--riven-text-primary)]">
                        Public profile activity
                      </h2>
                      <p className="text-xs text-[var(--riven-text-muted)]">
                        Only explicit milestones and public community joins appear here. Private
                        messages and AI memory are never shown.
                      </p>
                    </div>
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      leftIcon={<Plus className="size-3.5" />}
                      onClick={() => setActivityComposerOpen((prev) => !prev)}
                    >
                      {activityComposerOpen ? 'Close' : 'Share update'}
                    </Button>
                  </div>

                  {activityComposerOpen && (
                    <form
                      onSubmit={handlePublishActivity}
                      className="pt-3 border-t border-[var(--riven-border)] flex flex-col gap-3"
                    >
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                        <div className="flex flex-col gap-1.5">
                          <label className="text-xs font-medium text-[var(--riven-text-primary)]">
                            Entry type
                          </label>
                          <select
                            value={activityKind}
                            onChange={(e) =>
                              setActivityKind(e.target.value as 'milestone' | 'profile_update')
                            }
                            className="min-h-[42px] px-3 rounded-[var(--riven-radius-md)] border border-[var(--riven-border)] bg-[var(--riven-bg-surface)] text-sm text-[var(--riven-text-primary)]"
                          >
                            <option value="milestone">Milestone</option>
                            <option value="profile_update">Status update</option>
                          </select>
                        </div>
                        <div className="sm:col-span-2">
                          <Input
                            label="Headline"
                            maxLength={120}
                            placeholder="e.g. Shipped open-source TypeScript toolkit"
                            value={activityTitle}
                            onChange={(e) => setActivityTitle(e.target.value)}
                          />
                        </div>
                      </div>
                      <textarea
                        rows={2}
                        maxLength={280}
                        placeholder="Optional context..."
                        value={activityDetail}
                        onChange={(e) => setActivityDetail(e.target.value)}
                        className="w-full px-3 py-2 rounded-[var(--riven-radius-md)] border border-[var(--riven-border)] bg-[var(--riven-bg-surface)] text-sm text-[var(--riven-text-primary)]"
                      />
                      <div className="flex justify-end">
                        <Button type="submit" size="sm" loading={activityBusy}>
                          Publish to profile
                        </Button>
                      </div>
                    </form>
                  )}
                </Surface>
              )}

              {!resolved.canViewActivity ? (
                <EmptyState
                  icon={<Lock className="size-5" />}
                  title="Activity is hidden"
                  description={`@${resolved.username} has disabled public profile activity visibility.`}
                />
              ) : resolved.activities.length === 0 ? (
                <EmptyState
                  icon={<ActivityIcon className="size-5" />}
                  title="No public activity yet"
                  description={
                    resolved.isOwnProfile
                      ? 'Share a milestone above or join a public community to populate your activity log.'
                      : 'No recent public milestones or community updates.'
                  }
                />
              ) : (
                <Surface padding="none" className="overflow-hidden">
                  <ul className="divide-y divide-[var(--riven-border)]">
                    {resolved.activities.map((entry) => (
                      <li
                        key={entry.id}
                        className="px-5 py-4 flex items-start justify-between gap-4"
                      >
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-[var(--riven-text-primary)]">
                            {entry.title}
                          </p>
                          <p className="text-xs text-[var(--riven-text-muted)] mt-0.5">
                            {entry.communityName ? `${entry.communityName} · ` : ''}
                            {formatDateTime(entry.createdAt) || 'Recent'}
                          </p>
                          {entry.detail && (
                            <p className="mt-1.5 text-xs text-[var(--riven-text-secondary)] leading-relaxed">
                              {entry.detail}
                            </p>
                          )}
                        </div>
                        {resolved.isOwnProfile && (
                          <button
                            type="button"
                            onClick={() => void handleDeleteActivity(entry.id)}
                            aria-label="Remove activity entry"
                            className="p-2 rounded-[var(--riven-radius-sm)] text-[var(--riven-text-muted)] hover:bg-[var(--riven-danger-soft)] hover:text-[var(--riven-danger)] cursor-pointer shrink-0"
                          >
                            <Trash2 className="size-4" />
                          </button>
                        )}
                      </li>
                    ))}
                  </ul>
                </Surface>
              )}
            </div>
          )}
        </>
      )}

      {/* Owner Full Edit Modal */}
      {resolved.isOwnProfile && user && ownAuthProfile && (
        <ProfileEditModal
          open={editOpen}
          onClose={() => setEditOpen(false)}
          uid={user.uid}
          profile={ownAuthProfile}
          settings={settings}
          interests={interests}
          resolvedProfile={resolved}
          onSaved={handleSavedProfile}
        />
      )}

      {/* Visitor Direct Message / Request Dialog */}
      <Dialog
        open={messageOpen}
        onClose={() => setMessageOpen(false)}
        title={
          resolved.messageRoute === 'direct'
            ? `Message ${resolved.displayName}`
            : `Send message request to ${resolved.displayName}`
        }
        description={`@${resolved.username} · ${
          resolved.messageRoute === 'direct'
            ? 'Delivers directly to their Main Inbox'
            : 'Delivered to their Message Requests'
        }`}
      >
        <form onSubmit={handleSendInitialMessage} className="flex flex-col gap-4">
          {messageError && (
            <div
              role="alert"
              className="p-3 rounded-[var(--riven-radius-md)] border border-[var(--riven-danger)]/40 bg-[var(--riven-danger-soft)] text-xs text-[var(--riven-danger)]"
            >
              {messageError}
            </div>
          )}
          <textarea
            rows={4}
            maxLength={500}
            placeholder={`Write your message to ${resolved.displayName}...`}
            value={messageDraft}
            onChange={(e) => setMessageDraft(e.target.value)}
            className="w-full px-3 py-2 rounded-[var(--riven-radius-md)] border border-[var(--riven-border)] bg-[var(--riven-bg-surface)] text-sm text-[var(--riven-text-primary)] focus:outline-none focus:border-[var(--riven-accent)]"
          />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setMessageOpen(false)}>
              Cancel
            </Button>
            <Button
              type="submit"
              loading={messageBusy}
              leftIcon={<MessageSquarePlus className="size-4" />}
            >
              {resolved.messageRoute === 'direct' ? 'Send & open chat' : 'Send request'}
            </Button>
          </div>
        </form>
      </Dialog>

      {/* Visitor Report Dialog */}
      <Dialog
        open={reportOpen}
        onClose={() => setReportOpen(false)}
        title={`Report @${resolved.username}`}
        description="Moderation reports are confidential and visible only to you and RIVEN safety reviewers."
      >
        <form onSubmit={handleReportSubmit} className="flex flex-col gap-4">
          <div className="flex flex-col gap-1.5">
            <label className="text-xs font-medium text-[var(--riven-text-primary)]">Reason</label>
            <select
              value={reportReason}
              onChange={(e) => setReportReason(e.target.value)}
              className="min-h-[42px] px-3 rounded-[var(--riven-radius-md)] border border-[var(--riven-border)] bg-[var(--riven-bg-surface)] text-sm text-[var(--riven-text-primary)]"
            >
              <option value="Harassment or unwanted contact">Harassment or unwanted contact</option>
              <option value="Impersonation">Impersonation</option>
              <option value="Spam or automated abuse">Spam or automated abuse</option>
              <option value="Other policy violation">Other policy violation</option>
            </select>
          </div>
          <textarea
            rows={3}
            maxLength={600}
            placeholder="Optional details for moderation review..."
            value={reportExplanation}
            onChange={(e) => setReportExplanation(e.target.value)}
            className="w-full px-3 py-2 rounded-[var(--riven-radius-md)] border border-[var(--riven-border)] bg-[var(--riven-bg-surface)] text-sm text-[var(--riven-text-primary)]"
          />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setReportOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="danger" loading={reportBusy}>
              Submit report
            </Button>
          </div>
        </form>
      </Dialog>

      {/* Visitor Block Confirmation Dialog */}
      <Dialog
        open={blockOpen}
        onClose={() => setBlockOpen(false)}
        title={`Block @${resolved.username}?`}
        description="Blocking hides their profile from you, prevents them from viewing yours, and stops new direct messages."
        footer={
          <div className="flex items-center gap-2">
            <Button type="button" variant="secondary" size="sm" onClick={() => setBlockOpen(false)}>
              Cancel
            </Button>
            <Button
              type="button"
              variant="danger"
              size="sm"
              loading={blockBusy}
              onClick={() => void handleBlockConfirm()}
            >
              Confirm block
            </Button>
          </div>
        }
      >
        <p className="text-sm text-[var(--riven-text-secondary)]">
          You can unblock accounts at any time from the Safety tab in You.
        </p>
      </Dialog>

      <MomentComposerModal
        open={momentComposerOpen}
        callerProfile={ownAuthProfile}
        onClose={() => setMomentComposerOpen(false)}
        onPublished={() => void refreshMoments()}
      />

      <MomentViewerModal
        open={momentViewerOwnerUid !== null}
        stacks={profileMomentStack ? [profileMomentStack] : []}
        initialOwnerUid={momentViewerOwnerUid}
        callerProfile={ownAuthProfile}
        readReceiptsEnabled={settings?.read_receipts_enabled !== false}
        onClose={() => {
          setMomentViewerOwnerUid(null);
          void refreshHighlights(resolved.uid);
        }}
        onMomentViewed={handleMomentViewed}
        onReactionUpdated={handleReactionUpdated}
        onMomentRemoved={handleMomentRemoved}
        onBlockedOwner={(blockedUid) => {
          handleBlockedOwner(blockedUid);
          setMomentViewerOwnerUid(null);
          if (resolved && blockedUid === resolved.uid) {
            setResolved(null);
            setError('You blocked this account. Their profile and direct messages are now hidden.');
          }
        }}
      />

      <MomentHighlightViewerModal
        highlight={activeHighlight}
        ownerDisplayName={resolved.displayName}
        ownerUsername={resolved.username}
        ownerAvatarUrl={resolved.avatarUrl}
        isOwner={resolved.isOwnProfile}
        onClose={() => setActiveHighlight(null)}
        onRenamed={(id, nextTitle) => {
          setHighlights((prev) =>
            prev.map((h) => (h.id === id ? { ...h, title: nextTitle } : h))
          );
          setActiveHighlight((prev) => (prev && prev.id === id ? { ...prev, title: nextTitle } : prev));
        }}
        onDeleted={(id) => {
          setHighlights((prev) => prev.filter((h) => h.id !== id));
          setActiveHighlight(null);
        }}
      />
    </div>
  );
}
