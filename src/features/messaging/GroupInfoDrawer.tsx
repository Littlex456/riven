import { useEffect, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  Archive,
  Ban,
  Bell,
  BellOff,
  Check,
  Copy,
  Crown,
  Flag,
  ImagePlus,
  Link2,
  LogOut,
  Megaphone,
  Palette,
  Phone,
  Pin,
  Plus,
  ShieldCheck,
  Timer,
  Trash2,
  User as UserIcon,
  UserMinus,
  UserPlus,
  Video,
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { Avatar } from '../../components/ui/Avatar';
import { Button } from '../../components/ui/Button';
import { Dialog } from '../../components/ui/Dialog';
import { Input } from '../../components/ui/Input';
import { Toggle } from '../../components/ui/Toggle';
import {
  DISAPPEARING_DURATION_OPTIONS,
  groupUpdateSchema,
} from '../../lib/validation/primitives';
import type { PeerPresenceInfo } from '../../services/realtimeService';
import { blockUserAccount, createInvitationLink, submitAbuseReport } from '../../services/discoveryService';
import { uploadAvatarFile } from '../../services/identityService';
import {
  addGroupMember,
  deleteGroupConversation,
  fetchCachedPublicUser,
  leaveGroupConversation,
  postGroupAnnouncement,
  removeGroupMember,
  resolvePublicUserByIdentifier,
  setGroupMemberRole,
  transferGroupOwnership,
  updateConversationInboxFlags,
  updateDisappearingDuration,
  updateGroupDetails,
} from '../../services/messagingService';
import { reconcileDeletedMessageMemory } from '../../services/memoryService';
import type {
  Conversation,
  ConversationMember,
  InboxNotificationPreference,
  PublicUser,
  UserInboxState,
} from '../../types/domain';
import { getPresenceLabel, PresenceDot } from './PresenceBadge';
import { useCalls } from '../calls';

export function ConversationInfoDialog({
  open,
  onClose,
  conversation,
  callerUid,
  callerName,
  callerMembership,
  inboxState,
  peerUser,
  groupMembers,
  presenceMap,
  onConversationRemoved,
  onOpenAtmosphere,
}: {
  open: boolean;
  onClose: () => void;
  conversation: Conversation;
  callerUid: string;
  callerName: string;
  callerMembership: ConversationMember;
  inboxState: UserInboxState | null;
  peerUser: PublicUser | null;
  groupMembers: ConversationMember[];
  presenceMap: Record<string, PeerPresenceInfo>;
  onConversationRemoved: () => void;
  onOpenAtmosphere?: () => void;
}) {
  const navigate = useNavigate();
  const { openCallPreview, capabilities } = useCalls();
  const isGroup = conversation.type === 'group';
  const isOwner = callerMembership.role === 'owner';
  const isAdminOrOwner = callerMembership.role === 'owner' || callerMembership.role === 'admin';
  const canInvite = isGroup && (isAdminOrOwner || !conversation.onlyAdminsCanInvite);

  const [memberProfiles, setMemberProfiles] = useState<Record<string, PublicUser | null>>({});
  const [title, setTitle] = useState(conversation.title);
  const [description, setDescription] = useState(conversation.description);
  const [photoURL, setPhotoURL] = useState(conversation.photoURL);
  const [onlyAdminsPost, setOnlyAdminsPost] = useState(conversation.onlyAdminsCanPost);
  const [onlyAdminsInvite, setOnlyAdminsInvite] = useState(conversation.onlyAdminsCanInvite);
  const [announcementDraft, setAnnouncementDraft] = useState(conversation.announcement);

  const [addMemberInput, setAddMemberInput] = useState('');
  const [inviteShareUrl, setInviteShareUrl] = useState<string | null>(null);
  const [copiedInvite, setCopiedInvite] = useState(false);

  const [reportReason, setReportReason] = useState('Harassment or unwanted contact');
  const [reportNotes, setReportNotes] = useState('');
  const [reportOpen, setReportOpen] = useState(false);

  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setTitle(conversation.title);
    setDescription(conversation.description);
    setPhotoURL(conversation.photoURL);
    setOnlyAdminsPost(conversation.onlyAdminsCanPost);
    setOnlyAdminsInvite(conversation.onlyAdminsCanInvite);
    setAnnouncementDraft(conversation.announcement);
    setFeedback(null);
    setError(null);
    setInviteShareUrl(null);
  }, [conversation]);

  useEffect(() => {
    if (!open || !isGroup || groupMembers.length === 0) return;
    let active = true;
    void Promise.all(
      groupMembers.map(async (m) => {
        const prof = await fetchCachedPublicUser(m.userId);
        return [m.userId, prof] as const;
      })
    ).then((entries) => {
      if (!active) return;
      setMemberProfiles(Object.fromEntries(entries));
    });
    return () => {
      active = false;
    };
  }, [open, isGroup, groupMembers]);

  const handleGroupPhotoUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setError(null);
    try {
      const url = await uploadAvatarFile(callerUid, file);
      setPhotoURL(url);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to upload group avatar.');
    }
  };

  const handleSaveGroupSettings = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setFeedback(null);

    const parsed = groupUpdateSchema.safeParse({
      title,
      description,
      photoURL,
      onlyAdminsCanPost: onlyAdminsPost,
      onlyAdminsCanInvite: onlyAdminsInvite,
    });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? 'Review group details.');
      return;
    }

    setBusy(true);
    try {
      await updateGroupDetails({
        conversationId: conversation.id,
        title: parsed.data.title,
        description: parsed.data.description,
        photoURL: parsed.data.photoURL,
        onlyAdminsCanPost: parsed.data.onlyAdminsCanPost,
        onlyAdminsCanInvite: parsed.data.onlyAdminsCanInvite,
      });
      setFeedback('Group settings saved.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update group.');
    } finally {
      setBusy(false);
    }
  };

  const handlePostAnnouncement = async () => {
    setError(null);
    setFeedback(null);
    setBusy(true);
    try {
      await postGroupAnnouncement({
        conversationId: conversation.id,
        authorUid: callerUid,
        authorName: callerName,
        announcement: announcementDraft,
        activeMemberUids: groupMembers.map((m) => m.userId),
        groupTitle: conversation.title,
      });
      setFeedback(announcementDraft.trim() ? 'Announcement published.' : 'Announcement cleared.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update announcement.');
    } finally {
      setBusy(false);
    }
  };

  const handleAddMember = async (e: FormEvent) => {
    e.preventDefault();
    if (!addMemberInput.trim()) return;
    setError(null);
    setFeedback(null);
    setBusy(true);
    try {
      const target = await resolvePublicUserByIdentifier(addMemberInput);
      if (!target) {
        setError('No active user found for that @username or RVN- ID.');
        return;
      }
      await addGroupMember({
        conversationId: conversation.id,
        groupTitle: conversation.title,
        actorUid: callerUid,
        actorName: callerName,
        targetUid: target.uid,
        targetName: target.displayName || target.username,
      });
      setAddMemberInput('');
      setFeedback(`${target.displayName} added to the group.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to add member.');
    } finally {
      setBusy(false);
    }
  };

  const handleCreateGroupInvite = async () => {
    setError(null);
    setBusy(true);
    try {
      const res = await createInvitationLink({
        creatorUid: callerUid,
        type: 'group',
        targetId: conversation.id,
        targetLabel: conversation.title,
        maxUses: 25,
        expiresInHours: 168,
      });
      setInviteShareUrl(`${window.location.origin}${res.sharePath}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to create invite link.');
    } finally {
      setBusy(false);
    }
  };

  const handleBlockPeer = async () => {
    if (!peerUser) return;
    setError(null);
    setBusy(true);
    try {
      await blockUserAccount(callerUid, peerUser.uid, 'Blocked from conversation');
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to block user.');
    } finally {
      setBusy(false);
    }
  };

  const handleReportPeer = async (e: FormEvent) => {
    e.preventDefault();
    if (!peerUser) return;
    setError(null);
    setBusy(true);
    try {
      await submitAbuseReport({
        reporterUid: callerUid,
        reportedUid: peerUser.uid,
        reason: reportReason,
        explanation: reportNotes,
        referenceType: 'user',
        referenceId: peerUser.uid,
      });
      setReportOpen(false);
      setReportNotes('');
      setFeedback('Report submitted for moderation review.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to submit report.');
    } finally {
      setBusy(false);
    }
  };

  const peerPresence = peerUser ? presenceMap[peerUser.uid]?.status ?? 'offline' : 'offline';

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={isGroup ? conversation.title || 'Group info' : peerUser?.displayName || 'Conversation info'}
      description={
        isGroup
          ? `${conversation.memberCount} member${conversation.memberCount === 1 ? '' : 's'} · Role: ${callerMembership.role}`
          : peerUser
            ? `@${peerUser.username} · ${peerUser.publicId}`
            : undefined
      }
    >
      <div className="flex flex-col gap-5 max-h-[70vh] overflow-y-auto pr-1">
        {feedback && (
          <div
            role="status"
            className="p-3 rounded-[var(--riven-radius-md)] border border-[var(--riven-accent)]/40 bg-[var(--riven-accent-soft)] text-xs text-[var(--riven-text-primary)]"
          >
            {feedback}
          </div>
        )}
        {error && (
          <div
            role="alert"
            className="p-3 rounded-[var(--riven-radius-md)] border border-[var(--riven-danger)]/40 bg-[var(--riven-danger-soft)] text-xs text-[var(--riven-danger)]"
          >
            {error}
          </div>
        )}

        {/* Per-Conversation Inbox Controls (Pin / Mute / Archive / Notifications) */}
        <section className="flex flex-col gap-2">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--riven-text-muted)]">
            Conversation preferences
          </h3>
          <div className="grid grid-cols-3 gap-2">
            <Button
              type="button"
              variant={inboxState?.pinned ? 'primary' : 'secondary'}
              size="sm"
              leftIcon={<Pin className="size-3.5" />}
              onClick={() =>
                void updateConversationInboxFlags({
                  uid: callerUid,
                  conversationId: conversation.id,
                  current: inboxState,
                  patch: { pinned: !inboxState?.pinned },
                })
              }
            >
              {inboxState?.pinned ? 'Pinned' : 'Pin'}
            </Button>

            <Button
              type="button"
              variant={inboxState?.muted ? 'primary' : 'secondary'}
              size="sm"
              leftIcon={inboxState?.muted ? <BellOff className="size-3.5" /> : <Bell className="size-3.5" />}
              onClick={() =>
                void updateConversationInboxFlags({
                  uid: callerUid,
                  conversationId: conversation.id,
                  current: inboxState,
                  patch: {
                    muted: !inboxState?.muted,
                    notificationPreference: !inboxState?.muted ? 'muted' : 'all',
                  },
                })
              }
            >
              {inboxState?.muted ? 'Muted' : 'Mute'}
            </Button>

            <Button
              type="button"
              variant={inboxState?.archived ? 'primary' : 'secondary'}
              size="sm"
              leftIcon={<Archive className="size-3.5" />}
              onClick={() =>
                void updateConversationInboxFlags({
                  uid: callerUid,
                  conversationId: conversation.id,
                  current: inboxState,
                  patch: { archived: !inboxState?.archived },
                })
              }
            >
              {inboxState?.archived ? 'Archived' : 'Archive'}
            </Button>
          </div>

          <div className="flex items-center justify-between gap-2 pt-1">
            <label className="text-xs text-[var(--riven-text-secondary)]">Notifications</label>
            <select
              value={inboxState?.notificationPreference ?? 'all'}
              onChange={(e) =>
                void updateConversationInboxFlags({
                  uid: callerUid,
                  conversationId: conversation.id,
                  current: inboxState,
                  patch: {
                    notificationPreference: e.target.value as InboxNotificationPreference,
                    muted: e.target.value === 'muted',
                  },
                })
              }
              className="min-h-[36px] px-2.5 rounded-[var(--riven-radius-sm)] border border-[var(--riven-border)] bg-[var(--riven-bg-surface)] text-xs text-[var(--riven-text-primary)]"
            >
              <option value="all">All messages</option>
              <option value="mentions">Mentions only</option>
              <option value="muted">Muted</option>
            </select>
          </div>
          {onOpenAtmosphere && (
            <Button
              type="button"
              variant="secondary"
              size="sm"
              leftIcon={<Palette className="size-3.5" />}
              onClick={() => {
                onClose();
                onOpenAtmosphere();
              }}
              className="mt-1 justify-start"
            >
              Chat atmosphere &amp; background
            </Button>
          )}
        </section>

        {/* Disappearing Messages Setting */}
        {(!isGroup || isAdminOrOwner) && (
          <section className="pt-4 border-t border-[var(--riven-border)] flex flex-col gap-2">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <Timer className="size-3.5 text-[var(--riven-accent)]" />
                <label className="text-xs font-semibold uppercase tracking-wider text-[var(--riven-text-muted)]">
                  Disappearing messages
                </label>
              </div>
              <select
                value={conversation.disappearingDurationSec ?? ''}
                disabled={busy}
                onChange={(e) => {
                  const raw = e.target.value;
                  const nextVal = raw === '' ? null : Number(raw);
                  setBusy(true);
                  setError(null);
                  void updateDisappearingDuration({
                    conversationId: conversation.id,
                    durationSec: nextVal,
                    actorUid: callerUid,
                  })
                    .then(() => {
                      setFeedback(
                        nextVal
                          ? 'Disappearing timer updated for new messages.'
                          : 'Disappearing messages turned off.'
                      );
                    })
                    .catch((err: unknown) => {
                      setError(err instanceof Error ? err.message : 'Unable to update timer.');
                    })
                    .finally(() => setBusy(false));
                }}
                aria-label="Disappearing message duration"
                className="min-h-[36px] px-2.5 rounded-[var(--riven-radius-sm)] border border-[var(--riven-border)] bg-[var(--riven-bg-surface)] text-xs text-[var(--riven-text-primary)]"
              >
                {DISAPPEARING_DURATION_OPTIONS.map((opt) => (
                  <option key={opt.label} value={opt.seconds ?? ''}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
            <p className="text-[11px] text-[var(--riven-text-muted)] leading-relaxed">
              Applies to new messages sent after saving. Expired messages are hidden from thread view and search and cleared on sweep, including Conversation Memory review. Disappearing messages cannot prevent screenshots, photos of the screen, or manual copying.
            </p>
          </section>
        )}

        {/* Attachment Validation Notice */}
        <section className="pt-3 border-t border-[var(--riven-border)]">
          <p className="text-[11px] text-[var(--riven-text-muted)] leading-relaxed">
            Attachment safety: RIVEN checks MIME types, magic-byte file headers, and blocks executable signatures. No automated antivirus or malware scanner is currently integrated.
          </p>
        </section>

        {/* Direct Peer Info & Safety */}
        {!isGroup && peerUser && (
          <section className="pt-4 border-t border-[var(--riven-border)] flex flex-col gap-3">
            <div className="flex items-start gap-3">
              <div className="relative">
                <Avatar name={peerUser.displayName} src={peerUser.avatarUrl || undefined} size="lg" />
                <PresenceDot status={peerPresence} className="absolute bottom-0 right-0" />
              </div>
              <div className="min-w-0">
                <p className="text-sm font-semibold text-[var(--riven-text-primary)]">
                  {peerUser.displayName}
                </p>
                <p className="text-xs text-[var(--riven-text-muted)]">
                  {getPresenceLabel(peerPresence)}
                  {peerUser.location ? ` · ${peerUser.location}` : ''}
                </p>
                {peerUser.bio && (
                  <p className="mt-1.5 text-xs text-[var(--riven-text-secondary)]">{peerUser.bio}</p>
                )}
              </div>
            </div>

            {reportOpen ? (
              <form onSubmit={handleReportPeer} className="flex flex-col gap-2.5 pt-2">
                <Input
                  label="Reason"
                  value={reportReason}
                  onChange={(e) => setReportReason(e.target.value)}
                />
                <textarea
                  rows={2}
                  placeholder="Optional details for moderation..."
                  value={reportNotes}
                  onChange={(e) => setReportNotes(e.target.value)}
                  className="w-full px-3 py-2 rounded-[var(--riven-radius-md)] border border-[var(--riven-border)] bg-[var(--riven-bg-surface)] text-xs text-[var(--riven-text-primary)]"
                />
                <div className="flex gap-2">
                  <Button type="submit" variant="danger" size="sm" loading={busy}>
                    Submit report
                  </Button>
                  <Button type="button" variant="ghost" size="sm" onClick={() => setReportOpen(false)}>
                    Cancel
                  </Button>
                </div>
              </form>
            ) : (
              <div className="flex flex-wrap gap-2 pt-1">
                <Button
                  type="button"
                  variant="primary"
                  size="sm"
                  leftIcon={<UserIcon className="size-3.5" />}
                  onClick={() => {
                    onClose();
                    navigate(`/u/@${encodeURIComponent(peerUser.username)}`);
                  }}
                >
                  View profile
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  leftIcon={<Flag className="size-3.5" />}
                  onClick={() => setReportOpen(true)}
                >
                  Report user
                </Button>
                <Button
                  type="button"
                  variant="danger"
                  size="sm"
                  loading={busy}
                  leftIcon={<Ban className="size-3.5" />}
                  onClick={() => void handleBlockPeer()}
                >
                  Block user
                </Button>
              </div>
            )}
          </section>
        )}

        {/* Group Voice / Video Call Actions */}
        {isGroup && (
          <>
            <section className="pt-4 border-t border-[var(--riven-border)] flex flex-col gap-2.5">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--riven-text-muted)]">
                Group calls
              </h3>
              <div className="grid grid-cols-2 gap-2">
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  leftIcon={<Phone className="size-3.5" />}
                  onClick={() => {
                    onClose();
                    openCallPreview({
                      conversationId: conversation.id,
                      title: conversation.title || 'Group Call',
                      avatarUrl: conversation.photoURL || undefined,
                      conversationType: 'group',
                      callType: 'voice',
                    });
                  }}
                >
                  Voice call
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  leftIcon={<Video className="size-3.5" />}
                  onClick={() => {
                    onClose();
                    openCallPreview({
                      conversationId: conversation.id,
                      title: conversation.title || 'Group Call',
                      avatarUrl: conversation.photoURL || undefined,
                      conversationType: 'group',
                      callType: 'video',
                    });
                  }}
                >
                  Video call
                </Button>
              </div>
              {capabilities && !capabilities.sfuConfigured && (
                <p className="text-[11px] text-[var(--riven-text-muted)] leading-relaxed">
                  {capabilities.groupUnavailableReason}
                </p>
              )}
            </section>

            {isAdminOrOwner && (
              <form
                onSubmit={handleSaveGroupSettings}
                className="pt-4 border-t border-[var(--riven-border)] flex flex-col gap-3"
              >
                <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--riven-text-muted)]">
                  Group settings
                </h3>
                <div className="flex items-center gap-3">
                  <Avatar name={title || 'Group'} src={photoURL || undefined} size="md" />
                  <label className="inline-flex">
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp,image/gif"
                      onChange={handleGroupPhotoUpload}
                      className="sr-only"
                    />
                    <span className="inline-flex items-center gap-1.5 min-h-[34px] px-2.5 rounded-[var(--riven-radius-sm)] border border-[var(--riven-border)] bg-[var(--riven-bg-subtle)] text-xs font-medium cursor-pointer">
                      <ImagePlus className="size-3.5" />
                      <span>Change avatar</span>
                    </span>
                  </label>
                </div>

                <Input
                  label="Group name"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  maxLength={80}
                />

                <textarea
                  rows={2}
                  maxLength={400}
                  placeholder="Group description..."
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  className="w-full px-3 py-2 rounded-[var(--riven-radius-md)] border border-[var(--riven-border)] bg-[var(--riven-bg-surface)] text-xs text-[var(--riven-text-primary)]"
                />

                <div className="divide-y divide-[var(--riven-border)]">
                  <Toggle
                    checked={onlyAdminsPost}
                    onChange={setOnlyAdminsPost}
                    label="Only admins can send messages"
                    description="Restricts posting to owner & administrators."
                  />
                  <Toggle
                    checked={onlyAdminsInvite}
                    onChange={setOnlyAdminsInvite}
                    label="Only admins can invite"
                    description="Restricts group invite links to admins."
                  />
                </div>

                <div className="flex justify-end">
                  <Button type="submit" size="sm" loading={busy}>
                    Save settings
                  </Button>
                </div>
              </form>
            )}

            {/* Announcements */}
            {isAdminOrOwner && (
              <section className="pt-4 border-t border-[var(--riven-border)] flex flex-col gap-2">
                <div className="flex items-center gap-1.5">
                  <Megaphone className="size-3.5 text-[var(--riven-accent)]" />
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--riven-text-muted)]">
                    Group announcement
                  </h3>
                </div>
                <textarea
                  rows={2}
                  maxLength={500}
                  placeholder="Pin an announcement banner for all members..."
                  value={announcementDraft}
                  onChange={(e) => setAnnouncementDraft(e.target.value)}
                  className="w-full px-3 py-2 rounded-[var(--riven-radius-md)] border border-[var(--riven-border)] bg-[var(--riven-bg-surface)] text-xs text-[var(--riven-text-primary)]"
                />
                <div className="flex justify-end">
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    loading={busy}
                    onClick={() => void handlePostAnnouncement()}
                  >
                    {announcementDraft.trim() ? 'Publish announcement' : 'Clear announcement'}
                  </Button>
                </div>
              </section>
            )}

            {/* Invite Link */}
            {canInvite && (
              <section className="pt-4 border-t border-[var(--riven-border)] flex flex-col gap-2.5">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--riven-text-muted)]">
                    Group invitation
                  </h3>
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    loading={busy}
                    leftIcon={<Link2 className="size-3.5" />}
                    onClick={() => void handleCreateGroupInvite()}
                  >
                    Create invite link
                  </Button>
                </div>
                {inviteShareUrl && (
                  <div className="p-2.5 rounded-[var(--riven-radius-md)] border border-[var(--riven-border)] bg-[var(--riven-bg-subtle)] flex items-center gap-2">
                    <code className="flex-1 text-[11px] font-mono break-all text-[var(--riven-text-primary)]">
                      {inviteShareUrl}
                    </code>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => {
                        void navigator.clipboard?.writeText(inviteShareUrl);
                        setCopiedInvite(true);
                        window.setTimeout(() => setCopiedInvite(false), 1800);
                      }}
                    >
                      {copiedInvite ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
                    </Button>
                  </div>
                )}
              </section>
            )}

            {/* Member Management */}
            <section className="pt-4 border-t border-[var(--riven-border)] flex flex-col gap-3">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--riven-text-muted)]">
                Members ({groupMembers.length})
              </h3>

              {isAdminOrOwner && (
                <form onSubmit={handleAddMember} className="flex gap-2">
                  <div className="flex-1">
                    <Input
                      placeholder="Add @username or RVN- ID"
                      value={addMemberInput}
                      onChange={(e) => setAddMemberInput(e.target.value)}
                      leftAdornment={<UserPlus className="size-3.5" />}
                    />
                  </div>
                  <Button type="submit" size="sm" loading={busy} className="min-h-[42px]">
                    <Plus className="size-4" />
                  </Button>
                </form>
              )}

              <ul className="divide-y divide-[var(--riven-border)] rounded-[var(--riven-radius-md)] border border-[var(--riven-border)]">
                {groupMembers.map((m) => {
                  const prof = memberProfiles[m.userId];
                  const isSelf = m.userId === callerUid;
                  const status = presenceMap[m.userId]?.status ?? 'offline';
                  const canKick =
                    !isSelf &&
                    m.role !== 'owner' &&
                    (isOwner || (callerMembership.role === 'admin' && m.role === 'member'));

                  return (
                    <li key={m.id} className="px-3 py-2.5 flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div className="relative shrink-0">
                          <Avatar
                            name={prof?.displayName || m.userId}
                            src={prof?.avatarUrl || undefined}
                            size="sm"
                          />
                          {!isSelf && <PresenceDot status={status} className="absolute -bottom-0.5 -right-0.5 size-2" />}
                        </div>
                        <div className="min-w-0">
                          <button
                            type="button"
                            onClick={() => {
                              onClose();
                              navigate(
                                prof?.username
                                  ? `/u/@${encodeURIComponent(prof.username)}`
                                  : `/u/${encodeURIComponent(m.userId)}`
                              );
                            }}
                            className="text-xs font-semibold text-[var(--riven-text-primary)] hover:underline truncate cursor-pointer text-left block max-w-full"
                          >
                            {prof?.displayName || m.userId} {isSelf ? '(You)' : ''}
                          </button>
                          <p className="text-[11px] font-mono text-[var(--riven-text-muted)] truncate">
                            {prof ? `@${prof.username} · ` : ''}
                            {m.role}
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center gap-1 shrink-0">
                        {isOwner && !isSelf && (
                          <>
                            <button
                              type="button"
                              title={m.role === 'admin' ? 'Demote to member' : 'Promote to admin'}
                              onClick={() =>
                                void setGroupMemberRole({
                                  conversationId: conversation.id,
                                  targetUid: m.userId,
                                  role: m.role === 'admin' ? 'member' : 'admin',
                                })
                              }
                              className="p-1.5 rounded-[var(--riven-radius-sm)] text-[var(--riven-text-muted)] hover:bg-[var(--riven-bg-subtle)] hover:text-[var(--riven-accent)] cursor-pointer"
                            >
                              <ShieldCheck className="size-3.5" />
                            </button>
                            <button
                              type="button"
                              title="Transfer ownership"
                              onClick={() =>
                                void transferGroupOwnership({
                                  conversationId: conversation.id,
                                  currentOwnerUid: callerUid,
                                  currentOwnerName: callerName,
                                  newOwnerUid: m.userId,
                                  newOwnerName: prof?.displayName || m.userId,
                                })
                              }
                              className="p-1.5 rounded-[var(--riven-radius-sm)] text-[var(--riven-text-muted)] hover:bg-[var(--riven-bg-subtle)] hover:text-amber-500 cursor-pointer"
                            >
                              <Crown className="size-3.5" />
                            </button>
                          </>
                        )}
                        {canKick && (
                          <button
                            type="button"
                            title="Remove member"
                            onClick={() =>
                              void removeGroupMember({
                                conversationId: conversation.id,
                                actorUid: callerUid,
                                actorName: callerName,
                                targetUid: m.userId,
                                targetName: prof?.displayName || m.userId,
                              })
                            }
                            className="p-1.5 rounded-[var(--riven-radius-sm)] text-[var(--riven-text-muted)] hover:bg-[var(--riven-danger-soft)] hover:text-[var(--riven-danger)] cursor-pointer"
                          >
                            <UserMinus className="size-3.5" />
                          </button>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            </section>

            {/* Leave / Delete Group */}
            <section className="pt-4 border-t border-[var(--riven-border)] flex flex-wrap justify-between gap-2">
              {!isOwner ? (
                <Button
                  type="button"
                  variant="danger"
                  size="sm"
                  loading={busy}
                  leftIcon={<LogOut className="size-3.5" />}
                  onClick={() => {
                    setBusy(true);
                    void leaveGroupConversation({
                      conversationId: conversation.id,
                      uid: callerUid,
                      displayName: callerName,
                    })
                      .then(() => {
                        onClose();
                        onConversationRemoved();
                      })
                      .finally(() => setBusy(false));
                  }}
                >
                  Leave group
                </Button>
              ) : (
                <Button
                  type="button"
                  variant="danger"
                  size="sm"
                  loading={busy}
                  leftIcon={<Trash2 className="size-3.5" />}
                  onClick={() => {
                    setBusy(true);
                    void deleteGroupConversation(conversation.id)
                      .then(() => {
                        void reconcileDeletedMessageMemory({
                          conversationId: conversation.id,
                          messageIds: [],
                          conversationDeleted: true,
                        }).catch(() => undefined);
                        onClose();
                        onConversationRemoved();
                      })
                      .finally(() => setBusy(false));
                  }}
                >
                  Delete group
                </Button>
              )}
            </section>
          </>
        )}
      </div>
    </Dialog>
  );
}
