import { useState, type ChangeEvent, type FormEvent } from 'react';
import { ImagePlus, Plus, Search, UserPlus, Users, X } from 'lucide-react';
import { useFirebase } from '../../app/providers/FirebaseProvider';
import { Avatar } from '../../components/ui/Avatar';
import { Button } from '../../components/ui/Button';
import { Dialog } from '../../components/ui/Dialog';
import { Input } from '../../components/ui/Input';
import { groupCreateSchema, messageRequestCreateSchema } from '../../lib/validation/primitives';
import { preflightDirectMessage, sendFirstMessageRequest } from '../../services/discoveryService';
import { uploadAvatarFile } from '../../services/identityService';
import {
  createGroupConversation,
  openOrCreateDirectConversation,
  resolvePublicUserByIdentifier,
} from '../../services/messagingService';
import { dispatchNotification } from '../../services/notificationService';
import type { PublicUser } from '../../types/domain';

export function NewDirectChatDialog({
  open,
  onClose,
  callerUid,
  onOpenConversation,
}: {
  open: boolean;
  onClose: () => void;
  callerUid: string;
  onOpenConversation: (conversationId: string) => void;
}) {
  const { profile } = useFirebase();
  const [identifier, setIdentifier] = useState('');
  const [searching, setSearching] = useState(false);
  const [targetUser, setTargetUser] = useState<PublicUser | null>(null);
  const [routeMode, setRouteMode] = useState<'direct' | 'request' | null>(null);
  const [requestText, setRequestText] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const resetState = () => {
    setIdentifier('');
    setTargetUser(null);
    setRouteMode(null);
    setRequestText('');
    setError(null);
    setStatusMessage(null);
  };

  const handleClose = () => {
    resetState();
    onClose();
  };

  const handleLookup = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setStatusMessage(null);
    setTargetUser(null);
    setRouteMode(null);

    if (!identifier.trim()) {
      setError('Enter a @username or permanent RVN- ID.');
      return;
    }

    setSearching(true);
    try {
      const found = await resolvePublicUserByIdentifier(identifier);
      if (!found) {
        setError('No active user found for that @username or RVN- ID.');
        return;
      }
      if (found.uid === callerUid) {
        setError('You cannot start a direct conversation with yourself.');
        return;
      }

      const preflight = await preflightDirectMessage(found.uid);
      if (!preflight.allowed) {
        setError(preflight.reason || 'Messaging this user is not permitted.');
        return;
      }

      if (preflight.existingConversationId) {
        handleClose();
        onOpenConversation(preflight.existingConversationId);
        return;
      }

      setTargetUser(found);
      if (preflight.route === 'direct') {
        setRouteMode('direct');
      } else {
        setRouteMode('request');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to look up user.');
    } finally {
      setSearching(false);
    }
  };

  const handleStartDirect = async () => {
    if (!targetUser) return;
    setError(null);
    setSubmitting(true);
    try {
      const conversationId = await openOrCreateDirectConversation(callerUid, targetUser.uid);
      handleClose();
      onOpenConversation(conversationId);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to open direct conversation.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSendRequest = async (e: FormEvent) => {
    e.preventDefault();
    if (!targetUser) return;
    setError(null);

    const parsed = messageRequestCreateSchema.safeParse({
      recipientUid: targetUser.uid,
      initialMessagePreview: requestText,
    });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? 'Enter a valid message.');
      return;
    }

    setSubmitting(true);
    try {
      await sendFirstMessageRequest(callerUid, targetUser.uid, parsed.data.initialMessagePreview);
      void dispatchNotification({
        recipientUid: targetUser.uid,
        senderUid: callerUid,
        type: 'message_request',
        title: `${profile?.displayName || profile?.username || 'Someone'} sent a message request`,
        body: parsed.data.initialMessagePreview.slice(0, 140),
        referenceId: callerUid,
      });
      setStatusMessage(`Message request sent to @${targetUser.username}. Once accepted, your chat will open automatically.`);
      setRequestText('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to send message request.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog
      open={open}
      onClose={handleClose}
      title="New direct conversation"
      description="Find someone by @username or permanent RVN- ID."
    >
      <div className="flex flex-col gap-4">
        <form onSubmit={handleLookup} className="flex gap-2 items-start">
          <div className="flex-1">
            <Input
              placeholder="@username or RVN-XXXXXX"
              value={identifier}
              onChange={(e) => setIdentifier(e.target.value)}
              leftAdornment={<Search className="size-4" />}
              aria-label="Username or Permanent ID"
            />
          </div>
          <Button type="submit" size="md" loading={searching} className="min-h-[42px]">
            Find
          </Button>
        </form>

        {error && (
          <div
            role="alert"
            className="p-3 rounded-[var(--riven-radius-md)] border border-[var(--riven-danger)]/40 bg-[var(--riven-danger-soft)] text-xs text-[var(--riven-danger)]"
          >
            {error}
          </div>
        )}

        {statusMessage && (
          <div
            role="status"
            className="p-3 rounded-[var(--riven-radius-md)] border border-[var(--riven-accent)]/40 bg-[var(--riven-accent-soft)] text-xs text-[var(--riven-text-primary)]"
          >
            {statusMessage}
          </div>
        )}

        {targetUser && !statusMessage && (
          <div className="p-3.5 rounded-[var(--riven-radius-md)] border border-[var(--riven-border)] bg-[var(--riven-bg-subtle)] flex flex-col gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <Avatar
                name={targetUser.displayName || targetUser.username}
                src={targetUser.avatarUrl || undefined}
                size="md"
              />
              <div className="min-w-0">
                <p className="text-sm font-semibold text-[var(--riven-text-primary)] truncate">
                  {targetUser.displayName}
                </p>
                <p className="text-xs font-mono text-[var(--riven-text-muted)] truncate">
                  @{targetUser.username} · {targetUser.publicId}
                </p>
              </div>
            </div>

            {routeMode === 'direct' ? (
              <Button
                type="button"
                variant="primary"
                size="md"
                loading={submitting}
                onClick={() => void handleStartDirect()}
              >
                Open direct conversation
              </Button>
            ) : (
              <form onSubmit={handleSendRequest} className="flex flex-col gap-2.5">
                <p className="text-xs text-[var(--riven-text-secondary)]">
                  @{targetUser.username} screens first messages via Message Requests.
                </p>
                <textarea
                  rows={3}
                  maxLength={500}
                  placeholder={`Write an introductory message to ${targetUser.displayName}...`}
                  value={requestText}
                  onChange={(e) => setRequestText(e.target.value)}
                  className="w-full px-3 py-2 rounded-[var(--riven-radius-md)] border border-[var(--riven-border)] bg-[var(--riven-bg-surface)] text-sm text-[var(--riven-text-primary)] focus:outline-none focus:border-[var(--riven-accent)]"
                />
                <Button type="submit" variant="primary" size="md" loading={submitting}>
                  Send message request
                </Button>
              </form>
            )}
          </div>
        )}
      </div>
    </Dialog>
  );
}

export function CreateGroupDialog({
  open,
  onClose,
  callerUid,
  callerDisplayName,
  onCreated,
}: {
  open: boolean;
  onClose: () => void;
  callerUid: string;
  callerDisplayName: string;
  onCreated: (conversationId: string) => void;
}) {
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [photoURL, setPhotoURL] = useState('');
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [memberInput, setMemberInput] = useState('');
  const [lookingUp, setLookingUp] = useState(false);
  const [members, setMembers] = useState<PublicUser[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const reset = () => {
    setTitle('');
    setDescription('');
    setPhotoURL('');
    setMemberInput('');
    setMembers([]);
    setError(null);
  };

  const handleClose = () => {
    reset();
    onClose();
  };

  const handlePhotoUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);
    setUploadingPhoto(true);
    try {
      const url = await uploadAvatarFile(callerUid, file);
      setPhotoURL(url);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to upload group image.');
    } finally {
      setUploadingPhoto(false);
      e.target.value = '';
    }
  };

  const handleAddMember = async () => {
    setError(null);
    if (!memberInput.trim()) return;
    setLookingUp(true);
    try {
      const found = await resolvePublicUserByIdentifier(memberInput);
      if (!found) {
        setError('No active user found for that @username or RVN- ID.');
        return;
      }
      if (found.uid === callerUid) {
        setError('You are automatically added as the group owner.');
        return;
      }
      if (members.some((m) => m.uid === found.uid)) {
        setError(`@${found.username} is already in your list.`);
        return;
      }
      setMembers((prev) => [...prev, found]);
      setMemberInput('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to add member.');
    } finally {
      setLookingUp(false);
    }
  };

  const handleCreate = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);

    const parsed = groupCreateSchema.safeParse({
      title,
      description,
      photoURL,
      memberUids: members.map((m) => m.uid),
    });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? 'Review your group details.');
      return;
    }

    setSaving(true);
    try {
      const convId = await createGroupConversation({
        ownerUid: callerUid,
        ownerDisplayName: callerDisplayName,
        title: parsed.data.title,
        description: parsed.data.description,
        photoURL: parsed.data.photoURL,
        memberUids: parsed.data.memberUids,
      });
      handleClose();
      onCreated(convId);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to create group.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog
      open={open}
      onClose={handleClose}
      title="Create group conversation"
      description="Start a persistent multi-member conversation with roles, announcements, and invite links."
    >
      <form onSubmit={handleCreate} className="flex flex-col gap-4">
        {error && (
          <div
            role="alert"
            className="p-3 rounded-[var(--riven-radius-md)] border border-[var(--riven-danger)]/40 bg-[var(--riven-danger-soft)] text-xs text-[var(--riven-danger)]"
          >
            {error}
          </div>
        )}

        <div className="flex items-center gap-3">
          <Avatar name={title || 'Group'} src={photoURL || undefined} size="lg" />
          <label className="inline-flex">
            <input
              type="file"
              accept="image/png,image/jpeg,image/webp,image/gif"
              onChange={handlePhotoUpload}
              className="sr-only"
            />
            <span className="inline-flex items-center gap-1.5 min-h-[38px] px-3 rounded-[var(--riven-radius-md)] border border-[var(--riven-border)] bg-[var(--riven-bg-subtle)] text-xs font-medium text-[var(--riven-text-primary)] hover:bg-[var(--riven-bg-hover)] cursor-pointer">
              <ImagePlus className="size-3.5" />
              <span>{uploadingPhoto ? 'Uploading...' : 'Group avatar'}</span>
            </span>
          </label>
        </div>

        <Input
          label="Group name"
          placeholder="Product Design Sync"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          maxLength={80}
          leftAdornment={<Users className="size-4" />}
        />

        <div className="flex flex-col gap-1.5">
          <label className="text-sm font-medium text-[var(--riven-text-primary)]">
            Description (optional)
          </label>
          <textarea
            rows={2}
            maxLength={400}
            placeholder="Purpose, guidelines, or active topic..."
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            className="w-full px-3 py-2 rounded-[var(--riven-radius-md)] border border-[var(--riven-border)] bg-[var(--riven-bg-surface)] text-sm text-[var(--riven-text-primary)] focus:outline-none focus:border-[var(--riven-accent)]"
          />
        </div>

        <div className="flex flex-col gap-2">
          <label className="text-sm font-medium text-[var(--riven-text-primary)]">
            Add initial members ({members.length})
          </label>
          <div className="flex gap-2">
            <div className="flex-1">
              <Input
                placeholder="@username or RVN-XXXXXX"
                value={memberInput}
                onChange={(e) => setMemberInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    void handleAddMember();
                  }
                }}
                leftAdornment={<UserPlus className="size-4" />}
              />
            </div>
            <Button
              type="button"
              variant="secondary"
              size="md"
              loading={lookingUp}
              onClick={() => void handleAddMember()}
              className="min-h-[42px]"
            >
              <Plus className="size-4" />
            </Button>
          </div>

          {members.length > 0 && (
            <ul className="divide-y divide-[var(--riven-border)] rounded-[var(--riven-radius-md)] border border-[var(--riven-border)] bg-[var(--riven-bg-subtle)]">
              {members.map((m) => (
                <li key={m.uid} className="px-3 py-2 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <Avatar name={m.displayName} src={m.avatarUrl || undefined} size="sm" />
                    <span className="text-xs font-medium text-[var(--riven-text-primary)] truncate">
                      {m.displayName} (@{m.username})
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setMembers((prev) => prev.filter((item) => item.uid !== m.uid))}
                    aria-label={`Remove ${m.displayName}`}
                    className="p-1 text-[var(--riven-text-muted)] hover:text-[var(--riven-danger)] cursor-pointer"
                  >
                    <X className="size-3.5" />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="flex justify-end gap-2 pt-2">
          <Button type="button" variant="secondary" size="md" onClick={handleClose}>
            Cancel
          </Button>
          <Button type="submit" variant="primary" size="md" loading={saving}>
            Create group
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
