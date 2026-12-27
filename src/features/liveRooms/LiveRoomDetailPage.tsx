import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  ArrowLeft,
  Calendar,
  Copy,
  Flag,
  Globe,
  Hand,
  Link2,
  Lock,
  Mic,
  MicOff,
  Minimize2,
  MoreVertical,
  PhoneOff,
  Play,
  Radio,
  Search,
  Shield,
  ShieldAlert,
  UserMinus,
  UserPlus,
  Users,
  VolumeX,
} from 'lucide-react';
import { LiveReactionPicker } from '../../components/realtime/LiveReactionPicker';
import { LiveReactionsOverlay } from '../../components/realtime/LiveReactionsOverlay';
import { Avatar } from '../../components/ui/Avatar';
import { Button } from '../../components/ui/Button';
import { Dialog } from '../../components/ui/Dialog';
import { Surface } from '../../components/ui/Surface';
import { useFirebase } from '../../app/providers/FirebaseProvider';
import { blockUserAccount, searchDiscovery, submitAbuseReport } from '../../services/discoveryService';
import {
  cancelSpeakingRequestApi,
  createLiveRoomInvitationsApi,
  fetchLiveRoomDetailApi,
  leaveSpeakerStageApi,
  moderateParticipantApi,
  raiseHandApi,
  respondLiveRoomInvitationApi,
  reviewSpeakingRequestApi,
  revokeLiveRoomInvitationApi,
  startLiveRoomApi,
  subscribeLiveRoomDoc,
  subscribeLiveRoomParticipants,
  updateLiveRoomApi,
  updateLiveRoomRoleApi,
  type LiveRoomDetailResponse,
} from '../../services/liveRoomService';
import {
  realtimeManager,
  type PeerPresenceInfo,
  type RoomReactionSettings,
} from '../../services/realtimeService';
import type {
  LiveRoomParticipantRecord,
  LiveRoomRole,
  PersonSummary,
} from '../../types/domain';
import { PresenceDot } from '../messaging/PresenceBadge';
import { useLiveRoom } from './LiveRoomContext';

function roleLabel(role: LiveRoomRole): string {
  switch (role) {
    case 'host':
      return 'Host';
    case 'co_host':
      return 'Co-host';
    case 'moderator':
      return 'Moderator';
    case 'speaker':
      return 'Speaker';
    default:
      return 'Listener';
  }
}

export function LiveRoomDetailPage() {
  const { roomId = '' } = useParams();
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const { user } = useFirebase();
  const {
    activeRoom,
    activeRole,
    audioState,
    isJoining,
    sessionError,
    sessionNotice,
    joinRoom,
    leaveRoom,
    endActiveRoom,
    toggleMute,
    syncPeerUids,
    setActiveRoomSnapshot,
    setActiveRoleSnapshot,
    clearNotices,
  } = useLiveRoom();

  const inviteIdParam = searchParams.get('invite') ?? '';
  const inviteTokenParam = searchParams.get('t') ?? '';

  const [detail, setDetail] = useState<LiveRoomDetailResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [invitePendingPrompt, setInvitePendingPrompt] = useState(
    Boolean(inviteIdParam && inviteTokenParam)
  );
  const [actionMessage, setActionMessage] = useState('');

  // Side drawer / dialogs
  const [drawerTab, setDrawerTab] = useState<'requests' | 'invites' | 'reactions' | 'logs'>('requests');
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [inviteSearch, setInviteSearch] = useState('');
  const [inviteResults, setInviteResults] = useState<PersonSummary[]>([]);
  const [generatedShareUrl, setGeneratedShareUrl] = useState('');
  const [selectedParticipant, setSelectedParticipant] = useState<LiveRoomParticipantRecord | null>(null);
  const [presenceMap, setPresenceMap] = useState<Record<string, PeerPresenceInfo>>({});
  const [reactionSettings, setReactionSettings] = useState<RoomReactionSettings>({
    enabled: true,
    cooldownMs: 1500,
  });
  const [reactionSaving, setReactionSaving] = useState(false);

  // Edit & report dialogs
  const [editOpen, setEditOpen] = useState(false);
  const [editTitle, setEditTitle] = useState('');
  const [editDesc, setEditDesc] = useState('');
  const [reportTarget, setReportTarget] = useState<{ uid: string; label: string } | null>(null);
  const [reportReason, setReportReason] = useState('Harassment or disruption');
  const [reportNote, setReportNote] = useState('');

  const loadDetail = useCallback(async () => {
    if (!roomId) return;
    setError('');
    try {
      const res = await fetchLiveRoomDetailApi(roomId);
      setDetail(res);
      setEditTitle(res.room.title);
      setEditDesc(res.room.description);
      if (activeRoom?.id === roomId) {
        setActiveRoomSnapshot(res.room);
        setActiveRoleSnapshot(res.callerRole);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load this room.');
    } finally {
      setLoading(false);
    }
  }, [activeRoom?.id, roomId, setActiveRoleSnapshot, setActiveRoomSnapshot]);

  useEffect(() => {
    if (invitePendingPrompt) {
      setLoading(false);
      return;
    }
    void loadDetail();
  }, [invitePendingPrompt, loadDetail]);

  // Realtime Firestore listeners when authorized
  useEffect(() => {
    if (!detail || !roomId || invitePendingPrompt) return;
    const unsubRoom = subscribeLiveRoomDoc(roomId, (room) => {
      if (!room) return;
      setDetail((prev) => (prev ? { ...prev, room } : prev));
      if (activeRoom?.id === roomId) {
        setActiveRoomSnapshot(room);
        syncPeerUids(room.activeParticipantUids.filter((id) => id !== user?.uid));
      }
    });
    const unsubParts = subscribeLiveRoomParticipants(roomId, (participants) => {
      setDetail((prev) => (prev ? { ...prev, participants } : prev));
      if (user) {
        const mine = participants.find((p) => p.uid === user.uid);
        if (mine && activeRoom?.id === roomId) {
          setActiveRoleSnapshot(mine.role);
        }
      }
    });
    return () => {
      unsubRoom();
      unsubParts();
    };
  }, [
    activeRoom?.id,
    detail?.room.id,
    invitePendingPrompt,
    roomId,
    setActiveRoleSnapshot,
    setActiveRoomSnapshot,
    syncPeerUids,
    user,
  ]);

  // Reload manager detail on SSE events (hands raised, invites, role changes, room started/ended, reaction settings)
  useEffect(() => {
    if (!roomId) return;
    void realtimeManager
      .getRoomReactionSettings(roomId)
      .then((settings) => setReactionSettings(settings))
      .catch(() => undefined);

    return realtimeManager.subscribeLiveRoomEvents((payload) => {
      if (payload.roomId !== roomId) return;
      if (payload.eventType === 'reaction_settings_updated' && payload.reactionSettings) {
        setReactionSettings(payload.reactionSettings as RoomReactionSettings);
        return;
      }
      const action = typeof payload.action === 'string' ? payload.action : '';
      if (
        action === 'hand_raised' ||
        action === 'hand_lowered' ||
        action === 'role_changed' ||
        action === 'room_started' ||
        action === 'room_ended' ||
        action === 'room_updated' ||
        action === 'participant_joined' ||
        action === 'participant_left'
      ) {
        void loadDetail();
      }
    });
  }, [loadDetail, roomId]);

  useEffect(() => {
    const uids = detail?.participants.map((p) => p.uid).filter((id) => id && id !== user?.uid) ?? [];
    if (uids.length === 0) return;
    realtimeManager.watchPeers(uids.slice(0, 50));
    return realtimeManager.subscribePresence((map) => setPresenceMap(map));
  }, [detail?.participants, user?.uid]);

  useEffect(() => {
    if (!drawerOpen || drawerTab !== 'invites' || inviteSearch.trim().length < 2) {
      setInviteResults([]);
      return;
    }
    const timer = window.setTimeout(() => {
      void searchDiscovery(inviteSearch.trim(), 'people')
        .then((res) => setInviteResults(res.people.filter((p) => p.uid !== user?.uid)))
        .catch(() => setInviteResults([]));
    }, 280);
    return () => window.clearTimeout(timer);
  }, [drawerOpen, drawerTab, inviteSearch, user?.uid]);

  const handleRespondShareInvite = async (decision: 'accept' | 'decline') => {
    setBusy(true);
    setError('');
    try {
      await respondLiveRoomInvitationApi(roomId, inviteIdParam, decision, inviteTokenParam);
      const next = new URLSearchParams(searchParams);
      next.delete('invite');
      next.delete('t');
      setSearchParams(next, { replace: true });
      setInvitePendingPrompt(false);
      if (decision === 'decline') {
        navigate('/rooms');
        return;
      }
      await loadDetail();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to redeem invitation.');
    } finally {
      setBusy(false);
    }
  };

  const isJoinedHere = activeRoom?.id === roomId;
  const room = detail?.room ?? null;
  const joinedParticipants = useMemo(
    () => (detail?.participants ?? []).filter((p) => p.status === 'joined'),
    [detail?.participants]
  );

  const stageParticipants = joinedParticipants.filter((p) =>
    ['host', 'co_host', 'moderator', 'speaker'].includes(p.role)
  );
  const listenerParticipants = joinedParticipants.filter((p) => p.role === 'listener');
  const pendingRequests = (detail?.speakingRequests ?? []).filter((r) => r.status === 'pending');
  const myPendingRequest = pendingRequests.find((r) => r.uid === user?.uid);
  const myRole: LiveRoomRole = (isJoinedHere && activeRole) || detail?.callerRole || 'listener';
  const canSpeak = myRole === 'host' || myRole === 'co_host' || myRole === 'speaker';
  const canManage = Boolean(detail?.canManage || myRole === 'host' || myRole === 'co_host' || myRole === 'moderator');

  const handleSaveEdit = async () => {
    if (!room) return;
    setBusy(true);
    try {
      await updateLiveRoomApi(room.id, {
        title: editTitle.trim(),
        description: editDesc.trim(),
      });
      setEditOpen(false);
      setActionMessage('Room updated.');
      await loadDetail();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update room.');
    } finally {
      setBusy(false);
    }
  };

  const handleCreateShareLink = async () => {
    if (!room) return;
    setBusy(true);
    try {
      const res = await createLiveRoomInvitationsApi(room.id, {
        createShareLink: true,
        suggestedRole: 'listener',
        maxUses: 20,
        expiresInHours: 24,
      });
      if (res.shareUrl) {
        const fullUrl = `${window.location.origin}${res.shareUrl}`;
        setGeneratedShareUrl(fullUrl);
        void navigator.clipboard?.writeText(fullUrl).catch(() => undefined);
        setActionMessage('Shareable invite link created and copied.');
      }
      await loadDetail();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to create share link.');
    } finally {
      setBusy(false);
    }
  };

  const handleReportSubmit = async () => {
    if (!user || !room || !reportTarget) return;
    setBusy(true);
    try {
      await submitAbuseReport({
        reporterUid: user.uid,
        reportedUid: reportTarget.uid,
        reason: reportReason,
        explanation: reportNote,
        referenceType: 'live_room',
        referenceId: room.id,
      });
      setReportTarget(null);
      setReportNote('');
      setActionMessage('Report submitted for safety review.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to submit report.');
    } finally {
      setBusy(false);
    }
  };

  if (invitePendingPrompt) {
    return (
      <div className="max-w-lg mx-auto py-12">
        <Surface className="space-y-4 text-center">
          <div className="size-12 rounded-2xl bg-[var(--riven-accent-soft)] text-[var(--riven-accent)] flex items-center justify-center mx-auto">
            <Radio className="size-6" />
          </div>
          <div>
            <h1 className="text-lg font-semibold text-[var(--riven-text-primary)]">
              Live Room Invitation
            </h1>
            <p className="mt-1 text-sm text-[var(--riven-text-secondary)]">
              You were invited to join a RIVEN Live Room. Accept to verify your invite and enter.
            </p>
          </div>
          {error && <p className="text-xs text-[var(--riven-danger)]">{error}</p>}
          <div className="flex items-center justify-center gap-2.5 pt-2">
            <Button variant="secondary" disabled={busy} onClick={() => void handleRespondShareInvite('decline')}>
              Decline
            </Button>
            <Button variant="primary" loading={busy} onClick={() => void handleRespondShareInvite('accept')}>
              Accept invitation
            </Button>
          </div>
        </Surface>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="max-w-4xl mx-auto py-12 space-y-4">
        <div className="h-28 rounded-2xl border border-[var(--riven-border)] bg-[var(--riven-bg-surface)] animate-pulse" />
        <div className="h-56 rounded-2xl border border-[var(--riven-border)] bg-[var(--riven-bg-surface)] animate-pulse" />
      </div>
    );
  }

  if (!room || !detail) {
    return (
      <div className="max-w-lg mx-auto py-12">
        <Surface className="text-center space-y-3">
          <ShieldAlert className="size-7 text-[var(--riven-danger)] mx-auto" />
          <h1 className="text-lg font-semibold text-[var(--riven-text-primary)]">
            Room unavailable
          </h1>
          <p className="text-sm text-[var(--riven-text-secondary)]">
            {error || 'This room may be private, ended, or removed.'}
          </p>
          <Button variant="secondary" onClick={() => navigate('/rooms')}>
            Back to Live Rooms
          </Button>
        </Surface>
      </div>
    );
  }

  const VisibilityIcon =
    room.visibility === 'private' ? Lock : room.visibility === 'community' ? Users : Globe;

  return (
    <div className="max-w-4xl mx-auto space-y-5 pb-28">
      <div className="flex items-center justify-between gap-2">
        <Link
          to="/rooms"
          className="inline-flex items-center gap-1.5 text-sm text-[var(--riven-text-secondary)] hover:text-[var(--riven-text-primary)] min-h-[40px]"
        >
          <ArrowLeft className="size-4" />
          Live Rooms
        </Link>
        <div className="flex items-center gap-2">
          {isJoinedHere && (
            <Button
              variant="ghost"
              size="sm"
              leftIcon={<Minimize2 className="size-3.5" />}
              onClick={() => navigate('/rooms')}
            >
              Keep listening
            </Button>
          )}
          {canManage && room.status !== 'ended' && room.status !== 'cancelled' && (
            <>
              <Button variant="secondary" size="sm" onClick={() => setEditOpen(true)}>
                Edit
              </Button>
              <Button
                variant="danger"
                size="sm"
                onClick={() => {
                  void endActiveRoom('Ended by host').then(() => loadDetail());
                }}
              >
                {room.status === 'scheduled' ? 'Cancel room' : 'End room'}
              </Button>
            </>
          )}
        </div>
      </div>

      {(error || sessionError) && (
        <div className="rounded-xl border border-[var(--riven-danger)]/40 bg-[var(--riven-danger)]/10 px-4 py-2.5 text-xs text-[var(--riven-danger)] flex items-center justify-between gap-2">
          <span>{sessionError || error}</span>
          <button
            type="button"
            onClick={() => {
              setError('');
              clearNotices();
            }}
            className="underline cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {(actionMessage || sessionNotice || audioState.warning) && (
        <div className="rounded-xl border border-[var(--riven-border)] bg-[var(--riven-bg-subtle)] px-4 py-2.5 text-xs text-[var(--riven-text-primary)] flex items-center justify-between gap-2">
          <span>{sessionNotice || audioState.warning || actionMessage}</span>
          <button
            type="button"
            onClick={() => {
              setActionMessage('');
              clearNotices();
            }}
            className="underline text-[var(--riven-text-muted)] cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Room Header */}
      <Surface padding="none" className="overflow-hidden">
        {room.coverImageUrl && (
          <div className="h-36 sm:h-44 w-full bg-[var(--riven-bg-subtle)] overflow-hidden">
            <img
              src={room.coverImageUrl}
              alt={room.title}
              referrerPolicy="no-referrer"
              className="size-full object-cover"
            />
          </div>
        )}
        <div className="p-5 sm:p-6 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--riven-text-muted)]">
            <span className="inline-flex items-center gap-1.5">
              <VisibilityIcon className="size-3.5" />
              <span className="capitalize">
                {room.visibility === 'community' && room.communityName
                  ? room.communityName
                  : `${room.visibility} room`}
              </span>
              <span>·</span>
              <span>{room.category}</span>
              <span>·</span>
              <span className="capitalize">{room.status}</span>
            </span>
            <span className="tabular-nums">
              {joinedParticipants.length}/{room.participantLimit} participants · Audio room
            </span>
          </div>

          <h1 className="text-xl sm:text-2xl font-semibold text-[var(--riven-text-primary)]">
            {room.title}
          </h1>
          {room.description && (
            <p className="text-sm text-[var(--riven-text-secondary)] leading-relaxed">
              {room.description}
            </p>
          )}

          <div className="pt-3 border-t border-[var(--riven-border)] flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <Avatar name={detail.hostSummary.displayName} src={detail.hostSummary.avatarUrl} size="sm" />
              <div className="text-xs">
                <span className="block font-medium text-[var(--riven-text-primary)]">
                  {detail.hostSummary.displayName}
                </span>
                <span className="block text-[var(--riven-text-muted)]">
                  Host · @{detail.hostSummary.username}
                </span>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {room.status === 'live' && !isJoinedHere && (
                <Button
                  variant="primary"
                  loading={isJoining}
                  leftIcon={<Radio className="size-4" />}
                  onClick={() => void joinRoom(room.id)}
                >
                  Join audio room
                </Button>
              )}
              {room.status === 'scheduled' && canManage && (
                <Button
                  variant="primary"
                  loading={busy}
                  leftIcon={<Play className="size-4" />}
                  onClick={() => {
                    setBusy(true);
                    void startLiveRoomApi(room.id)
                      .then(() => loadDetail())
                      .then(() => joinRoom(room.id))
                      .finally(() => setBusy(false));
                  }}
                >
                  Start live now
                </Button>
              )}
              {canManage && room.status !== 'ended' && room.status !== 'cancelled' && (
                <Button
                  variant="secondary"
                  size="sm"
                  leftIcon={<Shield className="size-3.5" />}
                  onClick={() => {
                    setDrawerTab(pendingRequests.length > 0 ? 'requests' : 'invites');
                    setDrawerOpen(true);
                  }}
                >
                  Manage{pendingRequests.length > 0 ? ` (${pendingRequests.length})` : ''}
                </Button>
              )}
              {room.hostUid !== user?.uid && (
                <Button
                  variant="ghost"
                  size="sm"
                  leftIcon={<Flag className="size-3.5" />}
                  onClick={() => setReportTarget({ uid: room.hostUid, label: room.title })}
                >
                  Report
                </Button>
              )}
            </div>
          </div>
        </div>
      </Surface>

      {/* Scheduled Banner */}
      {room.status === 'scheduled' && (
        <Surface subtle className="flex items-center gap-3 text-sm text-[var(--riven-text-secondary)]">
          <Calendar className="size-5 text-[var(--riven-accent)] shrink-0" />
          <div>
            <p className="font-medium text-[var(--riven-text-primary)]">
              This room is scheduled
            </p>
            <p className="text-xs text-[var(--riven-text-muted)]">
              {typeof room.scheduledAt === 'string'
                ? new Date(room.scheduledAt).toLocaleString()
                : 'Waiting for host to start'}
            </p>
          </div>
        </Surface>
      )}

      {/* Ended Banner */}
      {(room.status === 'ended' || room.status === 'cancelled') && (
        <Surface subtle className="space-y-2 text-center py-8">
          <h2 className="text-base font-semibold text-[var(--riven-text-primary)]">
            {room.status === 'cancelled' ? 'Session cancelled' : 'Session ended'}
          </h2>
          <p className="text-sm text-[var(--riven-text-muted)]">
            {room.endedReason || 'This live audio room is now closed.'}
          </p>
          <div className="pt-2">
            <Button variant="secondary" onClick={() => navigate('/rooms')}>
              Browse other rooms
            </Button>
          </div>
        </Surface>
      )}

      {/* Speaker Stage */}
      {room.status === 'live' && (
        <Surface className="space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-[var(--riven-text-primary)]">
              Speakers on stage ({stageParticipants.length})
            </h2>
            <span className="text-xs text-[var(--riven-text-muted)]">
              {room.speakingPolicy === 'request'
                ? 'Request to speak'
                : room.speakingPolicy === 'invited_only'
                ? 'Invited speakers only'
                : 'Open to community members'}
            </span>
          </div>

          {stageParticipants.length === 0 ? (
            <p className="text-sm text-[var(--riven-text-muted)] py-4">
              Join the room to start the conversation on stage.
            </p>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-4">
              {stageParticipants.map((p) => {
                const speakingNow =
                  (p.uid === user?.uid ? audioState.isLocalSpeaking : p.isSpeaking) ||
                  audioState.activeSpeakerUids.includes(p.uid);
                const muted = p.uid === user?.uid && isJoinedHere ? audioState.audioMuted : p.audioMuted;
                return (
                  <button
                    key={p.uid}
                    type="button"
                    onClick={() => p.uid !== user?.uid && setSelectedParticipant(p)}
                    className="flex flex-col items-center gap-2 p-3 rounded-2xl border border-transparent hover:border-[var(--riven-border)] hover:bg-[var(--riven-bg-subtle)]/50 transition-colors cursor-pointer relative"
                  >
                    <div className="relative">
                      <div
                        className={`rounded-full p-1 transition-all ${
                          speakingNow && !muted
                            ? 'ring-2 ring-[var(--riven-accent)] ring-offset-2 ring-offset-[var(--riven-bg-surface)]'
                            : ''
                        }`}
                      >
                        <Avatar name={p.displayName} src={p.avatarUrl} size="lg" />
                      </div>
                      {p.uid !== user?.uid && (
                        <PresenceDot
                          status={presenceMap[p.uid]?.status ?? 'offline'}
                          className="absolute top-0.5 right-0.5"
                        />
                      )}
                      <span
                        className={`size-6 rounded-full border-2 border-[var(--riven-bg-surface)] flex items-center justify-center absolute -bottom-0.5 -right-0.5 ${
                          muted
                            ? 'bg-[var(--riven-bg-subtle)] text-[var(--riven-text-muted)]'
                            : 'bg-[var(--riven-accent)] text-white'
                        }`}
                      >
                        {muted ? <MicOff className="size-3" /> : <Mic className="size-3" />}
                      </span>
                    </div>
                    <div className="text-center min-w-0 w-full">
                      <p className="text-xs font-semibold text-[var(--riven-text-primary)] truncate">
                        {p.displayName}
                        {p.uid === user?.uid ? ' (You)' : ''}
                      </p>
                      <p className="text-[11px] text-[var(--riven-text-muted)] truncate">
                        {roleLabel(p.role)}
                      </p>
                    </div>
                    {p.uid !== user?.uid && (
                      <MoreVertical className="size-3.5 text-[var(--riven-text-muted)] absolute top-2 right-2 opacity-60" />
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </Surface>
      )}

      {/* Listeners */}
      {room.status === 'live' && (
        <Surface className="space-y-4">
          <h2 className="text-sm font-semibold text-[var(--riven-text-primary)] tabular-nums">
            Listeners ({listenerParticipants.length})
          </h2>
          {listenerParticipants.length === 0 ? (
            <p className="text-xs text-[var(--riven-text-muted)]">No listeners right now.</p>
          ) : (
            <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-6 gap-3">
              {listenerParticipants.map((p) => (
                <button
                  key={p.uid}
                  type="button"
                  onClick={() => p.uid !== user?.uid && setSelectedParticipant(p)}
                  className="flex flex-col items-center gap-1.5 p-2 rounded-xl hover:bg-[var(--riven-bg-subtle)] transition-colors cursor-pointer relative"
                >
                  <div className="relative">
                    <Avatar name={p.displayName} src={p.avatarUrl} size="md" />
                    {p.uid !== user?.uid && (
                      <PresenceDot
                        status={presenceMap[p.uid]?.status ?? 'offline'}
                        className="absolute -bottom-0.5 -right-0.5"
                      />
                    )}
                    {p.handRaised && (
                      <span className="size-5 rounded-full bg-[var(--riven-accent)] text-white flex items-center justify-center absolute -top-1 -right-1 border-2 border-[var(--riven-bg-surface)]">
                        <Hand className="size-2.5" />
                      </span>
                    )}
                  </div>
                  <span className="text-[11px] text-[var(--riven-text-secondary)] truncate w-full text-center">
                    {p.displayName}
                  </span>
                </button>
              ))}
            </div>
          )}
        </Surface>
      )}

      {/* Sticky Bottom Controls when joined */}
      {isJoinedHere && room.status === 'live' && (
        <div className="fixed bottom-[calc(4.5rem+env(safe-area-inset-bottom,0px))] lg:bottom-4 left-3 right-3 lg:left-[calc(260px+2rem)] lg:right-8 z-30">
          <div className="max-w-3xl mx-auto rounded-2xl border border-[var(--riven-border-strong)] bg-[var(--riven-bg-surface)]/95 backdrop-blur-md shadow-[var(--riven-shadow-md)] px-4 py-3 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              {canSpeak ? (
                <Button
                  variant={audioState.audioMuted ? 'secondary' : 'primary'}
                  leftIcon={audioState.audioMuted ? <MicOff className="size-4" /> : <Mic className="size-4" />}
                  onClick={() => void toggleMute()}
                  className="min-h-[44px]"
                >
                  {audioState.audioMuted ? 'Unmute' : 'Mute'}
                </Button>
              ) : room.speakingPolicy !== 'invited_only' ? (
                <Button
                  variant={myPendingRequest ? 'secondary' : 'primary'}
                  leftIcon={<Hand className="size-4" />}
                  onClick={() => {
                    if (myPendingRequest) {
                      void cancelSpeakingRequestApi(room.id).then(() => loadDetail());
                    } else {
                      void raiseHandApi(room.id).then(() => loadDetail());
                    }
                  }}
                  className="min-h-[44px]"
                >
                  {myPendingRequest ? 'Lower hand' : 'Raise hand'}
                </Button>
              ) : (
                <span className="text-xs text-[var(--riven-text-muted)] px-2">Listening mode</span>
              )}

              {myRole === 'speaker' && (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    void leaveSpeakerStageApi(room.id).then(() => loadDetail());
                  }}
                >
                  Leave stage
                </Button>
              )}
            </div>

            <div className="flex items-center gap-2">
              <LiveReactionPicker
                scope="live_room"
                targetId={room.id}
                disabled={!reactionSettings.enabled}
                cooldownMs={reactionSettings.cooldownMs}
                surface="light"
                placement="top"
                onError={(msg) => setActionMessage(msg)}
              />
              {canManage && (
                <Button
                  variant="secondary"
                  size="sm"
                  leftIcon={<UserPlus className="size-3.5" />}
                  onClick={() => {
                    setDrawerTab(pendingRequests.length > 0 ? 'requests' : 'invites');
                    setDrawerOpen(true);
                  }}
                  className="hidden sm:inline-flex"
                >
                  {pendingRequests.length > 0 ? `Requests (${pendingRequests.length})` : 'Invite'}
                </Button>
              )}
              <Button
                variant="danger"
                leftIcon={<PhoneOff className="size-4" />}
                onClick={() => void leaveRoom()}
                className="min-h-[44px]"
              >
                Leave
              </Button>
            </div>
          </div>
          <LiveReactionsOverlay
            scope="live_room"
            targetId={room.id}
            className="fixed bottom-28 right-4 sm:right-8 w-48 h-64 z-20"
          />
        </div>
      )}

      {/* Participant Action Dialog */}
      <Dialog
        open={Boolean(selectedParticipant)}
        onClose={() => setSelectedParticipant(null)}
        title={selectedParticipant?.displayName ?? ''}
        description={
          selectedParticipant
            ? `@${selectedParticipant.username} · ${roleLabel(selectedParticipant.role)}`
            : ''
        }
      >
        {selectedParticipant && (
          <div className="space-y-2">
            {canManage && selectedParticipant.role !== 'host' && (
              <>
                {selectedParticipant.role === 'listener' && (
                  <Button
                    variant="primary"
                    className="w-full justify-start"
                    leftIcon={<Mic className="size-4" />}
                    onClick={() => {
                      void updateLiveRoomRoleApi(room.id, selectedParticipant.uid, 'speaker')
                        .then(() => {
                          setSelectedParticipant(null);
                          return loadDetail();
                        });
                    }}
                  >
                    Invite to speak
                  </Button>
                )}
                {selectedParticipant.role === 'speaker' && (
                  <Button
                    variant="secondary"
                    className="w-full justify-start"
                    leftIcon={<VolumeX className="size-4" />}
                    onClick={() => {
                      void moderateParticipantApi(room.id, selectedParticipant.uid, 'revoke_speaker')
                        .then(() => {
                          setSelectedParticipant(null);
                          return loadDetail();
                        });
                    }}
                  >
                    Move back to listeners
                  </Button>
                )}
                {(myRole === 'host' || myRole === 'co_host') &&
                  selectedParticipant.role !== 'co_host' && (
                    <Button
                      variant="secondary"
                      className="w-full justify-start"
                      leftIcon={<Shield className="size-4" />}
                      onClick={() => {
                        void updateLiveRoomRoleApi(room.id, selectedParticipant.uid, 'co_host')
                          .then(() => {
                            setSelectedParticipant(null);
                            return loadDetail();
                          });
                      }}
                    >
                      Promote to co-host
                    </Button>
                  )}
                {(myRole === 'host' || myRole === 'co_host') &&
                  selectedParticipant.role !== 'moderator' && (
                    <Button
                      variant="secondary"
                      className="w-full justify-start"
                      leftIcon={<Shield className="size-4" />}
                      onClick={() => {
                        void updateLiveRoomRoleApi(room.id, selectedParticipant.uid, 'moderator')
                          .then(() => {
                            setSelectedParticipant(null);
                            return loadDetail();
                          });
                      }}
                    >
                      Promote to moderator
                    </Button>
                  )}
                {!selectedParticipant.audioMuted && (
                  <Button
                    variant="secondary"
                    className="w-full justify-start"
                    leftIcon={<MicOff className="size-4" />}
                    onClick={() => {
                      void moderateParticipantApi(room.id, selectedParticipant.uid, 'mute')
                        .then(() => {
                          setSelectedParticipant(null);
                          return loadDetail();
                        });
                    }}
                  >
                    Mute microphone
                  </Button>
                )}
                <Button
                  variant="danger"
                  className="w-full justify-start"
                  leftIcon={<UserMinus className="size-4" />}
                  onClick={() => {
                    void moderateParticipantApi(room.id, selectedParticipant.uid, 'remove')
                      .then(() => {
                        setSelectedParticipant(null);
                        return loadDetail();
                      });
                  }}
                >
                  Remove from room
                </Button>
              </>
            )}

            <div className="pt-2 border-t border-[var(--riven-border)] space-y-2">
              <Button
                variant="ghost"
                className="w-full justify-start"
                leftIcon={<Flag className="size-4" />}
                onClick={() => {
                  const target = selectedParticipant;
                  setSelectedParticipant(null);
                  setReportTarget({ uid: target.uid, label: target.displayName });
                }}
              >
                Report {selectedParticipant.displayName}
              </Button>
              <Button
                variant="ghost"
                className="w-full justify-start text-[var(--riven-danger)]"
                onClick={() => {
                  if (!user) return;
                  const target = selectedParticipant;
                  setSelectedParticipant(null);
                  void blockUserAccount(user.uid, target.uid, 'Blocked from Live Room').then(() => {
                    setActionMessage(`Blocked ${target.displayName}.`);
                  });
                }}
              >
                Block {selectedParticipant.displayName}
              </Button>
            </div>
          </div>
        )}
      </Dialog>

      {/* Manager Drawer Dialog */}
      <Dialog
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        title="Manage Room"
        size="lg"
      >
        <div className="space-y-4">
          <div className="flex items-center gap-1 border-b border-[var(--riven-border)] pb-2 overflow-x-auto">
            {(
              [
                { id: 'requests', label: `Raise Hand (${pendingRequests.length})` },
                { id: 'invites', label: 'Invitations' },
                { id: 'reactions', label: 'Reactions' },
                { id: 'logs', label: 'Audit Log' },
              ] as const
            ).map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setDrawerTab(t.id)}
                className={`min-h-[36px] px-3 rounded-lg text-xs font-medium cursor-pointer whitespace-nowrap ${
                  drawerTab === t.id
                    ? 'bg-[var(--riven-accent-soft)] text-[var(--riven-accent)]'
                    : 'text-[var(--riven-text-secondary)] hover:bg-[var(--riven-bg-subtle)]'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          {drawerTab === 'requests' && (
            <div className="space-y-2">
              {pendingRequests.length === 0 ? (
                <p className="text-xs text-[var(--riven-text-muted)] py-4 text-center">
                  No pending speaking requests.
                </p>
              ) : (
                pendingRequests.map((req) => (
                  <div
                    key={req.uid}
                    className="flex items-center justify-between gap-3 rounded-xl border border-[var(--riven-border)] p-3"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <Avatar name={req.displayName} src={req.avatarUrl} size="sm" />
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-[var(--riven-text-primary)] truncate">
                          {req.displayName}
                        </p>
                        <p className="text-[11px] text-[var(--riven-text-muted)] truncate">
                          @{req.username}
                          {req.note ? ` · "${req.note}"` : ''}
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() =>
                          void reviewSpeakingRequestApi(room.id, req.uid, 'reject').then(() => loadDetail())
                        }
                      >
                        Decline
                      </Button>
                      <Button
                        variant="primary"
                        size="sm"
                        onClick={() =>
                          void reviewSpeakingRequestApi(room.id, req.uid, 'approve').then(() => loadDetail())
                        }
                      >
                        Approve
                      </Button>
                    </div>
                  </div>
                ))
              )}
            </div>
          )}

          {drawerTab === 'invites' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--riven-border)] bg-[var(--riven-bg-subtle)] p-3">
                <div>
                  <p className="text-xs font-semibold text-[var(--riven-text-primary)]">
                    Shareable invite link
                  </p>
                  <p className="text-[11px] text-[var(--riven-text-muted)]">
                    Expires in 24 hours · up to 20 uses · revocable anytime
                  </p>
                </div>
                <Button
                  variant="secondary"
                  size="sm"
                  loading={busy}
                  leftIcon={<Link2 className="size-3.5" />}
                  onClick={() => void handleCreateShareLink()}
                >
                  Generate link
                </Button>
              </div>
              {generatedShareUrl && (
                <div className="flex items-center gap-2 rounded-xl border border-[var(--riven-border)] p-2.5 text-xs">
                  <span className="truncate flex-1 font-mono text-[11px]">{generatedShareUrl}</span>
                  <Button
                    variant="ghost"
                    size="sm"
                    leftIcon={<Copy className="size-3.5" />}
                    onClick={() => {
                      void navigator.clipboard?.writeText(generatedShareUrl).catch(() => undefined);
                      setActionMessage('Copied invite link.');
                    }}
                  >
                    Copy
                  </Button>
                </div>
              )}

              <div>
                <div className="relative">
                  <Search className="size-4 text-[var(--riven-text-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={inviteSearch}
                    onChange={(e) => setInviteSearch(e.target.value)}
                    placeholder="Invite a user by name or @username"
                    className="w-full min-h-[40px] rounded-xl border border-[var(--riven-border)] bg-[var(--riven-bg-canvas)] pl-9 pr-3 text-sm"
                  />
                </div>
                {inviteResults.length > 0 && (
                  <div className="mt-2 rounded-xl border border-[var(--riven-border)] divide-y divide-[var(--riven-border)]">
                    {inviteResults.slice(0, 4).map((p) => (
                      <div key={p.uid} className="flex items-center justify-between gap-2 px-3 py-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <Avatar name={p.displayName} src={p.avatarUrl} size="sm" />
                          <span className="text-xs truncate">{p.displayName}</span>
                        </div>
                        <Button
                          variant="primary"
                          size="sm"
                          onClick={() => {
                            void createLiveRoomInvitationsApi(room.id, { targetUids: [p.uid] }).then(() => {
                              setInviteSearch('');
                              setInviteResults([]);
                              setActionMessage(`Invited ${p.displayName}.`);
                              return loadDetail();
                            });
                          }}
                        >
                          Invite
                        </Button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="space-y-1.5">
                {detail.invitations.map((inv) => (
                  <div
                    key={inv.id}
                    className="flex items-center justify-between gap-2 rounded-xl border border-[var(--riven-border)] px-3 py-2 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="font-medium text-[var(--riven-text-primary)] truncate">
                        {inv.inviteeUid ? `Direct invite (${inv.suggestedRole})` : `Share link (${inv.usageCount}/${inv.maxUses} used)`}
                      </p>
                      <p className="text-[11px] text-[var(--riven-text-muted)] capitalize">
                        Status: {inv.status}
                      </p>
                    </div>
                    {inv.status === 'pending' && (
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() =>
                          void revokeLiveRoomInvitationApi(room.id, inv.id).then(() => loadDetail())
                        }
                      >
                        Revoke
                      </Button>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {drawerTab === 'reactions' && (
            <div className="space-y-4 py-1">
              <div className="flex items-center justify-between gap-3 rounded-xl border border-[var(--riven-border)] bg-[var(--riven-bg-subtle)] p-3.5">
                <div>
                  <p className="text-xs font-semibold text-[var(--riven-text-primary)]">
                    Allow live reactions
                  </p>
                  <p className="text-[11px] text-[var(--riven-text-muted)]">
                    Let listeners and speakers send temporary animated emoji bursts.
                  </p>
                </div>
                <input
                  type="checkbox"
                  checked={reactionSettings.enabled}
                  disabled={reactionSaving}
                  onChange={(e) => {
                    const nextEnabled = e.target.checked;
                    setReactionSaving(true);
                    void realtimeManager
                      .updateRoomReactionSettings(room.id, { enabled: nextEnabled })
                      .then((updated) => {
                        setReactionSettings(updated);
                        setActionMessage(
                          updated.enabled
                            ? 'Live reactions enabled.'
                            : 'Live reactions turned off.'
                        );
                      })
                      .catch((err) =>
                        setActionMessage(
                          err instanceof Error ? err.message : 'Unable to update reaction settings.'
                        )
                      )
                      .finally(() => setReactionSaving(false));
                  }}
                  aria-label="Allow live reactions"
                  className="size-4 accent-[var(--riven-accent)] cursor-pointer"
                />
              </div>

              <div className="space-y-1.5 rounded-xl border border-[var(--riven-border)] p-3.5">
                <label
                  htmlFor="room-reaction-cooldown"
                  className="text-xs font-semibold text-[var(--riven-text-primary)] block"
                >
                  Cooldown between reactions
                </label>
                <p className="text-[11px] text-[var(--riven-text-muted)]">
                  Helps keep large rooms calm and prevents reaction flooding.
                </p>
                <select
                  id="room-reaction-cooldown"
                  value={reactionSettings.cooldownMs}
                  disabled={reactionSaving || !reactionSettings.enabled}
                  onChange={(e) => {
                    const nextMs = Number(e.target.value);
                    setReactionSaving(true);
                    void realtimeManager
                      .updateRoomReactionSettings(room.id, { cooldownMs: nextMs })
                      .then((updated) => {
                        setReactionSettings(updated);
                        setActionMessage(`Reaction cooldown set to ${Math.round(updated.cooldownMs / 1000)}s.`);
                      })
                      .catch((err) =>
                        setActionMessage(
                          err instanceof Error ? err.message : 'Unable to update cooldown.'
                        )
                      )
                      .finally(() => setReactionSaving(false));
                  }}
                  className="mt-1 w-full min-h-[38px] rounded-lg border border-[var(--riven-border)] bg-[var(--riven-bg-canvas)] px-3 text-xs text-[var(--riven-text-primary)] disabled:opacity-50"
                >
                  <option value={1000}>1 second (fast)</option>
                  <option value={1500}>1.5 seconds (default)</option>
                  <option value={3000}>3 seconds (moderate)</option>
                  <option value={5000}>5 seconds (calm)</option>
                  <option value={10000}>10 seconds (strict)</option>
                </select>
              </div>
            </div>
          )}

          {drawerTab === 'logs' && (
            <div className="space-y-2 max-h-72 overflow-y-auto">
              {detail.moderationLogs.length === 0 ? (
                <p className="text-xs text-[var(--riven-text-muted)] py-4 text-center">
                  No moderation actions recorded yet.
                </p>
              ) : (
                detail.moderationLogs.map((log) => (
                  <div
                    key={log.id}
                    className="rounded-xl border border-[var(--riven-border)] px-3 py-2 text-xs space-y-0.5"
                  >
                    <p className="font-medium text-[var(--riven-text-primary)] capitalize">
                      {log.action.replace(/_/g, ' ')}
                    </p>
                    <p className="text-[var(--riven-text-muted)]">{log.detail}</p>
                  </div>
                ))
              )}
            </div>
          )}
        </div>
      </Dialog>

      {/* Edit Room Dialog */}
      <Dialog
        open={editOpen}
        onClose={() => setEditOpen(false)}
        title="Edit room details"
        footer={
          <>
            <Button variant="ghost" onClick={() => setEditOpen(false)}>
              Cancel
            </Button>
            <Button variant="primary" loading={busy} onClick={() => void handleSaveEdit()}>
              Save changes
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <input
            type="text"
            value={editTitle}
            onChange={(e) => setEditTitle(e.target.value)}
            maxLength={90}
            className="w-full min-h-[42px] rounded-xl border border-[var(--riven-border)] bg-[var(--riven-bg-canvas)] px-3 text-sm"
          />
          <textarea
            value={editDesc}
            onChange={(e) => setEditDesc(e.target.value)}
            maxLength={500}
            rows={3}
            className="w-full rounded-xl border border-[var(--riven-border)] bg-[var(--riven-bg-canvas)] px-3 py-2 text-sm resize-none"
          />
        </div>
      </Dialog>

      {/* Report Dialog */}
      <Dialog
        open={Boolean(reportTarget)}
        onClose={() => setReportTarget(null)}
        title={`Report ${reportTarget?.label ?? ''}`}
        footer={
          <>
            <Button variant="ghost" onClick={() => setReportTarget(null)}>
              Cancel
            </Button>
            <Button variant="danger" loading={busy} onClick={() => void handleReportSubmit()}>
              Submit report
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <select
            value={reportReason}
            onChange={(e) => setReportReason(e.target.value)}
            className="w-full min-h-[42px] rounded-xl border border-[var(--riven-border)] bg-[var(--riven-bg-canvas)] px-3 text-sm"
          >
            <option>Harassment or disruption</option>
            <option>Spam or scam</option>
            <option>Hate speech or abuse</option>
            <option>Inappropriate content</option>
            <option>Impersonation</option>
          </select>
          <textarea
            value={reportNote}
            onChange={(e) => setReportNote(e.target.value)}
            maxLength={500}
            rows={3}
            placeholder="Optional context for reviewers..."
            className="w-full rounded-xl border border-[var(--riven-border)] bg-[var(--riven-bg-canvas)] px-3 py-2 text-sm resize-none"
          />
        </div>
      </Dialog>
    </div>
  );
}
