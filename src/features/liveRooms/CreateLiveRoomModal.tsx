import { useEffect, useState, type ChangeEvent } from 'react';
import {
  Calendar,
  Globe,
  ImagePlus,
  Lock,
  Radio,
  Search,
  Users,
  X,
} from 'lucide-react';
import { Avatar } from '../../components/ui/Avatar';
import { Button } from '../../components/ui/Button';
import { Dialog } from '../../components/ui/Dialog';
import { useFirebase } from '../../app/providers/FirebaseProvider';
import { LIVE_ROOM_CATEGORIES } from '../../lib/validation/primitives';
import { listMyJoinedCommunities } from '../../services/communityService';
import { searchDiscovery } from '../../services/discoveryService';
import { createLiveRoomApi } from '../../services/liveRoomService';
import type {
  Community,
  LiveRoomCapabilities,
  LiveRoomRecord,
  LiveRoomSpeakingPolicy,
  LiveRoomVisibility,
  PersonSummary,
} from '../../types/domain';

interface CreateLiveRoomModalProps {
  open: boolean;
  onClose: () => void;
  capabilities: LiveRoomCapabilities | null;
  defaultCommunityId?: string;
  onCreated: (room: LiveRoomRecord, startImmediately: boolean) => void;
}

async function compressCoverImage(file: File): Promise<string> {
  const bitmap = await createImageBitmap(file);
  const maxWidth = 720;
  const scale = Math.min(1, maxWidth / bitmap.width);
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Unable to process image.');
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);

  for (const quality of [0.76, 0.58, 0.42]) {
    const dataUrl = canvas.toDataURL('image/webp', quality);
    if (dataUrl.length <= 34_000) return dataUrl;
  }
  const fallback = canvas.toDataURL('image/jpeg', 0.4);
  if (fallback.length > 34_500) {
    throw new Error('Cover image is too large. Please pick a smaller image or enter an image URL.');
  }
  return fallback;
}

export function CreateLiveRoomModal({
  open,
  onClose,
  capabilities,
  defaultCommunityId,
  onCreated,
}: CreateLiveRoomModalProps) {
  const { user, profile } = useFirebase();
  const maxAllowed = capabilities?.maxParticipants ?? 8;

  const [step, setStep] = useState<'form' | 'preview'>('form');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState<string>(LIVE_ROOM_CATEGORIES[0]);
  const [visibility, setVisibility] = useState<LiveRoomVisibility>(
    defaultCommunityId ? 'community' : 'public'
  );
  const [communityId, setCommunityId] = useState(defaultCommunityId ?? '');
  const [speakingPolicy, setSpeakingPolicy] = useState<LiveRoomSpeakingPolicy>('request');
  const [participantLimit, setParticipantLimit] = useState(
    capabilities?.defaultParticipantLimit ?? Math.min(8, maxAllowed)
  );
  const [coverImageUrl, setCoverImageUrl] = useState('');
  const [startImmediately, setStartImmediately] = useState(true);
  const [scheduledLocal, setScheduledLocal] = useState('');

  const [communities, setCommunities] = useState<Community[]>([]);
  const [inviteQuery, setInviteQuery] = useState('');
  const [inviteResults, setInviteResults] = useState<PersonSummary[]>([]);
  const [selectedInvitees, setSelectedInvitees] = useState<PersonSummary[]>([]);

  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!open || !user) return;
    setStep('form');
    setError('');
    if (defaultCommunityId) {
      setVisibility('community');
      setCommunityId(defaultCommunityId);
    }
    setParticipantLimit((prev) => Math.min(maxAllowed, Math.max(2, prev || capabilities?.defaultParticipantLimit || 8)));
    void listMyJoinedCommunities(user.uid)
      .then((rows) => {
        setCommunities(rows);
        if (!defaultCommunityId && rows.length > 0 && !communityId) {
          setCommunityId(rows[0].id);
        }
      })
      .catch(() => setCommunities([]));
  }, [capabilities?.defaultParticipantLimit, communityId, defaultCommunityId, maxAllowed, open, user]);

  useEffect(() => {
    if (!open || inviteQuery.trim().length < 2) {
      setInviteResults([]);
      return;
    }
    const timer = window.setTimeout(() => {
      void searchDiscovery(inviteQuery.trim(), 'people')
        .then((res) => {
          setInviteResults(
            res.people.filter(
              (p) => p.uid !== user?.uid && !selectedInvitees.some((s) => s.uid === p.uid)
            )
          );
        })
        .catch(() => setInviteResults([]));
    }, 280);
    return () => window.clearTimeout(timer);
  }, [inviteQuery, open, selectedInvitees, user?.uid]);

  const handleCoverFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError('');
    try {
      const compressed = await compressCoverImage(file);
      setCoverImageUrl(compressed);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load cover image.');
    }
  };

  const selectedCommunity = communities.find((c) => c.id === communityId) ?? null;

  const validateAndPreview = () => {
    setError('');
    if (title.trim().length < 3) {
      setError('Room title must be at least 3 characters.');
      return;
    }
    if (visibility === 'community' && !communityId) {
      setError('Choose a community for this room.');
      return;
    }
    if (!startImmediately) {
      if (!scheduledLocal) {
        setError('Pick a date and time to schedule this room.');
        return;
      }
      const parsed = new Date(scheduledLocal);
      if (Number.isNaN(parsed.getTime()) || parsed.getTime() < Date.now()) {
        setError('Scheduled start time must be in the future.');
        return;
      }
    }
    setStep('preview');
  };

  const handleSubmit = async () => {
    setSubmitting(true);
    setError('');
    try {
      const res = await createLiveRoomApi({
        title: title.trim(),
        description: description.trim(),
        coverImageUrl: coverImageUrl.trim(),
        category,
        visibility,
        communityId: visibility === 'community' ? communityId : undefined,
        speakingPolicy,
        participantLimit: Math.min(maxAllowed, Math.max(2, participantLimit)),
        scheduledAtIso: startImmediately ? null : new Date(scheduledLocal).toISOString(),
        startImmediately,
        invitedUids: selectedInvitees.map((p) => p.uid),
      });
      setTitle('');
      setDescription('');
      setCoverImageUrl('');
      setSelectedInvitees([]);
      setInviteQuery('');
      onCreated(res.room, startImmediately);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to create room.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={step === 'form' ? 'Create Live Room' : 'Preview Live Room'}
      description={
        step === 'form'
          ? 'Audio-only room powered by RIVEN calling infrastructure.'
          : 'Review your room details before saving or going live.'
      }
      size="lg"
      footer={
        step === 'form' ? (
          <>
            <Button variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <Button variant="primary" onClick={validateAndPreview}>
              Preview room
            </Button>
          </>
        ) : (
          <>
            <Button variant="ghost" onClick={() => setStep('form')} disabled={submitting}>
              Back to edit
            </Button>
            <Button variant="secondary" onClick={onClose} disabled={submitting}>
              Cancel
            </Button>
            <Button variant="primary" loading={submitting} onClick={() => void handleSubmit()}>
              {startImmediately ? 'Start live now' : 'Schedule room'}
            </Button>
          </>
        )
      }
    >
      {error && (
        <div className="mb-4 rounded-xl border border-[var(--riven-danger)]/40 bg-[var(--riven-danger)]/10 px-3.5 py-2.5 text-xs text-[var(--riven-danger)]">
          {error}
        </div>
      )}

      {step === 'form' ? (
        <div className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-[var(--riven-text-primary)] mb-1.5">
              Room title
            </label>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              maxLength={90}
              placeholder="e.g. Late-night product critique & Q&A"
              className="w-full min-h-[42px] rounded-xl border border-[var(--riven-border)] bg-[var(--riven-bg-canvas)] px-3.5 text-sm text-[var(--riven-text-primary)] focus:outline-none focus:border-[var(--riven-accent)]"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-[var(--riven-text-primary)] mb-1.5">
              Description
            </label>
            <textarea
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              maxLength={500}
              rows={2}
              placeholder="Share the topic or ground rules for listeners."
              className="w-full rounded-xl border border-[var(--riven-border)] bg-[var(--riven-bg-canvas)] px-3.5 py-2.5 text-sm text-[var(--riven-text-primary)] focus:outline-none focus:border-[var(--riven-accent)] resize-none"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label className="block text-xs font-medium text-[var(--riven-text-primary)] mb-1.5">
                Category
              </label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="w-full min-h-[42px] rounded-xl border border-[var(--riven-border)] bg-[var(--riven-bg-canvas)] px-3 text-sm text-[var(--riven-text-primary)] focus:outline-none focus:border-[var(--riven-accent)]"
              >
                {LIVE_ROOM_CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-[var(--riven-text-primary)] mb-1.5">
                Participant limit (max {maxAllowed})
              </label>
              <input
                type="number"
                min={2}
                max={maxAllowed}
                value={participantLimit}
                onChange={(e) => setParticipantLimit(Number(e.target.value))}
                className="w-full min-h-[42px] rounded-xl border border-[var(--riven-border)] bg-[var(--riven-bg-canvas)] px-3 text-sm tabular-nums text-[var(--riven-text-primary)] focus:outline-none focus:border-[var(--riven-accent)]"
              />
            </div>
          </div>

          <div>
            <span className="block text-xs font-medium text-[var(--riven-text-primary)] mb-1.5">
              Visibility
            </span>
            <div className="grid grid-cols-3 gap-2">
              {(
                [
                  { id: 'public', label: 'Public', icon: Globe },
                  { id: 'community', label: 'Community', icon: Users },
                  { id: 'private', label: 'Private', icon: Lock },
                ] as const
              ).map((opt) => {
                const Icon = opt.icon;
                const active = visibility === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setVisibility(opt.id)}
                    className={`min-h-[44px] px-3 rounded-xl border flex items-center justify-center gap-1.5 text-xs font-medium transition-colors cursor-pointer ${
                      active
                        ? 'border-[var(--riven-accent)] bg-[var(--riven-accent-soft)] text-[var(--riven-accent)]'
                        : 'border-[var(--riven-border)] bg-[var(--riven-bg-canvas)] text-[var(--riven-text-secondary)] hover:bg-[var(--riven-bg-subtle)]'
                    }`}
                  >
                    <Icon className="size-3.5" aria-hidden="true" />
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          {visibility === 'community' && (
            <div>
              <label className="block text-xs font-medium text-[var(--riven-text-primary)] mb-1.5">
                Community
              </label>
              {communities.length === 0 ? (
                <p className="text-xs text-[var(--riven-text-muted)]">
                  Join a community first to host a community room.
                </p>
              ) : (
                <select
                  value={communityId}
                  onChange={(e) => setCommunityId(e.target.value)}
                  className="w-full min-h-[42px] rounded-xl border border-[var(--riven-border)] bg-[var(--riven-bg-canvas)] px-3 text-sm text-[var(--riven-text-primary)] focus:outline-none focus:border-[var(--riven-accent)]"
                >
                  {communities.map((comm) => (
                    <option key={comm.id} value={comm.id}>
                      {comm.name} ({comm.visibility})
                    </option>
                  ))}
                </select>
              )}
              {selectedCommunity?.visibility === 'private' && (
                <p className="mt-1 text-[11px] text-[var(--riven-text-muted)]">
                  Private community rooms never appear in public discovery and require owner or moderator permission.
                </p>
              )}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label className="block text-xs font-medium text-[var(--riven-text-primary)] mb-1.5">
                Speaking policy
              </label>
              <select
                value={speakingPolicy}
                onChange={(e) => setSpeakingPolicy(e.target.value as LiveRoomSpeakingPolicy)}
                className="w-full min-h-[42px] rounded-xl border border-[var(--riven-border)] bg-[var(--riven-bg-canvas)] px-3 text-sm text-[var(--riven-text-primary)] focus:outline-none focus:border-[var(--riven-accent)]"
              >
                <option value="request">Listeners can raise hand</option>
                <option value="invited_only">Invited speakers only</option>
                {visibility === 'community' && (
                  <option value="open_community">Open to community members</option>
                )}
              </select>
            </div>

            <div>
              <span className="block text-xs font-medium text-[var(--riven-text-primary)] mb-1.5">
                Cover image (optional)
              </span>
              <div className="flex items-center gap-2">
                <label className="inline-flex items-center gap-1.5 min-h-[42px] px-3 rounded-xl border border-[var(--riven-border)] bg-[var(--riven-bg-canvas)] text-xs font-medium text-[var(--riven-text-secondary)] hover:bg-[var(--riven-bg-subtle)] cursor-pointer shrink-0">
                  <ImagePlus className="size-3.5" aria-hidden="true" />
                  Upload
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    onChange={(e) => void handleCoverFile(e)}
                    className="hidden"
                  />
                </label>
                <input
                  type="url"
                  value={coverImageUrl.startsWith('data:') ? '' : coverImageUrl}
                  onChange={(e) => setCoverImageUrl(e.target.value)}
                  placeholder="or paste https:// URL"
                  className="w-full min-h-[42px] rounded-xl border border-[var(--riven-border)] bg-[var(--riven-bg-canvas)] px-3 text-xs text-[var(--riven-text-primary)] focus:outline-none focus:border-[var(--riven-accent)]"
                />
              </div>
            </div>
          </div>

          <div className="pt-1 border-t border-[var(--riven-border)]">
            <span className="block text-xs font-medium text-[var(--riven-text-primary)] mb-2">
              Timing
            </span>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setStartImmediately(true)}
                className={`min-h-[44px] px-3 rounded-xl border flex items-center justify-center gap-1.5 text-xs font-medium cursor-pointer ${
                  startImmediately
                    ? 'border-[var(--riven-accent)] bg-[var(--riven-accent-soft)] text-[var(--riven-accent)]'
                    : 'border-[var(--riven-border)] bg-[var(--riven-bg-canvas)] text-[var(--riven-text-secondary)]'
                }`}
              >
                <Radio className="size-3.5" aria-hidden="true" />
                Start immediately
              </button>
              <button
                type="button"
                onClick={() => setStartImmediately(false)}
                className={`min-h-[44px] px-3 rounded-xl border flex items-center justify-center gap-1.5 text-xs font-medium cursor-pointer ${
                  !startImmediately
                    ? 'border-[var(--riven-accent)] bg-[var(--riven-accent-soft)] text-[var(--riven-accent)]'
                    : 'border-[var(--riven-border)] bg-[var(--riven-bg-canvas)] text-[var(--riven-text-secondary)]'
                }`}
              >
                <Calendar className="size-3.5" aria-hidden="true" />
                Schedule for later
              </button>
            </div>
            {!startImmediately && (
              <input
                type="datetime-local"
                value={scheduledLocal}
                onChange={(e) => setScheduledLocal(e.target.value)}
                className="mt-2.5 w-full min-h-[42px] rounded-xl border border-[var(--riven-border)] bg-[var(--riven-bg-canvas)] px-3 text-sm text-[var(--riven-text-primary)] focus:outline-none focus:border-[var(--riven-accent)]"
              />
            )}
          </div>

          <div className="pt-1 border-t border-[var(--riven-border)]">
            <label className="block text-xs font-medium text-[var(--riven-text-primary)] mb-1.5">
              Invite participants (optional)
            </label>
            <div className="relative">
              <Search className="size-4 text-[var(--riven-text-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={inviteQuery}
                onChange={(e) => setInviteQuery(e.target.value)}
                placeholder="Search by name or @username"
                className="w-full min-h-[40px] rounded-xl border border-[var(--riven-border)] bg-[var(--riven-bg-canvas)] pl-9 pr-3 text-sm text-[var(--riven-text-primary)] focus:outline-none focus:border-[var(--riven-accent)]"
              />
            </div>
            {inviteResults.length > 0 && (
              <div className="mt-2 rounded-xl border border-[var(--riven-border)] bg-[var(--riven-bg-surface)] divide-y divide-[var(--riven-border)] max-h-36 overflow-y-auto">
                {inviteResults.slice(0, 5).map((person) => (
                  <button
                    key={person.uid}
                    type="button"
                    onClick={() => {
                      setSelectedInvitees((prev) => [...prev, person]);
                      setInviteQuery('');
                      setInviteResults([]);
                    }}
                    className="w-full flex items-center gap-2.5 px-3 py-2 text-left hover:bg-[var(--riven-bg-subtle)] cursor-pointer"
                  >
                    <Avatar name={person.displayName} src={person.avatarUrl} size="sm" />
                    <span className="min-w-0 flex-1">
                      <span className="block text-xs font-medium text-[var(--riven-text-primary)] truncate">
                        {person.displayName}
                      </span>
                      <span className="block text-[11px] text-[var(--riven-text-muted)] truncate">
                        @{person.username}
                      </span>
                    </span>
                    <span className="text-xs font-medium text-[var(--riven-accent)]">Add</span>
                  </button>
                ))}
              </div>
            )}
            {selectedInvitees.length > 0 && (
              <div className="mt-2 flex flex-wrap gap-1.5">
                {selectedInvitees.map((person) => (
                  <span
                    key={person.uid}
                    className="inline-flex items-center gap-1.5 rounded-full border border-[var(--riven-border)] bg-[var(--riven-bg-subtle)] pl-2 pr-1 py-1 text-xs text-[var(--riven-text-primary)]"
                  >
                    <span>@{person.username}</span>
                    <button
                      type="button"
                      onClick={() =>
                        setSelectedInvitees((prev) => prev.filter((p) => p.uid !== person.uid))
                      }
                      className="size-5 rounded-full flex items-center justify-center hover:bg-[var(--riven-bg-canvas)] cursor-pointer"
                      aria-label={`Remove ${person.displayName}`}
                    >
                      <X className="size-3" />
                    </button>
                  </span>
                ))}
              </div>
            )}
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="rounded-2xl border border-[var(--riven-border)] bg-[var(--riven-bg-canvas)] overflow-hidden">
            {coverImageUrl && (
              <div className="h-36 w-full bg-[var(--riven-bg-subtle)] overflow-hidden">
                <img
                  src={coverImageUrl}
                  alt={title}
                  referrerPolicy="no-referrer"
                  className="size-full object-cover"
                />
              </div>
            )}
            <div className="p-4 space-y-2.5">
              <div className="text-xs text-[var(--riven-text-muted)]">
                {visibility.toUpperCase()}
                {selectedCommunity ? ` · ${selectedCommunity.name}` : ''} · {category} · Up to{' '}
                <span className="tabular-nums">{Math.min(maxAllowed, participantLimit)}</span> people
              </div>
              <h3 className="text-lg font-semibold text-[var(--riven-text-primary)]">{title}</h3>
              {description && (
                <p className="text-sm text-[var(--riven-text-secondary)] leading-relaxed">
                  {description}
                </p>
              )}
              <div className="pt-2 flex items-center gap-2.5 border-t border-[var(--riven-border)]">
                <Avatar
                  name={profile?.displayName ?? user?.displayName ?? 'You'}
                  src={profile?.avatarUrl ?? user?.photoURL ?? ''}
                  size="sm"
                />
                <span className="text-xs text-[var(--riven-text-secondary)]">
                  Hosted by{' '}
                  <strong className="text-[var(--riven-text-primary)]">
                    {profile?.displayName ?? 'You'}
                  </strong>{' '}
                  · {startImmediately ? 'Starts immediately' : `Scheduled for ${new Date(scheduledLocal).toLocaleString()}`}
                </span>
              </div>
            </div>
          </div>

          <div className="text-xs text-[var(--riven-text-muted)] space-y-1">
            <p>
              Speaking policy:{' '}
              <span className="text-[var(--riven-text-primary)] font-medium">
                {speakingPolicy === 'request'
                  ? 'Listeners can request to speak'
                  : speakingPolicy === 'invited_only'
                  ? 'Invited speakers only'
                  : 'Open to community members'}
              </span>
            </p>
            <p>
              Initial invitations:{' '}
              <span className="text-[var(--riven-text-primary)] font-medium tabular-nums">
                {selectedInvitees.length}
              </span>
            </p>
          </div>
        </div>
      )}
    </Dialog>
  );
}
