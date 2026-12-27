import { useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  AlertTriangle,
  AtSign,
  Check,
  Eye,
  ImagePlus,
  Link2,
  MapPin,
  Shield,
  Trash2,
  User as UserIcon,
  X,
} from 'lucide-react';
import { Avatar } from '../../components/ui/Avatar';
import { Button } from '../../components/ui/Button';
import { Dialog } from '../../components/ui/Dialog';
import { Input } from '../../components/ui/Input';
import { Toggle } from '../../components/ui/Toggle';
import { CURATED_INTERESTS } from '../../constants/interests';
import { cn } from '../../lib/utilities/cn';
import { personalProfileFullSaveSchema, usernameSchema } from '../../lib/validation/primitives';
import { listMyJoinedCommunities } from '../../services/communityService';
import { checkServerUsername, saveUserInterestsSelection } from '../../services/identityService';
import {
  isFirebaseStorageEnabled,
  uploadProfileMediaFile,
} from '../../services/profileMediaService';
import { changeUsernameTrusted, saveFullPersonalProfile } from '../../services/profileService';
import type {
  Community,
  FieldVisibility,
  FirstMessageMode,
  MessagePermission,
  OnlineVisibility,
  ProfileVisibility,
  PublicUser,
  ResolvedProfileView,
  UserInterestItem,
  UserSettings,
} from '../../types/domain';
import { ProfileHeader } from './ProfileHeader';

type PreviewAudience = 'editor' | 'everyone' | 'communities';

export interface ProfileEditModalProps {
  open: boolean;
  onClose: () => void;
  uid: string;
  profile: PublicUser;
  settings: UserSettings | null;
  interests: UserInterestItem[];
  resolvedProfile: ResolvedProfileView;
  onSaved: () => Promise<void>;
}

const VISIBILITY_OPTIONS: Array<{ value: FieldVisibility; label: string }> = [
  { value: 'everyone', label: 'Everyone' },
  { value: 'communities', label: 'Shared communities' },
  { value: 'nobody', label: 'Only me (hidden)' },
];

export function ProfileEditModal({
  open,
  onClose,
  uid,
  profile,
  settings,
  interests,
  resolvedProfile,
  onSaved,
}: ProfileEditModalProps) {
  const [mode, setMode] = useState<PreviewAudience>('editor');

  // Form state
  const [displayName, setDisplayName] = useState('');
  const [bio, setBio] = useState('');
  const [location, setLocation] = useState('');
  const [avatarUrl, setAvatarUrl] = useState('');
  const [coverImageUrl, setCoverImageUrl] = useState('');
  const [avatarStoragePath, setAvatarStoragePath] = useState('');
  const [coverStoragePath, setCoverStoragePath] = useState('');
  const [showAvatarUrlInput, setShowAvatarUrlInput] = useState(false);
  const [showCoverUrlInput, setShowCoverUrlInput] = useState(false);

  const [selectedInterestIds, setSelectedInterestIds] = useState<string[]>([]);
  const [joinedPublicCommunities, setJoinedPublicCommunities] = useState<Community[]>([]);
  const [visibleCommunityIds, setVisibleCommunityIds] = useState<string[]>([]);
  const [loadingCommunities, setLoadingCommunities] = useState(false);

  // Privacy controls
  const [discoverable, setDiscoverable] = useState(true);
  const [profileVisibility, setProfileVisibility] = useState<ProfileVisibility>('everyone');
  const [bioVisibility, setBioVisibility] = useState<FieldVisibility>('everyone');
  const [locationVisibility, setLocationVisibility] = useState<FieldVisibility>('everyone');
  const [interestsVisibility, setInterestsVisibility] = useState<FieldVisibility>('everyone');
  const [communitiesVisibility, setCommunitiesVisibility] = useState<FieldVisibility>('everyone');
  const [onlineVisibility, setOnlineVisibility] = useState<OnlineVisibility>('everyone');
  const [activityVisibility, setActivityVisibility] = useState(true);
  const [messagePermission, setMessagePermission] = useState<MessagePermission>('everyone');
  const [firstMessageMode, setFirstMessageMode] = useState<FirstMessageMode>('requests');
  const [recommendationEnabled, setRecommendationEnabled] = useState(true);

  // Username inline panel
  const [usernameEditOpen, setUsernameEditOpen] = useState(false);
  const [nextUsername, setNextUsername] = useState('');
  const [usernameChecking, setUsernameChecking] = useState(false);
  const [usernameFeedback, setUsernameFeedback] = useState<{ ok: boolean; text: string } | null>(
    null
  );
  const [savingUsername, setSavingUsername] = useState(false);

  // Upload progress & cancellation
  const [avatarUploadPct, setAvatarUploadPct] = useState<number | null>(null);
  const [coverUploadPct, setCoverUploadPct] = useState<number | null>(null);
  const avatarAbortRef = useRef<AbortController | null>(null);
  const coverAbortRef = useRef<AbortController | null>(null);

  // Save & discard guard
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [discardConfirmOpen, setDiscardConfirmOpen] = useState(false);

  const initialSnapshotRef = useRef<string>('');

  useEffect(() => {
    if (!open) return;
    setMode('editor');
    setError(null);
    setDiscardConfirmOpen(false);
    setUsernameEditOpen(false);
    setUsernameFeedback(null);

    const initDisplay = profile.displayName || '';
    const initBio = resolvedProfile.bio || profile.bio || '';
    const initLoc = resolvedProfile.location || profile.location || '';
    const initAvatar = profile.avatarUrl || '';
    const initCover = resolvedProfile.coverImageUrl || profile.coverImageUrl || '';
    const initAvatarPath = profile.avatarStoragePath || '';
    const initCoverPath = profile.coverStoragePath || '';
    const initInterestIds = interests.map((item) => item.interestId);
    const initVisibleCommIds =
      profile.visibleCommunityIds ??
      resolvedProfile.communities.map((c) => c.id);

    const initDiscoverable = settings?.discoverable ?? profile.discoverable ?? true;
    const initProfileVis = settings?.profile_visibility ?? profile.profileVisibility ?? 'everyone';
    const initBioVis = settings?.bio_visibility ?? profile.bioVisibility ?? 'everyone';
    const initLocVis = settings?.location_visibility ?? profile.locationVisibility ?? 'everyone';
    const initIntVis = settings?.interests_visibility ?? profile.interestsVisibility ?? 'everyone';
    const initCommVis =
      settings?.communities_visibility ?? profile.communitiesVisibility ?? 'everyone';
    const initOnlineVis = settings?.online_visibility ?? profile.onlineVisibility ?? 'everyone';
    const initActivityVis = settings?.activity_visibility ?? profile.activityVisibility ?? true;
    const initMsgPerm = settings?.message_permission ?? profile.messagePermission ?? 'everyone';
    const initFirstMsg = settings?.first_message_mode ?? profile.firstMessageMode ?? 'requests';
    const initRec = settings?.recommendation_enabled ?? profile.recommendationEnabled ?? true;

    setDisplayName(initDisplay);
    setBio(initBio);
    setLocation(initLoc);
    setAvatarUrl(initAvatar);
    setCoverImageUrl(initCover);
    setAvatarStoragePath(initAvatarPath);
    setCoverStoragePath(initCoverPath);
    setSelectedInterestIds(initInterestIds);
    setVisibleCommunityIds(initVisibleCommIds);
    setDiscoverable(initDiscoverable);
    setProfileVisibility(initProfileVis);
    setBioVisibility(initBioVis);
    setLocationVisibility(initLocVis);
    setInterestsVisibility(initIntVis);
    setCommunitiesVisibility(initCommVis);
    setOnlineVisibility(initOnlineVis);
    setActivityVisibility(initActivityVis);
    setMessagePermission(initMsgPerm);
    setFirstMessageMode(initFirstMsg);
    setRecommendationEnabled(initRec);
    setNextUsername(profile.username);

    initialSnapshotRef.current = JSON.stringify({
      displayName: initDisplay,
      bio: initBio,
      location: initLoc,
      avatarUrl: initAvatar,
      coverImageUrl: initCover,
      interests: [...initInterestIds].sort(),
      visibleCommunityIds: [...initVisibleCommIds].sort(),
      discoverable: initDiscoverable,
      profileVisibility: initProfileVis,
      bioVisibility: initBioVis,
      locationVisibility: initLocVis,
      interestsVisibility: initIntVis,
      communitiesVisibility: initCommVis,
      onlineVisibility: initOnlineVis,
      activityVisibility: initActivityVis,
      messagePermission: initMsgPerm,
      firstMessageMode: initFirstMsg,
      recommendationEnabled: initRec,
    });

    setLoadingCommunities(true);
    void listMyJoinedCommunities(uid)
      .then((list) => {
        const publicList = list.filter((c) => c.visibility === 'public');
        setJoinedPublicCommunities(publicList);
        if (!profile.visibleCommunityIds && resolvedProfile.communities.length === 0) {
          setVisibleCommunityIds(publicList.map((c) => c.id));
        }
      })
      .catch(() => {
        setJoinedPublicCommunities([]);
      })
      .finally(() => setLoadingCommunities(false));
  }, [open, uid, profile, settings, interests, resolvedProfile]);

  const currentSnapshot = useMemo(
    () =>
      JSON.stringify({
        displayName,
        bio,
        location,
        avatarUrl,
        coverImageUrl,
        interests: [...selectedInterestIds].sort(),
        visibleCommunityIds: [...visibleCommunityIds].sort(),
        discoverable,
        profileVisibility,
        bioVisibility,
        locationVisibility,
        interestsVisibility,
        communitiesVisibility,
        onlineVisibility,
        activityVisibility,
        messagePermission,
        firstMessageMode,
        recommendationEnabled,
      }),
    [
      displayName,
      bio,
      location,
      avatarUrl,
      coverImageUrl,
      selectedInterestIds,
      visibleCommunityIds,
      discoverable,
      profileVisibility,
      bioVisibility,
      locationVisibility,
      interestsVisibility,
      communitiesVisibility,
      onlineVisibility,
      activityVisibility,
      messagePermission,
      firstMessageMode,
      recommendationEnabled,
    ]
  );

  const isDirty = open && initialSnapshotRef.current !== '' && currentSnapshot !== initialSnapshotRef.current;

  useEffect(() => {
    if (!isDirty) return;
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [isDirty]);

  const requestClose = () => {
    avatarAbortRef.current?.abort();
    coverAbortRef.current?.abort();
    if (isDirty && !discardConfirmOpen) {
      setDiscardConfirmOpen(true);
      return;
    }
    onClose();
  };

  const handleMediaSelect = async (
    kind: 'avatar' | 'cover',
    e: ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setError(null);
    const controller = new AbortController();
    if (kind === 'avatar') {
      avatarAbortRef.current?.abort();
      avatarAbortRef.current = controller;
      setAvatarUploadPct(5);
    } else {
      coverAbortRef.current?.abort();
      coverAbortRef.current = controller;
      setCoverUploadPct(5);
    }

    try {
      const res = await uploadProfileMediaFile({
        uid,
        kind,
        file,
        signal: controller.signal,
        onProgress: (pct) => {
          if (kind === 'avatar') setAvatarUploadPct(pct);
          else setCoverUploadPct(pct);
        },
      });
      if (kind === 'avatar') {
        setAvatarUrl(res.url);
        setAvatarStoragePath(res.storagePath);
        setShowAvatarUrlInput(false);
      } else {
        setCoverImageUrl(res.url);
        setCoverStoragePath(res.storagePath);
        setShowCoverUrlInput(false);
      }
    } catch (err) {
      if ((err as Error).name !== 'AbortError') {
        setError(err instanceof Error ? err.message : 'Unable to upload image.');
      }
    } finally {
      if (kind === 'avatar') {
        avatarAbortRef.current = null;
        setAvatarUploadPct(null);
      } else {
        coverAbortRef.current = null;
        setCoverUploadPct(null);
      }
    }
  };

  const handleCheckUsername = async () => {
    const parsed = usernameSchema.safeParse(nextUsername);
    if (!parsed.success) {
      setUsernameFeedback({
        ok: false,
        text: parsed.error.issues[0]?.message ?? 'Invalid username format.',
      });
      return;
    }
    if (parsed.data === profile.username) {
      setUsernameFeedback({ ok: true, text: 'This is already your active @username.' });
      return;
    }
    setUsernameChecking(true);
    setUsernameFeedback(null);
    try {
      const check = await checkServerUsername(parsed.data);
      setUsernameFeedback({
        ok: check.available,
        text: check.available
          ? `@${check.normalized} is available.`
          : check.reason || 'That username is unavailable.',
      });
    } catch (err) {
      setUsernameFeedback({
        ok: false,
        text: err instanceof Error ? err.message : 'Could not check username.',
      });
    } finally {
      setUsernameChecking(false);
    }
  };

  const handleSaveUsername = async () => {
    const parsed = usernameSchema.safeParse(nextUsername);
    if (!parsed.success) {
      setUsernameFeedback({
        ok: false,
        text: parsed.error.issues[0]?.message ?? 'Invalid username format.',
      });
      return;
    }
    setSavingUsername(true);
    setUsernameFeedback(null);
    try {
      const res = await changeUsernameTrusted(parsed.data);
      setUsernameFeedback({
        ok: true,
        text: `Username updated to @${res.username}. Existing links and chats stay preserved.`,
      });
      await onSaved();
      setUsernameEditOpen(false);
    } catch (err) {
      setUsernameFeedback({
        ok: false,
        text: err instanceof Error ? err.message : 'Unable to change username.',
      });
    } finally {
      setSavingUsername(false);
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);

    const parsed = personalProfileFullSaveSchema.safeParse({
      displayName,
      bio,
      location,
      avatarUrl: avatarUrl.trim(),
      coverImageUrl: coverImageUrl.trim(),
      avatarStoragePath,
      coverStoragePath,
      visibleCommunityIds,
      discoverable,
      profileVisibility,
      bioVisibility,
      locationVisibility,
      interestsVisibility,
      communitiesVisibility,
      onlineVisibility,
      activityVisibility,
      messagePermission,
      firstMessageMode,
      recommendationEnabled,
    });

    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? 'Review your profile fields.');
      return;
    }

    setSaving(true);
    try {
      const existingInterestIds = interests.map((item) => item.interestId);
      const interestsChanged =
        JSON.stringify([...existingInterestIds].sort()) !==
        JSON.stringify([...selectedInterestIds].sort());
      if (interestsChanged) {
        await saveUserInterestsSelection(uid, selectedInterestIds, existingInterestIds);
      }

      await saveFullPersonalProfile({
        ...parsed.data,
        callPermission: settings?.call_permission ?? profile.callPermission ?? 'everyone',
        previousAvatarStoragePath: profile.avatarStoragePath,
        previousCoverStoragePath: profile.coverStoragePath,
      });

      await onSaved();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save profile updates.');
    } finally {
      setSaving(false);
    }
  };

  // Simulated visitor preview profile computed from current unsaved edits
  const previewProfile = useMemo<ResolvedProfileView>(() => {
    const isSharedMember = mode === 'communities';
    const profileBlocked =
      profileVisibility === 'nobody' || (profileVisibility === 'communities' && !isSharedMember);
    const allowField = (vis: FieldVisibility) =>
      !profileBlocked && (vis === 'everyone' || (vis === 'communities' && isSharedMember));

    const canViewBio = allowField(bioVisibility);
    const canViewLocation = allowField(locationVisibility);
    const canViewInterests = allowField(interestsVisibility);
    const canViewCommunities = allowField(communitiesVisibility);

    const previewInterests = canViewInterests
      ? selectedInterestIds
          .map((id) => CURATED_INTERESTS.find((i) => i.id === id))
          .filter((item): item is (typeof CURATED_INTERESTS)[number] => Boolean(item))
          .map((item) => ({ interestId: item.id, label: item.label }))
      : [];

    const previewCommunities = canViewCommunities
      ? joinedPublicCommunities.filter((c) => visibleCommunityIds.includes(c.id))
      : [];

    return {
      ...resolvedProfile,
      displayName: displayName.trim() || profile.displayName,
      avatarUrl: avatarUrl.trim(),
      coverImageUrl: profileBlocked ? '' : coverImageUrl.trim(),
      bio: canViewBio ? bio : '',
      location: canViewLocation ? location : '',
      isOwnProfile: false,
      restricted: profileBlocked,
      restrictionReason: profileBlocked
        ? profileVisibility === 'nobody'
          ? 'This member keeps their full profile private.'
          : 'Only members who share a community can view this full profile.'
        : '',
      profileVisibility,
      bioVisibility,
      locationVisibility,
      interestsVisibility,
      communitiesVisibility,
      onlineVisibility,
      activityVisibility,
      canViewBio,
      canViewLocation,
      canViewInterests,
      canViewCommunities,
      canViewActivity: !profileBlocked && activityVisibility,
      canViewPresence:
        onlineVisibility === 'everyone' || (onlineVisibility === 'communities' && isSharedMember),
      interests: previewInterests,
      communities: previewCommunities,
      canMessage:
        messagePermission === 'everyone' ||
        (messagePermission === 'communities' && isSharedMember),
      messageRoute: firstMessageMode === 'direct' ? 'direct' : 'request',
      messageReason:
        messagePermission === 'nobody'
          ? `@${profile.username} does not accept new messages.`
          : 'Only shared community members can message.',
    };
  }, [
    mode,
    profileVisibility,
    bioVisibility,
    locationVisibility,
    interestsVisibility,
    communitiesVisibility,
    onlineVisibility,
    activityVisibility,
    messagePermission,
    firstMessageMode,
    displayName,
    avatarUrl,
    coverImageUrl,
    bio,
    location,
    selectedInterestIds,
    joinedPublicCommunities,
    visibleCommunityIds,
    resolvedProfile,
    profile.displayName,
    profile.username,
  ]);

  const storageModeText = isFirebaseStorageEnabled()
    ? 'Supports up to 5 MB profile photos and 8 MB cover banners'
    : 'Photos are automatically optimized for fast loading';

  return (
    <Dialog
      open={open}
      onClose={requestClose}
      size="xl"
      title="Edit Personal Profile"
      description="Customize your public identity, cover banner, showcase communities, and per-field privacy."
      footer={
        discardConfirmOpen ? (
          <div className="w-full flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <span className="inline-flex items-center gap-2 text-xs font-medium text-[var(--riven-warning)]">
              <AlertTriangle className="size-4 shrink-0" />
              <span>You have unsaved changes. Discard them?</span>
            </span>
            <div className="flex items-center gap-2 self-end sm:self-auto">
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => setDiscardConfirmOpen(false)}
              >
                Keep editing
              </Button>
              <Button type="button" variant="danger" size="sm" onClick={onClose}>
                Discard changes
              </Button>
            </div>
          </div>
        ) : (
          <div className="w-full flex items-center justify-between gap-3">
            <span className="text-xs text-[var(--riven-text-muted)]">
              {isDirty ? 'Unsaved changes' : 'No pending edits'}
            </span>
            <div className="flex items-center gap-2">
              <Button type="button" variant="secondary" size="md" onClick={requestClose}>
                Cancel
              </Button>
              <Button
                type="submit"
                form="profile-full-edit-form"
                variant="primary"
                size="md"
                loading={saving}
              >
                Save profile
              </Button>
            </div>
          </div>
        )
      }
    >
      <div className="flex flex-col gap-5">
        {/* Editor vs Visitor Preview Switcher */}
        <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[var(--riven-border)]">
          <div
            role="tablist"
            aria-label="Editor view mode"
            className="inline-flex items-center gap-1 p-1 rounded-[var(--riven-radius-md)] bg-[var(--riven-bg-subtle)] border border-[var(--riven-border)]"
          >
            {(
              [
                { id: 'editor', label: 'Edit fields' },
                { id: 'everyone', label: 'Preview: Public' },
                { id: 'communities', label: 'Preview: Shared community' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={mode === tab.id}
                onClick={() => setMode(tab.id)}
                className={cn(
                  'min-h-[34px] px-3 py-1 rounded-[var(--riven-radius-sm)] text-xs font-medium whitespace-nowrap transition-colors cursor-pointer inline-flex items-center gap-1.5',
                  mode === tab.id
                    ? 'bg-[var(--riven-bg-surface)] text-[var(--riven-text-primary)] shadow-[var(--riven-shadow-sm)]'
                    : 'text-[var(--riven-text-muted)] hover:text-[var(--riven-text-primary)]'
                )}
              >
                {tab.id !== 'editor' && <Eye className="size-3.5" aria-hidden="true" />}
                <span>{tab.label}</span>
              </button>
            ))}
          </div>
          <span className="text-[11px] text-[var(--riven-text-muted)]">{storageModeText}</span>
        </div>

        {error && (
          <div
            role="alert"
            className="px-3.5 py-2.5 rounded-[var(--riven-radius-md)] border border-[var(--riven-danger)]/40 bg-[var(--riven-danger-soft)] text-xs text-[var(--riven-danger)] flex items-center justify-between gap-2"
          >
            <span>{error}</span>
            <button type="button" onClick={() => setError(null)} className="cursor-pointer">
              <X className="size-4" />
            </button>
          </div>
        )}

        {mode !== 'editor' ? (
          <div className="flex flex-col gap-4">
            <ProfileHeader
              profile={previewProfile}
              presenceStatus="online"
              previewNotice={
                mode === 'everyone'
                  ? 'Live preview as seen by any signed-in RIVEN member'
                  : 'Live preview as seen by someone who shares a community with you'
              }
            />

            {previewProfile.restricted ? (
              <div className="p-4 rounded-[var(--riven-radius-md)] border border-[var(--riven-border)] bg-[var(--riven-bg-subtle)] text-xs text-[var(--riven-text-secondary)]">
                {previewProfile.restrictionReason}
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="p-4 rounded-[var(--riven-radius-md)] border border-[var(--riven-border)]">
                  <p className="text-xs font-semibold text-[var(--riven-text-primary)]">
                    Interests preview
                  </p>
                  {!previewProfile.canViewInterests ? (
                    <p className="mt-1 text-xs text-[var(--riven-text-muted)]">
                      Hidden from this audience.
                    </p>
                  ) : previewProfile.interests.length === 0 ? (
                    <p className="mt-1 text-xs text-[var(--riven-text-muted)]">No interests selected.</p>
                  ) : (
                    <p className="mt-1.5 text-xs text-[var(--riven-text-secondary)] leading-relaxed">
                      {previewProfile.interests.map((i) => i.label).join(' · ')}
                    </p>
                  )}
                </div>

                <div className="p-4 rounded-[var(--riven-radius-md)] border border-[var(--riven-border)]">
                  <p className="text-xs font-semibold text-[var(--riven-text-primary)]">
                    Public communities preview
                  </p>
                  {!previewProfile.canViewCommunities ? (
                    <p className="mt-1 text-xs text-[var(--riven-text-muted)]">
                      Hidden from this audience.
                    </p>
                  ) : previewProfile.communities.length === 0 ? (
                    <p className="mt-1 text-xs text-[var(--riven-text-muted)]">
                      No public communities selected to display.
                    </p>
                  ) : (
                    <p className="mt-1.5 text-xs text-[var(--riven-text-secondary)] leading-relaxed">
                      {previewProfile.communities.map((c) => c.name).join(' · ')}
                    </p>
                  )}
                </div>
              </div>
            )}
          </div>
        ) : (
          <form id="profile-full-edit-form" onSubmit={handleSubmit} className="flex flex-col gap-6">
            {/* Cover Banner Editor */}
            <section className="flex flex-col gap-2.5">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold text-[var(--riven-text-primary)]">
                    Cover banner
                  </h3>
                  <p className="text-xs text-[var(--riven-text-muted)]">
                    Optional header photo (PNG, JPEG, WebP, or GIF)
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <label className="inline-flex">
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp,image/gif"
                      onChange={(e) => void handleMediaSelect('cover', e)}
                      className="sr-only"
                    />
                    <span className="inline-flex items-center gap-1.5 min-h-[36px] px-3 rounded-[var(--riven-radius-sm)] border border-[var(--riven-border)] bg-[var(--riven-bg-subtle)] text-xs font-medium text-[var(--riven-text-primary)] hover:bg-[var(--riven-bg-hover)] cursor-pointer">
                      <ImagePlus className="size-3.5" />
                      <span>{coverImageUrl ? 'Replace banner' : 'Upload banner'}</span>
                    </span>
                  </label>
                  {coverImageUrl && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => {
                        setCoverImageUrl('');
                        setCoverStoragePath('');
                      }}
                      className="text-[var(--riven-danger)] hover:bg-[var(--riven-danger-soft)]"
                      aria-label="Remove cover banner"
                    >
                      <Trash2 className="size-3.5" />
                    </Button>
                  )}
                </div>
              </div>

              <div className="h-24 w-full rounded-[var(--riven-radius-md)] border border-[var(--riven-border)] bg-[var(--riven-bg-subtle)] overflow-hidden relative">
                {coverImageUrl ? (
                  <img
                    src={coverImageUrl}
                    alt="Cover banner preview"
                    referrerPolicy="no-referrer"
                    className="size-full object-cover"
                  />
                ) : (
                  <div className="size-full bg-gradient-to-br from-[var(--riven-accent-soft)] via-[var(--riven-bg-subtle)] to-[var(--riven-bg-surface)] flex items-center justify-center text-xs text-[var(--riven-text-muted)]">
                    Default gradient banner
                  </div>
                )}
              </div>

              {coverUploadPct !== null && (
                <div className="flex items-center gap-3 text-xs">
                  <div className="flex-1 h-1.5 rounded-full bg-[var(--riven-bg-subtle)] overflow-hidden">
                    <div
                      className="h-full bg-[var(--riven-accent)] transition-all"
                      style={{ width: `${coverUploadPct}%` }}
                    />
                  </div>
                  <span className="font-mono tabular-nums text-[var(--riven-text-muted)]">
                    {coverUploadPct}%
                  </span>
                  <button
                    type="button"
                    onClick={() => coverAbortRef.current?.abort()}
                    className="text-xs font-medium text-[var(--riven-danger)] hover:underline cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
              )}

              <div>
                <button
                  type="button"
                  onClick={() => setShowCoverUrlInput((prev) => !prev)}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--riven-accent)] hover:underline cursor-pointer"
                >
                  <Link2 className="size-3.5" />
                  <span>{showCoverUrlInput ? 'Hide banner URL' : 'Use banner HTTPS URL'}</span>
                </button>
                {showCoverUrlInput && (
                  <div className="mt-2">
                    <Input
                      type="url"
                      placeholder="https://example.com/banner.jpg"
                      value={coverImageUrl.startsWith('data:') ? '' : coverImageUrl}
                      onChange={(e) => {
                        setCoverImageUrl(e.target.value);
                        setCoverStoragePath('');
                      }}
                    />
                  </div>
                )}
              </div>
            </section>

            {/* Avatar Photo Editor */}
            <section className="pt-5 border-t border-[var(--riven-border)] flex flex-col gap-2.5">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <Avatar
                    name={displayName || profile.displayName}
                    src={avatarUrl || undefined}
                    size="lg"
                    className="size-14"
                  />
                  <div>
                    <h3 className="text-sm font-semibold text-[var(--riven-text-primary)]">
                      Profile photo
                    </h3>
                    <p className="text-xs text-[var(--riven-text-muted)]">
                      Shown across chats, discovery, and your personal profile.
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <label className="inline-flex">
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp,image/gif"
                      onChange={(e) => void handleMediaSelect('avatar', e)}
                      className="sr-only"
                    />
                    <span className="inline-flex items-center gap-1.5 min-h-[36px] px-3 rounded-[var(--riven-radius-sm)] border border-[var(--riven-border)] bg-[var(--riven-bg-subtle)] text-xs font-medium text-[var(--riven-text-primary)] hover:bg-[var(--riven-bg-hover)] cursor-pointer">
                      <ImagePlus className="size-3.5" />
                      <span>Upload</span>
                    </span>
                  </label>
                  {avatarUrl && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => {
                        setAvatarUrl('');
                        setAvatarStoragePath('');
                      }}
                      className="text-[var(--riven-danger)] hover:bg-[var(--riven-danger-soft)]"
                      aria-label="Remove profile photo"
                    >
                      <Trash2 className="size-3.5" />
                    </Button>
                  )}
                </div>
              </div>

              {avatarUploadPct !== null && (
                <div className="flex items-center gap-3 text-xs">
                  <div className="flex-1 h-1.5 rounded-full bg-[var(--riven-bg-subtle)] overflow-hidden">
                    <div
                      className="h-full bg-[var(--riven-accent)] transition-all"
                      style={{ width: `${avatarUploadPct}%` }}
                    />
                  </div>
                  <span className="font-mono tabular-nums text-[var(--riven-text-muted)]">
                    {avatarUploadPct}%
                  </span>
                  <button
                    type="button"
                    onClick={() => avatarAbortRef.current?.abort()}
                    className="text-xs font-medium text-[var(--riven-danger)] hover:underline cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
              )}

              <div>
                <button
                  type="button"
                  onClick={() => setShowAvatarUrlInput((prev) => !prev)}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--riven-accent)] hover:underline cursor-pointer"
                >
                  <Link2 className="size-3.5" />
                  <span>{showAvatarUrlInput ? 'Hide photo URL' : 'Use photo HTTPS URL'}</span>
                </button>
                {showAvatarUrlInput && (
                  <div className="mt-2">
                    <Input
                      type="url"
                      placeholder="https://example.com/avatar.jpg"
                      value={avatarUrl.startsWith('data:') ? '' : avatarUrl}
                      onChange={(e) => {
                        setAvatarUrl(e.target.value);
                        setAvatarStoragePath('');
                      }}
                    />
                  </div>
                )}
              </div>
            </section>

            {/* Core Identity & Inline Username Change */}
            <section className="pt-5 border-t border-[var(--riven-border)] flex flex-col gap-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <Input
                  label="Display name"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  maxLength={60}
                  leftAdornment={<UserIcon className="size-4" />}
                />
                <Input
                  label="General location"
                  placeholder="City, region, or time zone"
                  value={location}
                  onChange={(e) => setLocation(e.target.value)}
                  maxLength={80}
                  leftAdornment={<MapPin className="size-4" />}
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <div className="flex items-center justify-between">
                  <label
                    htmlFor="profile-edit-bio"
                    className="text-sm font-medium text-[var(--riven-text-primary)]"
                  >
                    Bio
                  </label>
                  <span className="text-xs font-mono tabular-nums text-[var(--riven-text-muted)]">
                    {bio.length}/280
                  </span>
                </div>
                <textarea
                  id="profile-edit-bio"
                  rows={3}
                  maxLength={280}
                  placeholder="Share what you are exploring, building, or discussing..."
                  value={bio}
                  onChange={(e) => setBio(e.target.value)}
                  className="w-full px-3 py-2 rounded-[var(--riven-radius-md)] border border-[var(--riven-border)] bg-[var(--riven-bg-surface)] text-sm text-[var(--riven-text-primary)] placeholder:text-[var(--riven-text-muted)] focus:outline-none focus:border-[var(--riven-accent)]"
                />
              </div>

              {/* Inline Username Change */}
              <div className="p-3.5 rounded-[var(--riven-radius-md)] border border-[var(--riven-border)] bg-[var(--riven-bg-subtle)]/50 flex flex-col gap-3">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <p className="text-xs text-[var(--riven-text-muted)]">Username handle</p>
                    <p className="text-sm font-mono font-semibold text-[var(--riven-text-primary)]">
                      @{profile.username}
                    </p>
                  </div>
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={() => {
                      setUsernameEditOpen((prev) => !prev);
                      setUsernameFeedback(null);
                      setNextUsername(profile.username);
                    }}
                  >
                    {usernameEditOpen ? 'Close handle editor' : 'Change @username'}
                  </Button>
                </div>

                {usernameEditOpen && (
                  <div className="pt-2 border-t border-[var(--riven-border)] flex flex-col gap-2.5">
                    <div className="flex flex-col sm:flex-row gap-2">
                      <Input
                        value={nextUsername}
                        onChange={(e) =>
                          setNextUsername(e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, ''))
                        }
                        leftAdornment={<AtSign className="size-4" />}
                        placeholder="new_username"
                      />
                      <div className="flex items-center gap-2 shrink-0">
                        <Button
                          type="button"
                          variant="secondary"
                          size="md"
                          loading={usernameChecking}
                          onClick={() => void handleCheckUsername()}
                        >
                          Check
                        </Button>
                        <Button
                          type="button"
                          variant="primary"
                          size="md"
                          loading={savingUsername}
                          onClick={() => void handleSaveUsername()}
                        >
                          Apply
                        </Button>
                      </div>
                    </div>
                    <p className="text-[11px] text-[var(--riven-text-muted)]">
                      Username changes are limited to once every 7 days. Your previous handle enters
                      a 14-day cooldown while your permanent {profile.publicId} and chats remain
                      intact.
                    </p>
                    {usernameFeedback && (
                      <p
                        className={cn(
                          'text-xs font-medium',
                          usernameFeedback.ok
                            ? 'text-[var(--riven-success)]'
                            : 'text-[var(--riven-danger)]'
                        )}
                      >
                        {usernameFeedback.text}
                      </p>
                    )}
                  </div>
                )}
              </div>
            </section>

            {/* Interests Selection */}
            <section className="pt-5 border-t border-[var(--riven-border)] flex flex-col gap-3">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold text-[var(--riven-text-primary)]">
                    Interests ({selectedInterestIds.length})
                  </h3>
                  <p className="text-xs text-[var(--riven-text-muted)]">
                    Powers shared-interest highlights and people suggestions.
                  </p>
                </div>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                {CURATED_INTERESTS.map((topic) => {
                  const selected = selectedInterestIds.includes(topic.id);
                  return (
                    <button
                      key={topic.id}
                      type="button"
                      aria-pressed={selected}
                      onClick={() =>
                        setSelectedInterestIds((prev) =>
                          prev.includes(topic.id)
                            ? prev.filter((item) => item !== topic.id)
                            : [...prev, topic.id]
                        )
                      }
                      className={cn(
                        'min-h-[42px] px-3 py-2 rounded-[var(--riven-radius-md)] border text-left text-xs font-medium flex items-center justify-between gap-2 cursor-pointer transition-colors',
                        selected
                          ? 'border-[var(--riven-accent)] bg-[var(--riven-accent-soft)] text-[var(--riven-text-primary)]'
                          : 'border-[var(--riven-border)] bg-[var(--riven-bg-surface)] text-[var(--riven-text-secondary)] hover:bg-[var(--riven-bg-subtle)]'
                      )}
                    >
                      <span className="truncate">{topic.label}</span>
                      {selected && <Check className="size-3.5 text-[var(--riven-accent)] shrink-0" />}
                    </button>
                  );
                })}
              </div>
            </section>

            {/* Visible Public Communities */}
            <section className="pt-5 border-t border-[var(--riven-border)] flex flex-col gap-3">
              <div>
                <h3 className="text-sm font-semibold text-[var(--riven-text-primary)]">
                  Communities shown on profile
                </h3>
                <p className="text-xs text-[var(--riven-text-muted)] mt-0.5">
                  Choose which of your joined public communities appear on your profile. Private
                  invite-only communities are never displayed to non-members.
                </p>
              </div>
              {loadingCommunities ? (
                <p className="text-xs text-[var(--riven-text-muted)]">Loading joined communities...</p>
              ) : joinedPublicCommunities.length === 0 ? (
                <p className="text-xs text-[var(--riven-text-muted)]">
                  You have not joined any public communities yet.
                </p>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {joinedPublicCommunities.map((comm) => {
                    const checked = visibleCommunityIds.includes(comm.id);
                    return (
                      <button
                        key={comm.id}
                        type="button"
                        aria-pressed={checked}
                        onClick={() =>
                          setVisibleCommunityIds((prev) =>
                            prev.includes(comm.id)
                              ? prev.filter((id) => id !== comm.id)
                              : [...prev, comm.id]
                          )
                        }
                        className={cn(
                          'min-h-[46px] px-3 py-2 rounded-[var(--riven-radius-md)] border text-left flex items-center justify-between gap-2 cursor-pointer transition-colors',
                          checked
                            ? 'border-[var(--riven-accent)] bg-[var(--riven-accent-soft)]'
                            : 'border-[var(--riven-border)] bg-[var(--riven-bg-surface)] hover:bg-[var(--riven-bg-subtle)]'
                        )}
                      >
                        <div className="min-w-0">
                          <p className="text-xs font-semibold text-[var(--riven-text-primary)] truncate">
                            {comm.name}
                          </p>
                          <p className="text-[11px] text-[var(--riven-text-muted)] truncate">
                            {comm.category} · {comm.memberCount} members
                          </p>
                        </div>
                        {checked && (
                          <Check className="size-4 text-[var(--riven-accent)] shrink-0" />
                        )}
                      </button>
                    );
                  })}
                </div>
              )}
            </section>

            {/* Granular Field Visibility & Messaging Privacy */}
            <section className="pt-5 border-t border-[var(--riven-border)] flex flex-col gap-4">
              <div className="flex items-center gap-2">
                <Shield className="size-4 text-[var(--riven-accent)]" aria-hidden="true" />
                <div>
                  <h3 className="text-sm font-semibold text-[var(--riven-text-primary)]">
                    Profile &amp; field privacy
                  </h3>
                  <p className="text-xs text-[var(--riven-text-muted)]">
                    Control overall profile visibility and individual fields.
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div className="flex flex-col gap-1.5">
                  <label className="text-xs font-medium text-[var(--riven-text-primary)]">
                    Who can view your full profile
                  </label>
                  <select
                    value={profileVisibility}
                    onChange={(e) => setProfileVisibility(e.target.value as ProfileVisibility)}
                    className="min-h-[42px] px-3 rounded-[var(--riven-radius-md)] border border-[var(--riven-border)] bg-[var(--riven-bg-surface)] text-sm text-[var(--riven-text-primary)]"
                  >
                    <option value="everyone">Everyone</option>
                    <option value="communities">Shared communities</option>
                    <option value="nobody">Private</option>
                  </select>
                </div>

                <div className="flex flex-col gap-1.5">
                  <label className="text-xs font-medium text-[var(--riven-text-primary)]">
                    Online status visibility
                  </label>
                  <select
                    value={onlineVisibility}
                    onChange={(e) => setOnlineVisibility(e.target.value as OnlineVisibility)}
                    className="min-h-[42px] px-3 rounded-[var(--riven-radius-md)] border border-[var(--riven-border)] bg-[var(--riven-bg-surface)] text-sm text-[var(--riven-text-primary)]"
                  >
                    <option value="everyone">Everyone</option>
                    <option value="communities">Shared communities</option>
                    <option value="nobody">Hidden</option>
                  </select>
                </div>

                <div className="flex flex-col gap-1.5">
                  <label className="text-xs font-medium text-[var(--riven-text-primary)]">
                    Bio visibility
                  </label>
                  <select
                    value={bioVisibility}
                    onChange={(e) => setBioVisibility(e.target.value as FieldVisibility)}
                    className="min-h-[42px] px-3 rounded-[var(--riven-radius-md)] border border-[var(--riven-border)] bg-[var(--riven-bg-surface)] text-sm text-[var(--riven-text-primary)]"
                  >
                    {VISIBILITY_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="flex flex-col gap-1.5">
                  <label className="text-xs font-medium text-[var(--riven-text-primary)]">
                    Location visibility
                  </label>
                  <select
                    value={locationVisibility}
                    onChange={(e) => setLocationVisibility(e.target.value as FieldVisibility)}
                    className="min-h-[42px] px-3 rounded-[var(--riven-radius-md)] border border-[var(--riven-border)] bg-[var(--riven-bg-surface)] text-sm text-[var(--riven-text-primary)]"
                  >
                    {VISIBILITY_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="flex flex-col gap-1.5">
                  <label className="text-xs font-medium text-[var(--riven-text-primary)]">
                    Interests visibility
                  </label>
                  <select
                    value={interestsVisibility}
                    onChange={(e) => setInterestsVisibility(e.target.value as FieldVisibility)}
                    className="min-h-[42px] px-3 rounded-[var(--riven-radius-md)] border border-[var(--riven-border)] bg-[var(--riven-bg-surface)] text-sm text-[var(--riven-text-primary)]"
                  >
                    {VISIBILITY_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="flex flex-col gap-1.5">
                  <label className="text-xs font-medium text-[var(--riven-text-primary)]">
                    Communities visibility
                  </label>
                  <select
                    value={communitiesVisibility}
                    onChange={(e) => setCommunitiesVisibility(e.target.value as FieldVisibility)}
                    className="min-h-[42px] px-3 rounded-[var(--riven-radius-md)] border border-[var(--riven-border)] bg-[var(--riven-bg-surface)] text-sm text-[var(--riven-text-primary)]"
                  >
                    {VISIBILITY_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="flex flex-col gap-1.5">
                  <label className="text-xs font-medium text-[var(--riven-text-primary)]">
                    Who can message you
                  </label>
                  <select
                    value={messagePermission}
                    onChange={(e) => setMessagePermission(e.target.value as MessagePermission)}
                    className="min-h-[42px] px-3 rounded-[var(--riven-radius-md)] border border-[var(--riven-border)] bg-[var(--riven-bg-surface)] text-sm text-[var(--riven-text-primary)]"
                  >
                    <option value="everyone">Everyone</option>
                    <option value="communities">Shared communities</option>
                    <option value="nobody">Nobody</option>
                  </select>
                </div>

                <div className="flex flex-col gap-1.5">
                  <label className="text-xs font-medium text-[var(--riven-text-primary)]">
                    First-message delivery
                  </label>
                  <select
                    value={firstMessageMode}
                    onChange={(e) => setFirstMessageMode(e.target.value as FirstMessageMode)}
                    className="min-h-[42px] px-3 rounded-[var(--riven-radius-md)] border border-[var(--riven-border)] bg-[var(--riven-bg-surface)] text-sm text-[var(--riven-text-primary)]"
                  >
                    <option value="requests">Message Requests</option>
                    <option value="direct">Main Inbox directly</option>
                  </select>
                </div>
              </div>

              <div className="divide-y divide-[var(--riven-border)] border-t border-[var(--riven-border)] pt-2">
                <Toggle
                  checked={discoverable}
                  onChange={setDiscoverable}
                  label="Discoverable by @username and RVN- ID"
                  description="When disabled, new people cannot look up your profile by search or direct link."
                />
                <Toggle
                  checked={activityVisibility}
                  onChange={setActivityVisibility}
                  label="Show public activity tab"
                  description="Displays explicit milestones and public community joins on your profile."
                />
                <Toggle
                  checked={recommendationEnabled}
                  onChange={setRecommendationEnabled}
                  label="Appear in shared-interest suggestions"
                  description="Allows RIVEN to suggest you to people with overlapping topics."
                />
              </div>
            </section>
          </form>
        )}
      </div>
    </Dialog>
  );
}
