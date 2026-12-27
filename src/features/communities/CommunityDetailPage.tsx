import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  BookmarkPlus,
  Calendar,
  Flag,
  Hash,
  Lock,
  Megaphone,
  MessageSquare,
  Pin,
  Plus,
  QrCode,
  Radio,
  ShieldAlert,
  Trash2,
  Unlock,
  Users,
} from 'lucide-react';
import { useFirebase } from '../../app/providers/FirebaseProvider';
import { EmptyState } from '../../components/feedback/EmptyState';
import { ErrorState } from '../../components/feedback/ErrorState';
import { LoadingState } from '../../components/feedback/LoadingState';
import { QrCodeModal } from '../../components/shared/QrCodeModal';
import { Avatar } from '../../components/ui/Avatar';
import { Button } from '../../components/ui/Button';
import { Dialog } from '../../components/ui/Dialog';
import { Input } from '../../components/ui/Input';
import { Surface } from '../../components/ui/Surface';
import { useDocumentTitle } from '../../hooks/useDocumentTitle';
import { cn } from '../../lib/utilities/cn';
import {
  acknowledgeCommunityRules,
  banCommunityMember,
  cancelCommunityJoinRequest,
  createCommunityAnnouncement,
  createCommunityEvent,
  createCommunityPost,
  createCommunityRoomViaApi,
  deleteCommunityAnnouncement,
  deleteCommunityEvent,
  fetchCommunityBans,
  fetchCommunityDetail,
  fetchCommunityMembers,
  fetchCommunityPosts,
  joinCommunityViaApi,
  leaveCommunityViaApi,
  moderateCommunityPost,
  removeCommunityMember,
  restoreCommunityBan,
  saveCommunityMemory,
  submitCommunityJoinRequest,
  toggleCommunityEventRsvp,
  updateCommunityMemberRole,
} from '../../services/communityService';
import { submitAbuseReport } from '../../services/discoveryService';
import { realtimeManager, type PeerPresenceInfo } from '../../services/realtimeService';
import { PresenceDot } from '../messaging/PresenceBadge';
import type {
  CommunityBanRecord,
  CommunityDetailResponse,
  CommunityMemberProfile,
  CommunityPost,
} from '../../types/domain';
import { CommunityManageTab } from './CommunityManageTab';
import { CommunityMemoryTab } from './CommunityMemoryTab';

type DetailTab =
  | 'overview'
  | 'discussions'
  | 'announcements'
  | 'events'
  | 'members'
  | 'memory'
  | 'manage';

function formatShortDate(value: unknown): string {
  if (!value) return '';
  if (typeof value === 'string') {
    const t = Date.parse(value);
    return Number.isNaN(t) ? value : new Date(t).toLocaleDateString();
  }
  if (typeof value === 'object' && 'toMillis' in value && typeof (value as { toMillis: () => number }).toMillis === 'function') {
    return new Date((value as { toMillis: () => number }).toMillis()).toLocaleDateString();
  }
  return '';
}

export function CommunityDetailPage() {
  const { communityId = '' } = useParams();
  const navigate = useNavigate();
  const { user } = useFirebase();
  const uid = user?.uid ?? '';

  const [detail, setDetail] = useState<CommunityDetailResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<DetailTab>('overview');
  const [busy, setBusy] = useState(false);

  const [bannerBroken, setBannerBroken] = useState(false);
  const [iconBroken, setIconBroken] = useState(false);
  const [qrOpen, setQrOpen] = useState(false);

  // Join request state (for private restricted view)
  const [reqMessage, setReqMessage] = useState('');

  // Discussions state
  const [activeRoomId, setActiveRoomId] = useState<string>('');
  const [posts, setPosts] = useState<CommunityPost[]>([]);
  const [postsLoading, setPostsLoading] = useState(false);
  const [highlightedPostId, setHighlightedPostId] = useState<string | null>(null);
  const [newPostTitle, setNewPostTitle] = useState('');
  const [newPostBody, setNewPostBody] = useState('');
  const [newPostTags, setNewPostTags] = useState('');
  const [posting, setPosting] = useState(false);
  const [replyParentId, setReplyParentId] = useState<string | null>(null);
  const [replyBody, setReplyBody] = useState('');

  // Room creation dialog
  const [roomDialogOpen, setRoomDialogOpen] = useState(false);
  const [roomName, setRoomName] = useState('');
  const [roomTopic, setRoomTopic] = useState('');
  const [roomType, setRoomType] = useState<'discussion' | 'announcement'>('discussion');

  // Announcements creation
  const [annTitle, setAnnTitle] = useState('');
  const [annBody, setAnnBody] = useState('');
  const [annPinned, setAnnPinned] = useState(false);

  // Event creation
  const [evtTitle, setEvtTitle] = useState('');
  const [evtDesc, setEvtDesc] = useState('');
  const [evtLocation, setEvtLocation] = useState('');
  const [evtStart, setEvtStart] = useState('');
  const [evtEnd, setEvtEnd] = useState('');

  // Members & Bans
  const [members, setMembers] = useState<CommunityMemberProfile[]>([]);
  const [bans, setBans] = useState<CommunityBanRecord[]>([]);
  const [membersLoading, setMembersLoading] = useState(false);
  const [presenceMap, setPresenceMap] = useState<Record<string, PeerPresenceInfo>>({});

  // Save to Memory modal
  const [memoryPost, setMemoryPost] = useState<CommunityPost | null>(null);
  const [memoryTitle, setMemoryTitle] = useState('');
  const [memoryCategory, setMemoryCategory] = useState<'fact' | 'decision' | 'summary' | 'faq' | 'reference'>('decision');

  // Report modal
  const [reportTarget, setReportTarget] = useState<{ reportedUid: string; referenceId: string; label: string } | null>(null);
  const [reportReason, setReportReason] = useState('Community rule violation');
  const [reportExplanation, setReportExplanation] = useState('');

  useDocumentTitle(detail?.community.name ?? 'Community');

  useEffect(() => {
    setActiveTab('overview');
    setActiveRoomId('');
    setPosts([]);
    setMembers([]);
    setBans([]);
    setNotice(null);
    setError(null);
  }, [communityId]);

  const loadDetail = useCallback(async () => {
    if (!communityId) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetchCommunityDetail(communityId);
      setDetail(res);
      setBannerBroken(false);
      setIconBroken(false);
      if (res.rooms.length > 0) {
        setActiveRoomId((prev) =>
          res.rooms.some((r) => r.id === prev) ? prev : res.rooms[0].id
        );
      } else {
        setActiveRoomId('');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load community.');
    } finally {
      setLoading(false);
    }
  }, [communityId]);

  useEffect(() => {
    void loadDetail();
  }, [loadDetail]);

  const loadPosts = useCallback(
    async (roomId?: string) => {
      if (!detail || (!detail.isMember && detail.community.visibility === 'private')) return;
      setPostsLoading(true);
      try {
        const res = await fetchCommunityPosts(detail.community.id, roomId || undefined);
        setPosts(res.posts);
      } catch (err) {
        setPosts([]);
        setError(err instanceof Error ? err.message : 'Unable to load discussion posts.');
      } finally {
        setPostsLoading(false);
      }
    },
    [detail]
  );

  const loadMembersAndBans = useCallback(async () => {
    if (!detail || !detail.isMember) return;
    setMembersLoading(true);
    try {
      const [memRes, banRes] = await Promise.allSettled([
        fetchCommunityMembers(detail.community.id),
        detail.canManage ? fetchCommunityBans(detail.community.id) : Promise.resolve({ bans: [] }),
      ]);
      if (memRes.status === 'fulfilled') setMembers(memRes.value.members);
      if (banRes.status === 'fulfilled') setBans(banRes.value.bans);
    } finally {
      setMembersLoading(false);
    }
  }, [detail]);

  useEffect(() => {
    if (activeTab === 'discussions') {
      void loadPosts(activeRoomId);
    } else if (activeTab === 'members') {
      void loadMembersAndBans();
    }
  }, [activeTab, activeRoomId, loadPosts, loadMembersAndBans]);

  useEffect(() => {
    if (activeTab !== 'members' || members.length === 0) return;
    realtimeManager.watchPeers(members.map((m) => m.uid).slice(0, 50));
    return realtimeManager.subscribePresence((map) => setPresenceMap(map));
  }, [activeTab, members]);

  const { topPosts, repliesByParent } = useMemo(() => {
    const tops: CommunityPost[] = [];
    const map = new Map<string, CommunityPost[]>();
    for (const p of posts) {
      if (!p.parentPostId) {
        tops.push(p);
      } else {
        const list = map.get(p.parentPostId) ?? [];
        list.push(p);
        map.set(p.parentPostId, list);
      }
    }
    tops.sort((a, b) => Number(b.pinned) - Number(a.pinned));
    return { topPosts: tops, repliesByParent: map };
  }, [posts]);

  const handleJoin = async () => {
    if (!detail) return;
    setBusy(true);
    setError(null);
    try {
      await joinCommunityViaApi(detail.community.id);
      setNotice(`Welcome to ${detail.community.name}.`);
      await loadDetail();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to join community.');
    } finally {
      setBusy(false);
    }
  };

  const handleLeave = async () => {
    if (!detail) return;
    setBusy(true);
    setError(null);
    try {
      await leaveCommunityViaApi(detail.community.id);
      setNotice(`You left ${detail.community.name}.`);
      await loadDetail();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to leave community.');
    } finally {
      setBusy(false);
    }
  };

  const handleAckRules = async () => {
    if (!detail) return;
    setBusy(true);
    setError(null);
    try {
      await acknowledgeCommunityRules(detail.community.id);
      setNotice('Rules acknowledged. You can now post in discussions.');
      await loadDetail();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to acknowledge rules.');
    } finally {
      setBusy(false);
    }
  };

  const handleSubmitRequest = async (e: FormEvent) => {
    e.preventDefault();
    if (!detail) return;
    setBusy(true);
    setError(null);
    try {
      await submitCommunityJoinRequest(detail.community.id, reqMessage.trim());
      setReqMessage('');
      setNotice('Join request submitted.');
      await loadDetail();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to submit join request.');
    } finally {
      setBusy(false);
    }
  };

  const handleCancelRequest = async () => {
    if (!detail) return;
    setBusy(true);
    setError(null);
    try {
      await cancelCommunityJoinRequest(detail.community.id);
      setNotice('Join request cancelled.');
      await loadDetail();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to cancel request.');
    } finally {
      setBusy(false);
    }
  };

  const handleCreateRoom = async (e: FormEvent) => {
    e.preventDefault();
    if (!detail || !roomName.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const res = await createCommunityRoomViaApi(detail.community.id, {
        name: roomName.trim(),
        topic: roomTopic.trim(),
        roomType,
      });
      setRoomName('');
      setRoomTopic('');
      setRoomDialogOpen(false);
      await loadDetail();
      setActiveRoomId(res.room.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to create room.');
    } finally {
      setBusy(false);
    }
  };

  const handleCreatePost = async (e: FormEvent) => {
    e.preventDefault();
    if (!detail || !newPostBody.trim()) return;
    setPosting(true);
    setError(null);
    try {
      await createCommunityPost(detail.community.id, {
        roomId: activeRoomId || detail.rooms[0]?.id || 'general',
        parentPostId: '',
        title: newPostTitle.trim(),
        body: newPostBody.trim(),
        tags: newPostTags.split(',').map((t) => t.trim().toLowerCase()).filter(Boolean).slice(0, 6),
      });
      setNewPostTitle('');
      setNewPostBody('');
      setNewPostTags('');
      await loadPosts(activeRoomId);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to publish post.');
    } finally {
      setPosting(false);
    }
  };

  const handleCreateReply = async (parentPostId: string, roomId: string) => {
    if (!detail || !replyBody.trim()) return;
    setPosting(true);
    setError(null);
    try {
      await createCommunityPost(detail.community.id, {
        roomId,
        parentPostId,
        title: '',
        body: replyBody.trim(),
        tags: [],
      });
      setReplyParentId(null);
      setReplyBody('');
      await loadPosts(activeRoomId);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to post reply.');
    } finally {
      setPosting(false);
    }
  };

  const handleModeratePost = async (
    postId: string,
    action: 'pin' | 'unpin' | 'lock' | 'unlock' | 'remove'
  ) => {
    if (!detail) return;
    setError(null);
    try {
      await moderateCommunityPost(detail.community.id, postId, action);
      await loadPosts(activeRoomId);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to moderate post.');
    }
  };

  const handleSaveMemoryFromPost = async (e: FormEvent) => {
    e.preventDefault();
    if (!detail || !memoryPost || !memoryTitle.trim()) return;
    setBusy(true);
    setError(null);
    try {
      await saveCommunityMemory(detail.community.id, {
        title: memoryTitle.trim(),
        content: memoryPost.body.slice(0, 1200),
        category: memoryCategory,
        sourcePostId: memoryPost.id,
        tags: memoryPost.tags ?? [],
      });
      setMemoryPost(null);
      setMemoryTitle('');
      setNotice('Saved to community memory.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save to memory.');
    } finally {
      setBusy(false);
    }
  };

  const handleCreateAnnouncement = async (e: FormEvent) => {
    e.preventDefault();
    if (!detail || !annTitle.trim() || !annBody.trim()) return;
    setBusy(true);
    setError(null);
    try {
      await createCommunityAnnouncement(detail.community.id, {
        title: annTitle.trim(),
        body: annBody.trim(),
        pinned: annPinned,
      });
      setAnnTitle('');
      setAnnBody('');
      setAnnPinned(false);
      await loadDetail();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to post announcement.');
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteAnnouncement = async (annId: string) => {
    if (!detail) return;
    setError(null);
    try {
      await deleteCommunityAnnouncement(detail.community.id, annId);
      await loadDetail();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to delete announcement.');
    }
  };

  const handleCreateEvent = async (e: FormEvent) => {
    e.preventDefault();
    if (!detail || !evtTitle.trim() || !evtStart) return;
    setBusy(true);
    setError(null);
    try {
      await createCommunityEvent(detail.community.id, {
        title: evtTitle.trim(),
        description: evtDesc.trim(),
        locationOrLink: evtLocation.trim(),
        startsAt: evtStart,
        endsAt: evtEnd || evtStart,
      });
      setEvtTitle('');
      setEvtDesc('');
      setEvtLocation('');
      setEvtStart('');
      setEvtEnd('');
      await loadDetail();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to create event.');
    } finally {
      setBusy(false);
    }
  };

  const handleRsvp = async (eventId: string) => {
    if (!detail) return;
    setError(null);
    try {
      await toggleCommunityEventRsvp(detail.community.id, eventId);
      await loadDetail();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update RSVP.');
    }
  };

  const handleDeleteEvent = async (eventId: string) => {
    if (!detail) return;
    setError(null);
    try {
      await deleteCommunityEvent(detail.community.id, eventId);
      await loadDetail();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to delete event.');
    }
  };

  const handleRoleChange = async (targetUid: string, role: 'admin' | 'moderator' | 'member') => {
    if (!detail) return;
    setError(null);
    try {
      await updateCommunityMemberRole(detail.community.id, targetUid, role);
      setNotice('Member role updated.');
      await Promise.all([loadMembersAndBans(), loadDetail()]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update member role.');
    }
  };

  const handleRemoveMember = async (targetUid: string) => {
    if (!detail) return;
    setError(null);
    try {
      await removeCommunityMember(detail.community.id, targetUid);
      setNotice('Member removed.');
      await Promise.all([loadMembersAndBans(), loadDetail()]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to remove member.');
    }
  };

  const handleBanMember = async (targetUid: string) => {
    if (!detail) return;
    setError(null);
    try {
      await banCommunityMember(detail.community.id, targetUid, 'Removed by moderator');
      setNotice('Member banned from community.');
      await Promise.all([loadMembersAndBans(), loadDetail()]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to ban member.');
    }
  };

  const handleRestoreBan = async (targetUid: string) => {
    if (!detail) return;
    setError(null);
    try {
      await restoreCommunityBan(detail.community.id, targetUid);
      setNotice('Ban lifted.');
      await loadMembersAndBans();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to lift ban.');
    }
  };

  const handleSubmitReport = async (e: FormEvent) => {
    e.preventDefault();
    if (!detail || !reportTarget || !uid) return;
    setBusy(true);
    setError(null);
    try {
      await submitAbuseReport({
        reporterUid: uid,
        reportedUid: reportTarget.reportedUid,
        reason: reportReason,
        explanation: reportExplanation.trim(),
        referenceType: 'community',
        referenceId: detail.community.id,
      });
      setReportTarget(null);
      setReportExplanation('');
      setNotice('Report submitted to community moderators.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to submit report.');
    } finally {
      setBusy(false);
    }
  };

  if (loading) {
    return <LoadingState label="Loading community..." />;
  }

  if (error && !detail) {
    return (
      <div className="flex flex-col gap-4">
        <Link to="/communities" className="inline-flex items-center gap-1.5 text-xs text-[var(--riven-text-muted)] hover:text-[var(--riven-text-primary)] w-fit">
          <ArrowLeft className="size-3.5" /> Back to Communities
        </Link>
        <ErrorState title="Community unavailable" message={error} onRetry={loadDetail} />
      </div>
    );
  }

  if (!detail) return null;

  const { community, isMember, isBanned, membership, myJoinRequest, canManage, canAdmin, isOwner } = detail;
  const initials = community.name.split(/\s+/).slice(0, 2).map((p) => p[0]?.toUpperCase() ?? '').join('') || 'R';
  const rulesAckRequired =
    isMember && Boolean(community.requireRulesAck) && !membership?.rulesAcknowledgedAt;
  const isRestrictedPrivate = community.visibility === 'private' && !isMember;

  const tabs: Array<{ id: DetailTab; label: string }> = [
    { id: 'overview', label: 'Overview & Rules' },
    { id: 'discussions', label: 'Discussions' },
    { id: 'announcements', label: `Announcements (${detail.announcements.length})` },
    { id: 'events', label: `Events (${detail.events.length})` },
    { id: 'members', label: `Members (${community.memberCount})` },
    { id: 'memory', label: 'Memory' },
    ...(canManage ? [{ id: 'manage' as const, label: 'Manage' }] : []),
  ];

  return (
    <div className="flex flex-col gap-6">
      <Link
        to="/communities"
        className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--riven-text-muted)] hover:text-[var(--riven-text-primary)] w-fit"
      >
        <ArrowLeft className="size-3.5" /> Back to Communities
      </Link>

      {/* Banner & Identity Header */}
      <Surface padding="none" className="overflow-hidden">
        <div className="h-32 sm:h-44 w-full bg-[var(--riven-accent-soft)] relative overflow-hidden">
          {community.bannerUrl && !bannerBroken ? (
            <img
              src={community.bannerUrl}
              alt={`${community.name} banner`}
              referrerPolicy="no-referrer"
              onError={() => setBannerBroken(true)}
              className="size-full object-cover"
            />
          ) : (
            <div className="size-full bg-gradient-to-br from-[var(--riven-accent)]/20 via-[var(--riven-accent-soft)] to-[var(--riven-bg-subtle)]" />
          )}
        </div>

        <div className="p-5 sm:p-6 flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div className="flex items-start gap-4 min-w-0">
            <div className="-mt-12 sm:-mt-14 size-16 sm:size-20 rounded-[var(--riven-radius-lg)] overflow-hidden bg-[var(--riven-bg-surface)] border-2 border-[var(--riven-bg-surface)] shadow-[var(--riven-shadow-sm)] text-[var(--riven-accent)] flex items-center justify-center font-bold text-xl shrink-0">
              {community.imageUrl && !iconBroken ? (
                <img
                  src={community.imageUrl}
                  alt={community.name}
                  referrerPolicy="no-referrer"
                  onError={() => setIconBroken(true)}
                  className="size-full object-cover"
                />
              ) : (
                <span>{initials}</span>
              )}
            </div>

            <div className="min-w-0">
              <h1 className="text-xl sm:text-2xl font-bold font-display text-[var(--riven-text-primary)] truncate">
                {community.name}
              </h1>
              <p className="mt-1 text-xs text-[var(--riven-text-muted)] flex flex-wrap items-center gap-x-2 gap-y-0.5 tabular-nums">
                <span>{community.category}</span>
                <span aria-hidden="true">·</span>
                <span className="inline-flex items-center gap-1 capitalize">
                  {community.visibility === 'private' && <Lock className="size-3" aria-hidden="true" />}
                  {community.visibility}
                </span>
                <span aria-hidden="true">·</span>
                <span>{community.memberCount} members</span>
                {formatShortDate(community.createdAt) && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span>Created {formatShortDate(community.createdAt)}</span>
                  </>
                )}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {isBanned ? (
              <span className="text-xs font-medium text-[var(--riven-danger)] inline-flex items-center gap-1">
                <ShieldAlert className="size-4" /> Access restricted
              </span>
            ) : isMember ? (
              <>
                <Button
                  variant="secondary"
                  size="sm"
                  leftIcon={<Radio className="size-3.5" />}
                  onClick={() => navigate(`/rooms?community=${encodeURIComponent(community.id)}`)}
                >
                  Live Rooms
                </Button>
                {!isOwner && (
                  <Button variant="ghost" size="sm" loading={busy} onClick={() => void handleLeave()}>
                    Leave
                  </Button>
                )}
              </>
            ) : community.visibility === 'public' ? (
              <Button variant="primary" size="md" loading={busy} onClick={() => void handleJoin()}>
                Join community
              </Button>
            ) : myJoinRequest?.status === 'pending' ? (
              <Button variant="secondary" size="sm" loading={busy} onClick={() => void handleCancelRequest()}>
                Cancel request
              </Button>
            ) : null}
            <Button
              variant="secondary"
              size="sm"
              leftIcon={<QrCode className="size-3.5" />}
              onClick={() => setQrOpen(true)}
              aria-label={`Show QR code for ${community.name}`}
            >
              QR
            </Button>
          </div>
        </div>
      </Surface>

      <QrCodeModal
        open={qrOpen}
        onClose={() => setQrOpen(false)}
        title={community.name}
        subtitle={`Scan to open this ${community.visibility} community in RIVEN.`}
        badgeText={`${community.category} · ${community.memberCount} members`}
        value={
          typeof window !== 'undefined'
            ? `${window.location.origin}/communities/${encodeURIComponent(community.id)}`
            : ''
        }
        fileName={`riven-community-${community.id}-qr.png`}
      />

      {error && (
        <div
          role="alert"
          className="p-3 rounded-[var(--riven-radius-md)] border border-[var(--riven-danger)]/40 bg-[var(--riven-danger-soft)] text-xs text-[var(--riven-danger)]"
        >
          {error}
        </div>
      )}
      {notice && (
        <div
          role="status"
          className="p-3 rounded-[var(--riven-radius-md)] border border-[var(--riven-accent)]/40 bg-[var(--riven-accent-soft)] text-xs text-[var(--riven-text-primary)]"
        >
          {notice}
        </div>
      )}

      {/* Restricted Private Community Gate */}
      {isRestrictedPrivate ? (
        <Surface className="flex flex-col gap-4 max-w-2xl">
          <div className="flex items-start gap-3">
            <div className="size-10 rounded-[var(--riven-radius-md)] bg-[var(--riven-bg-subtle)] text-[var(--riven-text-secondary)] flex items-center justify-center shrink-0">
              <Lock className="size-5" aria-hidden="true" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-[var(--riven-text-primary)]">
                This is a private community
              </h2>
              <p className="mt-1 text-xs text-[var(--riven-text-secondary)] leading-relaxed">
                {community.description || 'Posts, member lists, events, and shared memory are visible only to approved members.'}
              </p>
            </div>
          </div>

          {isBanned ? (
            <p className="text-xs text-[var(--riven-danger)]">
              Your account is restricted from joining this community.
            </p>
          ) : myJoinRequest?.status === 'pending' ? (
            <div className="flex items-center justify-between gap-3 p-3 rounded-[var(--riven-radius-md)] bg-[var(--riven-bg-subtle)] border border-[var(--riven-border)] text-xs">
              <span className="text-[var(--riven-text-secondary)]">
                Your join request is awaiting moderator review.
              </span>
              <Button variant="ghost" size="sm" loading={busy} onClick={() => void handleCancelRequest()}>
                Cancel
              </Button>
            </div>
          ) : (
            <form onSubmit={handleSubmitRequest} className="flex flex-col gap-3">
              <textarea
                rows={3}
                maxLength={300}
                value={reqMessage}
                onChange={(e) => setReqMessage(e.target.value)}
                placeholder="Optional note explaining why you would like to join..."
                className="w-full px-3 py-2 rounded-[var(--riven-radius-md)] border border-[var(--riven-border)] bg-[var(--riven-bg-surface)] text-sm text-[var(--riven-text-primary)]"
              />
              <div className="flex items-center gap-2">
                <Button type="submit" variant="primary" size="md" loading={busy}>
                  Request to join
                </Button>
              </div>
            </form>
          )}
        </Surface>
      ) : (
        <>
          {rulesAckRequired && (
            <Surface className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-[var(--riven-accent)]/40 bg-[var(--riven-accent-soft)]">
              <p className="text-xs text-[var(--riven-text-primary)]">
                Please review and acknowledge the community rules before starting discussions or posting replies.
              </p>
              <Button variant="primary" size="sm" loading={busy} onClick={() => void handleAckRules()}>
                I acknowledge the rules
              </Button>
            </Surface>
          )}

          {/* Tab Navigation */}
          <div
            role="tablist"
            aria-label="Community sections"
            className="flex items-center gap-1 overflow-x-auto border-b border-[var(--riven-border)] pb-px"
          >
            {tabs.map((tab) => (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={activeTab === tab.id}
                onClick={() => setActiveTab(tab.id)}
                className={cn(
                  'px-3.5 py-2.5 text-xs font-medium whitespace-nowrap border-b-2 transition-colors cursor-pointer shrink-0',
                  activeTab === tab.id
                    ? 'border-[var(--riven-accent)] text-[var(--riven-accent)] font-semibold'
                    : 'border-transparent text-[var(--riven-text-muted)] hover:text-[var(--riven-text-primary)]'
                )}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {/* OVERVIEW */}
          {activeTab === 'overview' && (
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
              <div className="lg:col-span-2 flex flex-col gap-5">
                <Surface className="flex flex-col gap-3">
                  <h2 className="text-sm font-semibold text-[var(--riven-text-primary)]">About</h2>
                  <p className="text-sm text-[var(--riven-text-secondary)] leading-relaxed whitespace-pre-wrap">
                    {community.description || 'No description added yet.'}
                  </p>
                  {((community.secondaryTopics?.length ?? 0) > 0 || (community.tags?.length ?? 0) > 0) && (
                    <div className="pt-3 border-t border-[var(--riven-border)] text-xs text-[var(--riven-text-muted)] flex flex-col gap-1.5">
                      {(community.secondaryTopics?.length ?? 0) > 0 && (
                        <p>
                          <span className="font-medium text-[var(--riven-text-secondary)]">Topics: </span>
                          {community.secondaryTopics?.join(' · ')}
                        </p>
                      )}
                      {(community.tags?.length ?? 0) > 0 && (
                        <p className="font-mono">
                          {community.tags?.map((t) => `#${t}`).join('  ')}
                        </p>
                      )}
                    </div>
                  )}
                </Surface>

                <Surface className="flex flex-col gap-3">
                  <h2 className="text-sm font-semibold text-[var(--riven-text-primary)]">
                    Community rules
                  </h2>
                  {community.rules && community.rules.length > 0 ? (
                    <ol className="list-decimal list-inside flex flex-col gap-2 text-sm text-[var(--riven-text-secondary)]">
                      {community.rules.map((rule, idx) => (
                        <li key={idx}>{rule}</li>
                      ))}
                    </ol>
                  ) : (
                    <p className="text-xs text-[var(--riven-text-muted)]">No specific rules listed yet.</p>
                  )}
                  {rulesAckRequired && (
                    <div className="pt-2">
                      <Button variant="primary" size="sm" loading={busy} onClick={() => void handleAckRules()}>
                        Acknowledge rules
                      </Button>
                    </div>
                  )}
                </Surface>
              </div>

              <div className="flex flex-col gap-5">
                <Surface className="flex flex-col gap-3">
                  <h2 className="text-sm font-semibold text-[var(--riven-text-primary)]">
                    Moderators &amp; owners
                  </h2>
                  {detail.moderators.length === 0 ? (
                    <p className="text-xs text-[var(--riven-text-muted)]">No moderators listed.</p>
                  ) : (
                    <ul className="flex flex-col gap-2.5">
                      {detail.moderators.map((mod) => (
                        <li key={mod.uid} className="flex items-center gap-2.5 min-w-0">
                          <Avatar name={mod.displayName || mod.username} src={mod.avatarUrl || undefined} size="sm" />
                          <div className="min-w-0">
                            <p className="text-xs font-semibold text-[var(--riven-text-primary)] truncate">
                              {mod.displayName}
                            </p>
                            <p className="text-[11px] font-mono text-[var(--riven-text-muted)] truncate capitalize">
                              @{mod.username} · {mod.role}
                            </p>
                          </div>
                        </li>
                      ))}
                    </ul>
                  )}
                </Surface>

                <Surface className="flex flex-col gap-2 text-xs text-[var(--riven-text-secondary)]">
                  <h2 className="text-sm font-semibold text-[var(--riven-text-primary)]">Activity</h2>
                  <p className="tabular-nums">{community.memberCount} members</p>
                  <p className="tabular-nums">{detail.rooms.length} discussion rooms</p>
                  <p className="tabular-nums">{detail.announcements.length} announcements</p>
                  <p className="tabular-nums">{detail.events.length} events</p>
                </Surface>
              </div>
            </div>
          )}

          {/* DISCUSSIONS */}
          {activeTab === 'discussions' && (
            <div className="grid grid-cols-1 lg:grid-cols-4 gap-5">
              <Surface className="lg:col-span-1 flex flex-col gap-3 h-fit">
                <div className="flex items-center justify-between">
                  <h2 className="text-xs font-semibold uppercase tracking-wide text-[var(--riven-text-muted)]">
                    Rooms
                  </h2>
                  {canManage && (
                    <button
                      type="button"
                      onClick={() => setRoomDialogOpen(true)}
                      aria-label="Create room"
                      className="p-1 rounded-[var(--riven-radius-sm)] text-[var(--riven-text-muted)] hover:bg-[var(--riven-bg-subtle)] hover:text-[var(--riven-text-primary)] cursor-pointer"
                    >
                      <Plus className="size-4" />
                    </button>
                  )}
                </div>
                <ul className="flex flex-col gap-1">
                  {detail.rooms.map((room) => (
                    <li key={room.id}>
                      <button
                        type="button"
                        onClick={() => setActiveRoomId(room.id)}
                        className={cn(
                          'w-full text-left px-2.5 py-2 rounded-[var(--riven-radius-sm)] text-xs flex items-center gap-2 transition-colors cursor-pointer',
                          activeRoomId === room.id
                            ? 'bg-[var(--riven-accent-soft)] text-[var(--riven-accent)] font-semibold'
                            : 'text-[var(--riven-text-secondary)] hover:bg-[var(--riven-bg-subtle)]'
                        )}
                      >
                        <Hash className="size-3.5 shrink-0" aria-hidden="true" />
                        <span className="truncate">{room.name}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              </Surface>

              <div className="lg:col-span-3 flex flex-col gap-4">
                {isMember && !rulesAckRequired && (
                  <Surface>
                    <form onSubmit={handleCreatePost} className="flex flex-col gap-3">
                      <Input
                        placeholder="Discussion title (optional)"
                        value={newPostTitle}
                        onChange={(e) => setNewPostTitle(e.target.value)}
                        maxLength={140}
                      />
                      <textarea
                        rows={3}
                        maxLength={2000}
                        placeholder="Share an update, question, or idea with this room..."
                        value={newPostBody}
                        onChange={(e) => setNewPostBody(e.target.value)}
                        required
                        className="w-full px-3 py-2 rounded-[var(--riven-radius-md)] border border-[var(--riven-border)] bg-[var(--riven-bg-surface)] text-sm text-[var(--riven-text-primary)]"
                      />
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                        <input
                          type="text"
                          value={newPostTags}
                          onChange={(e) => setNewPostTags(e.target.value)}
                          placeholder="Tags (comma-separated, optional)"
                          className="flex-1 min-h-[38px] px-3 rounded-[var(--riven-radius-sm)] border border-[var(--riven-border)] bg-[var(--riven-bg-surface)] text-xs text-[var(--riven-text-primary)]"
                        />
                        <Button type="submit" variant="primary" size="sm" loading={posting}>
                          Post message
                        </Button>
                      </div>
                    </form>
                  </Surface>
                )}

                {postsLoading ? (
                  <LoadingState label="Loading discussions..." />
                ) : topPosts.length === 0 ? (
                  <EmptyState
                    icon={<MessageSquare className="size-5" />}
                    title="No posts in this room yet"
                    description={isMember ? 'Start the first thread above.' : 'Join this community to contribute.'}
                  />
                ) : (
                  <div className="flex flex-col gap-3">
                    {topPosts.map((post) => {
                      const replies = repliesByParent.get(post.id) ?? [];
                      const isHighlighted = highlightedPostId === post.id;
                      return (
                        <Surface
                          key={post.id}
                          className={cn(
                            'flex flex-col gap-3',
                            isHighlighted && 'ring-2 ring-[var(--riven-accent)]'
                          )}
                        >
                          <div className="flex items-start justify-between gap-3">
                            <div className="flex items-center gap-2.5 min-w-0">
                              <Avatar name={post.authorName} src={post.authorAvatarUrl || undefined} size="sm" />
                              <div className="min-w-0">
                                <p className="text-xs font-semibold text-[var(--riven-text-primary)] truncate">
                                  {post.authorName}
                                </p>
                                <p className="text-[11px] text-[var(--riven-text-muted)]">
                                  {formatShortDate(post.createdAt)}
                                  {post.pinned ? ' · Pinned' : ''}
                                  {post.locked ? ' · Locked' : ''}
                                </p>
                              </div>
                            </div>
                            <div className="flex items-center gap-1 shrink-0">
                              {isMember && (
                                <button
                                  type="button"
                                  title="Save to community memory"
                                  aria-label="Save to community memory"
                                  onClick={() => {
                                    setMemoryPost(post);
                                    setMemoryTitle(post.title || post.body.slice(0, 60));
                                  }}
                                  className="p-1.5 rounded-[var(--riven-radius-sm)] text-[var(--riven-text-muted)] hover:bg-[var(--riven-bg-subtle)] hover:text-[var(--riven-text-primary)] cursor-pointer"
                                >
                                  <BookmarkPlus className="size-3.5" />
                                </button>
                              )}
                              {isMember && post.authorUid !== uid && (
                                <button
                                  type="button"
                                  title="Report post"
                                  aria-label="Report post"
                                  onClick={() =>
                                    setReportTarget({
                                      reportedUid: post.authorUid,
                                      referenceId: post.id,
                                      label: post.title || 'post',
                                    })
                                  }
                                  className="p-1.5 rounded-[var(--riven-radius-sm)] text-[var(--riven-text-muted)] hover:bg-[var(--riven-bg-subtle)] hover:text-[var(--riven-danger)] cursor-pointer"
                                >
                                  <Flag className="size-3.5" />
                                </button>
                              )}
                              {canManage && (
                                <>
                                  <button
                                    type="button"
                                    title={post.pinned ? 'Unpin' : 'Pin'}
                                    onClick={() =>
                                      void handleModeratePost(post.id, post.pinned ? 'unpin' : 'pin')
                                    }
                                    className="p-1.5 rounded-[var(--riven-radius-sm)] text-[var(--riven-text-muted)] hover:bg-[var(--riven-bg-subtle)] cursor-pointer"
                                  >
                                    <Pin className="size-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    title={post.locked ? 'Unlock' : 'Lock'}
                                    onClick={() =>
                                      void handleModeratePost(post.id, post.locked ? 'unlock' : 'lock')
                                    }
                                    className="p-1.5 rounded-[var(--riven-radius-sm)] text-[var(--riven-text-muted)] hover:bg-[var(--riven-bg-subtle)] cursor-pointer"
                                  >
                                    {post.locked ? <Unlock className="size-3.5" /> : <Lock className="size-3.5" />}
                                  </button>
                                  <button
                                    type="button"
                                    title="Remove post"
                                    onClick={() => void handleModeratePost(post.id, 'remove')}
                                    className="p-1.5 rounded-[var(--riven-radius-sm)] text-[var(--riven-text-muted)] hover:text-[var(--riven-danger)] hover:bg-[var(--riven-bg-subtle)] cursor-pointer"
                                  >
                                    <Trash2 className="size-3.5" />
                                  </button>
                                </>
                              )}
                            </div>
                          </div>

                          {post.title && (
                            <h3 className="text-sm font-semibold text-[var(--riven-text-primary)]">
                              {post.title}
                            </h3>
                          )}
                          <p className="text-sm text-[var(--riven-text-secondary)] whitespace-pre-wrap leading-relaxed">
                            {post.body}
                          </p>
                          {post.tags?.length > 0 && (
                            <p className="text-[11px] font-mono text-[var(--riven-text-muted)]">
                              {post.tags.map((t) => `#${t}`).join('  ')}
                            </p>
                          )}

                          {/* Replies */}
                          {replies.length > 0 && (
                            <div className="pl-4 border-l border-[var(--riven-border)] flex flex-col gap-2.5 pt-1">
                              {replies.map((r) => (
                                <div key={r.id} className="text-xs">
                                  <span className="font-semibold text-[var(--riven-text-primary)]">
                                    {r.authorName}
                                  </span>
                                  <span className="text-[var(--riven-text-muted)]"> · {formatShortDate(r.createdAt)}</span>
                                  <p className="text-[var(--riven-text-secondary)] mt-0.5 whitespace-pre-wrap">
                                    {r.body}
                                  </p>
                                </div>
                              ))}
                            </div>
                          )}

                          {isMember && !post.locked && !rulesAckRequired && (
                            <div className="pt-2 border-t border-[var(--riven-border)]">
                              {replyParentId === post.id ? (
                                <div className="flex flex-col gap-2">
                                  <textarea
                                    rows={2}
                                    value={replyBody}
                                    onChange={(e) => setReplyBody(e.target.value)}
                                    placeholder="Write a reply..."
                                    className="w-full px-3 py-1.5 rounded-[var(--riven-radius-sm)] border border-[var(--riven-border)] bg-[var(--riven-bg-surface)] text-xs text-[var(--riven-text-primary)]"
                                  />
                                  <div className="flex justify-end gap-2">
                                    <Button
                                      variant="ghost"
                                      size="sm"
                                      onClick={() => {
                                        setReplyParentId(null);
                                        setReplyBody('');
                                      }}
                                    >
                                      Cancel
                                    </Button>
                                    <Button
                                      variant="primary"
                                      size="sm"
                                      loading={posting}
                                      onClick={() => void handleCreateReply(post.id, post.roomId)}
                                    >
                                      Reply
                                    </Button>
                                  </div>
                                </div>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setReplyParentId(post.id);
                                    setReplyBody('');
                                  }}
                                  className="text-xs font-medium text-[var(--riven-accent)] hover:underline cursor-pointer"
                                >
                                  Reply ({replies.length})
                                </button>
                              )}
                            </div>
                          )}
                        </Surface>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* ANNOUNCEMENTS */}
          {activeTab === 'announcements' && (
            <div className="flex flex-col gap-5">
              {canManage && (
                <Surface>
                  <form onSubmit={handleCreateAnnouncement} className="flex flex-col gap-3">
                    <h2 className="text-sm font-semibold text-[var(--riven-text-primary)]">
                      Post announcement
                    </h2>
                    <Input
                      placeholder="Announcement headline"
                      value={annTitle}
                      onChange={(e) => setAnnTitle(e.target.value)}
                      required
                    />
                    <textarea
                      rows={3}
                      placeholder="Share an important update with all members..."
                      value={annBody}
                      onChange={(e) => setAnnBody(e.target.value)}
                      required
                      className="w-full px-3 py-2 rounded-[var(--riven-radius-md)] border border-[var(--riven-border)] bg-[var(--riven-bg-surface)] text-sm text-[var(--riven-text-primary)]"
                    />
                    <div className="flex items-center justify-between gap-2">
                      <label className="inline-flex items-center gap-2 text-xs text-[var(--riven-text-secondary)] cursor-pointer">
                        <input
                          type="checkbox"
                          checked={annPinned}
                          onChange={(e) => setAnnPinned(e.target.checked)}
                          className="accent-[var(--riven-accent)]"
                        />
                        Pin to top
                      </label>
                      <Button type="submit" variant="primary" size="sm" loading={busy}>
                        Publish
                      </Button>
                    </div>
                  </form>
                </Surface>
              )}

              {detail.announcements.length === 0 ? (
                <EmptyState
                  icon={<Megaphone className="size-5" />}
                  title="No announcements yet"
                  description="Community owners and moderators post updates here."
                />
              ) : (
                <div className="flex flex-col gap-3">
                  {detail.announcements.map((ann) => (
                    <Surface key={ann.id} className="flex flex-col gap-2">
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <h3 className="text-sm font-semibold text-[var(--riven-text-primary)]">
                            {ann.title}
                          </h3>
                          <p className="text-xs text-[var(--riven-text-muted)]">
                            {ann.authorName} · {formatShortDate(ann.createdAt)}
                            {ann.pinned ? ' · Pinned' : ''}
                          </p>
                        </div>
                        {canManage && (
                          <Button variant="ghost" size="sm" onClick={() => void handleDeleteAnnouncement(ann.id)}>
                            <Trash2 className="size-3.5" />
                          </Button>
                        )}
                      </div>
                      <p className="text-sm text-[var(--riven-text-secondary)] whitespace-pre-wrap">
                        {ann.body}
                      </p>
                    </Surface>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* EVENTS */}
          {activeTab === 'events' && (
            <div className="flex flex-col gap-5">
              {canManage && (
                <Surface>
                  <form onSubmit={handleCreateEvent} className="flex flex-col gap-3">
                    <h2 className="text-sm font-semibold text-[var(--riven-text-primary)]">
                      Create event
                    </h2>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <Input placeholder="Event title" value={evtTitle} onChange={(e) => setEvtTitle(e.target.value)} required />
                      <Input placeholder="Location or meeting link" value={evtLocation} onChange={(e) => setEvtLocation(e.target.value)} />
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <Input label="Starts at" type="datetime-local" value={evtStart} onChange={(e) => setEvtStart(e.target.value)} required />
                      <Input label="Ends at (optional)" type="datetime-local" value={evtEnd} onChange={(e) => setEvtEnd(e.target.value)} />
                    </div>
                    <textarea
                      rows={2}
                      placeholder="Event details..."
                      value={evtDesc}
                      onChange={(e) => setEvtDesc(e.target.value)}
                      className="w-full px-3 py-2 rounded-[var(--riven-radius-md)] border border-[var(--riven-border)] bg-[var(--riven-bg-surface)] text-sm text-[var(--riven-text-primary)]"
                    />
                    <div className="flex justify-end">
                      <Button type="submit" variant="primary" size="sm" loading={busy}>
                        Create event
                      </Button>
                    </div>
                  </form>
                </Surface>
              )}

              {detail.events.length === 0 ? (
                <EmptyState
                  icon={<Calendar className="size-5" />}
                  title="No upcoming events"
                  description="Community meetups, workshops, and live sessions appear here."
                />
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {detail.events.map((evt) => {
                    const isGoing = evt.rsvpUids?.includes(uid) ?? false;
                    return (
                      <Surface key={evt.id} className="flex flex-col justify-between gap-3">
                        <div className="flex flex-col gap-1.5">
                          <div className="flex items-start justify-between gap-2">
                            <h3 className="text-sm font-semibold text-[var(--riven-text-primary)]">
                              {evt.title}
                            </h3>
                            {canManage && (
                              <Button variant="ghost" size="sm" onClick={() => void handleDeleteEvent(evt.id)}>
                                <Trash2 className="size-3.5" />
                              </Button>
                            )}
                          </div>
                          <p className="text-xs text-[var(--riven-text-muted)] font-mono">
                            {evt.startsAt}
                            {evt.locationOrLink ? ` · ${evt.locationOrLink}` : ''}
                          </p>
                          {evt.description && (
                            <p className="text-xs text-[var(--riven-text-secondary)] leading-relaxed">
                              {evt.description}
                            </p>
                          )}
                        </div>
                        <div className="pt-2 border-t border-[var(--riven-border)] flex items-center justify-between gap-2 text-xs">
                          <span className="text-[var(--riven-text-muted)] tabular-nums">
                            {evt.rsvpUids?.length ?? 0} going
                          </span>
                          {isMember && (
                            <Button
                              variant={isGoing ? 'secondary' : 'primary'}
                              size="sm"
                              onClick={() => void handleRsvp(evt.id)}
                            >
                              {isGoing ? 'Going' : 'RSVP'}
                            </Button>
                          )}
                        </div>
                      </Surface>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* MEMBERS */}
          {activeTab === 'members' && (
            <div className="flex flex-col gap-5">
              {!isMember ? (
                <EmptyState
                  icon={<Users className="size-5" />}
                  title="Join to view members"
                  description="Member directories are visible only to community members."
                />
              ) : membersLoading ? (
                <LoadingState label="Loading members..." />
              ) : (
                <>
                  <Surface padding="none" className="overflow-hidden">
                    <ul className="divide-y divide-[var(--riven-border)]">
                      {members.map((m) => (
                        <li
                          key={m.uid}
                          className="px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            <div className="relative shrink-0">
                              <Avatar name={m.displayName || m.username} src={m.avatarUrl || undefined} size="sm" />
                              {m.uid !== uid && (
                                <PresenceDot
                                  status={presenceMap[m.uid]?.status ?? 'offline'}
                                  className="absolute -bottom-0.5 -right-0.5"
                                />
                              )}
                            </div>
                            <div className="min-w-0">
                              <Link
                                to={`/u/@${encodeURIComponent(m.username)}`}
                                className="text-sm font-semibold text-[var(--riven-text-primary)] hover:underline truncate block"
                              >
                                {m.displayName}
                              </Link>
                              <p className="text-xs font-mono text-[var(--riven-text-muted)] truncate capitalize">
                                @{m.username} · {m.role}
                              </p>
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center gap-2 shrink-0">
                            {canAdmin && m.role !== 'owner' && m.uid !== uid && (
                              <select
                                value={m.role}
                                onChange={(e) =>
                                  void handleRoleChange(
                                    m.uid,
                                    e.target.value as 'admin' | 'moderator' | 'member'
                                  )
                                }
                                aria-label={`Role for ${m.displayName}`}
                                className="min-h-[34px] px-2 rounded-[var(--riven-radius-sm)] border border-[var(--riven-border)] bg-[var(--riven-bg-surface)] text-xs text-[var(--riven-text-primary)]"
                              >
                                <option value="member">Member</option>
                                <option value="moderator">Moderator</option>
                                {isOwner && <option value="admin">Admin</option>}
                              </select>
                            )}
                            {canManage && m.role !== 'owner' && m.uid !== uid && (
                              <>
                                <Button variant="ghost" size="sm" onClick={() => void handleRemoveMember(m.uid)}>
                                  Remove
                                </Button>
                                <Button variant="danger" size="sm" onClick={() => void handleBanMember(m.uid)}>
                                  Ban
                                </Button>
                              </>
                            )}
                          </div>
                        </li>
                      ))}
                    </ul>
                  </Surface>

                  {canManage && bans.filter((b) => b.status === 'banned').length > 0 && (
                    <Surface className="flex flex-col gap-3">
                      <h3 className="text-sm font-semibold text-[var(--riven-text-primary)]">
                        Banned accounts
                      </h3>
                      <ul className="divide-y divide-[var(--riven-border)]">
                        {bans
                          .filter((b) => b.status === 'banned')
                          .map((b) => (
                            <li key={b.uid} className="py-2.5 flex items-center justify-between gap-2 text-xs">
                              <span className="font-mono text-[var(--riven-text-secondary)] truncate">
                                {b.uid} {b.reason ? `· ${b.reason}` : ''}
                              </span>
                              <Button variant="secondary" size="sm" onClick={() => void handleRestoreBan(b.uid)}>
                                Restore
                              </Button>
                            </li>
                          ))}
                      </ul>
                    </Surface>
                  )}
                </>
              )}
            </div>
          )}

          {/* MEMORY */}
          {activeTab === 'memory' && (
            <CommunityMemoryTab
              communityId={community.id}
              communityName={community.name}
              isMember={isMember}
              onJumpToPost={(postId) => {
                setHighlightedPostId(postId);
                setActiveTab('discussions');
              }}
            />
          )}

          {/* MANAGE */}
          {activeTab === 'manage' && canManage && (
            <CommunityManageTab
              community={community}
              canAdmin={canAdmin}
              onUpdated={loadDetail}
            />
          )}
        </>
      )}

      {/* Create Room Dialog */}
      <Dialog
        open={roomDialogOpen}
        onClose={() => setRoomDialogOpen(false)}
        title="Create discussion room"
      >
        <form onSubmit={handleCreateRoom} className="flex flex-col gap-4">
          <Input label="Room name" value={roomName} onChange={(e) => setRoomName(e.target.value)} required maxLength={64} />
          <Input label="Topic (optional)" value={roomTopic} onChange={(e) => setRoomTopic(e.target.value)} maxLength={240} />
          <div className="flex flex-col gap-1.5">
            <label className="text-sm font-medium text-[var(--riven-text-primary)]">Room type</label>
            <select
              value={roomType}
              onChange={(e) => setRoomType(e.target.value as 'discussion' | 'announcement')}
              className="min-h-[42px] px-3 rounded-[var(--riven-radius-md)] border border-[var(--riven-border)] bg-[var(--riven-bg-surface)] text-sm text-[var(--riven-text-primary)]"
            >
              <option value="discussion">Discussion</option>
              <option value="announcement">Announcement</option>
            </select>
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setRoomDialogOpen(false)}>Cancel</Button>
            <Button type="submit" variant="primary" loading={busy}>Create room</Button>
          </div>
        </form>
      </Dialog>

      {/* Save Post to Memory Dialog */}
      <Dialog
        open={memoryPost !== null}
        onClose={() => setMemoryPost(null)}
        title="Save to community memory"
        description="Store this post as shared knowledge scoped only to this community."
      >
        <form onSubmit={handleSaveMemoryFromPost} className="flex flex-col gap-4">
          <Input label="Memory title" value={memoryTitle} onChange={(e) => setMemoryTitle(e.target.value)} required maxLength={120} />
          <div className="flex flex-col gap-1.5">
            <label className="text-sm font-medium text-[var(--riven-text-primary)]">Category</label>
            <select
              value={memoryCategory}
              onChange={(e) =>
                setMemoryCategory(e.target.value as 'fact' | 'decision' | 'summary' | 'faq' | 'reference')
              }
              className="min-h-[42px] px-3 rounded-[var(--riven-radius-md)] border border-[var(--riven-border)] bg-[var(--riven-bg-surface)] text-sm text-[var(--riven-text-primary)]"
            >
              <option value="decision">Decision</option>
              <option value="faq">Community FAQ</option>
              <option value="summary">Summary</option>
              <option value="fact">Fact</option>
              <option value="reference">Reference</option>
            </select>
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setMemoryPost(null)}>Cancel</Button>
            <Button type="submit" variant="primary" loading={busy}>Save memory</Button>
          </div>
        </form>
      </Dialog>

      {/* Report Post Dialog */}
      <Dialog
        open={reportTarget !== null}
        onClose={() => setReportTarget(null)}
        title={`Report ${reportTarget?.label ?? 'content'}`}
        description="Reports are reviewed by community moderators."
      >
        <form onSubmit={handleSubmitReport} className="flex flex-col gap-4">
          <div className="flex flex-col gap-1.5">
            <label className="text-sm font-medium text-[var(--riven-text-primary)]">Reason</label>
            <select
              value={reportReason}
              onChange={(e) => setReportReason(e.target.value)}
              className="min-h-[42px] px-3 rounded-[var(--riven-radius-md)] border border-[var(--riven-border)] bg-[var(--riven-bg-surface)] text-sm text-[var(--riven-text-primary)]"
            >
              <option value="Community rule violation">Community rule violation</option>
              <option value="Harassment or abuse">Harassment or abuse</option>
              <option value="Spam or self-promotion">Spam or self-promotion</option>
              <option value="Off-topic or misleading">Off-topic or misleading</option>
            </select>
          </div>
          <textarea
            rows={3}
            maxLength={600}
            value={reportExplanation}
            onChange={(e) => setReportExplanation(e.target.value)}
            placeholder="Additional details for moderators..."
            className="w-full px-3 py-2 rounded-[var(--riven-radius-md)] border border-[var(--riven-border)] bg-[var(--riven-bg-surface)] text-sm text-[var(--riven-text-primary)]"
          />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setReportTarget(null)}>Cancel</Button>
            <Button type="submit" variant="danger" loading={busy}>Submit report</Button>
          </div>
        </form>
      </Dialog>
    </div>
  );
}
