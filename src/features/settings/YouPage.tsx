import { useCallback, useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  AtSign,
  Ban,
  Bell,
  Brain,
  Camera,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Flag,
  Hand,
  ImagePlus,
  Link2,
  LogOut,
  MapPin,
  MoreVertical,
  Palette,
  Power,
  Shield,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  User as UserIcon,
  Users,
  X,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { useFirebase } from '../../app/providers/FirebaseProvider';
import { useTheme } from '../../app/providers/ThemeProvider';
import { LegalDialog, type LegalDocumentType } from '../auth/LegalDialog';
import { ThemeToggle } from '../../components/shared/ThemeToggle';
import { Avatar } from '../../components/ui/Avatar';
import { Button } from '../../components/ui/Button';
import { Dialog } from '../../components/ui/Dialog';
import { Input } from '../../components/ui/Input';
import { Surface } from '../../components/ui/Surface';
import { Toggle } from '../../components/ui/Toggle';
import { DESIGN_TOKENS } from '../../constants/designTokens';
import { CURATED_INTERESTS } from '../../constants/interests';
import { useDocumentTitle } from '../../hooks/useDocumentTitle';
import { cn } from '../../lib/utilities/cn';
import { profileUpdateSchema, usernameSchema } from '../../lib/validation/primitives';
import { logoutUser } from '../../services/authService';
import {
  listMyBlocks,
  listMyReports,
  unblockUserAccount,
} from '../../services/discoveryService';
import { checkPlatformAdminStatus } from '../../services/moderationService';
import {
  changeAccountUsername,
  checkServerUsername,
  saveUserInterestsSelection,
  saveUserPrivacySettings,
  setAccountDeactivated,
  uploadAvatarFile,
} from '../../services/identityService';
import { saveFullPersonalProfile } from '../../services/profileService';
import { realtimeManager } from '../../services/realtimeService';
import { OfflineSettingsPanel } from '../../components/pwa/OfflineSettingsPanel';
import { AppearanceSettingsPanel } from '../../components/settings/AppearanceSettingsPanel';
import { ChatAtmospheresSettingsPanel } from '../../components/settings/ChatAtmospheresSettingsPanel';
import { GestureSettingsPanel } from '../../components/settings/GestureSettingsPanel';
import { ShortcutsSettingsPanel } from '../../components/settings/ShortcutsSettingsPanel';
import { NotificationSettingsPanel } from '../../components/settings/NotificationSettingsPanel';
import { AccountsSettingsPanel } from '../../components/settings/AccountsSettingsPanel';
import type {
  BlockRecord,
  CallPermission,
  FirstMessageMode,
  MessagePermission,
  OnlineVisibility,
  ProfileVisibility,
  ReportRecord,
  UserPresencePreference,
} from '../../types/domain';

type YouSection = 'profile' | 'interests' | 'preferences' | 'privacy' | 'safety';

const SECTIONS: Array<{ id: YouSection; label: string; icon: typeof UserIcon }> = [
  { id: 'profile', label: 'Profile', icon: UserIcon },
  { id: 'interests', label: 'Topics', icon: Sparkles },
  { id: 'preferences', label: 'Prefs', icon: SlidersHorizontal },
  { id: 'privacy', label: 'Privacy', icon: Shield },
  { id: 'safety', label: 'Safety', icon: Ban },
];

export function YouPage() {
  useDocumentTitle('You');
  const { user, profile, settings, interests, refreshAccount } = useFirebase();
  const { preference } = useTheme();

  const [section, setSection] = useState<YouSection>('profile');
  const [activePrefPanel, setActivePrefPanel] = useState<
    null | 'appearance' | 'atmospheres' | 'gestures' | 'shortcuts' | 'notifications' | 'accounts'
  >(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const menuAnchorRef = useRef<HTMLDivElement>(null);

  // Profile form
  const [displayName, setDisplayName] = useState('');
  const [bio, setBio] = useState('');
  const [userLocation, setUserLocation] = useState('');
  const [avatarUrl, setAvatarUrl] = useState('');
  const [showUrlInput, setShowUrlInput] = useState(false);
  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const [savingProfile, setSavingProfile] = useState(false);

  // Interests
  const [selectedInterestIds, setSelectedInterestIds] = useState<string[]>([]);
  const [savingInterests, setSavingInterests] = useState(false);

  // Privacy, Presence & Notifications
  const [discoverable, setDiscoverable] = useState(true);
  const [profileVisibility, setProfileVisibility] = useState<ProfileVisibility>('everyone');
  const [messagePermission, setMessagePermission] = useState<MessagePermission>('everyone');
  const [callPermission, setCallPermission] = useState<CallPermission>('everyone');
  const [firstMessageMode, setFirstMessageMode] = useState<FirstMessageMode>('requests');
  const [onlineVisibility, setOnlineVisibility] = useState<OnlineVisibility>('everyone');
  const [readReceiptsEnabled, setReadReceiptsEnabled] = useState(true);
  const [activityVisibility, setActivityVisibility] = useState(true);
  const [recommendationEnabled, setRecommendationEnabled] = useState(true);
  const [presenceStatus, setPresenceStatus] = useState<UserPresencePreference>('online');
  const [memoryEnabled, setMemoryEnabled] = useState(true);
  const [memorySharedEnabled, setMemorySharedEnabled] = useState(true);
  const [memoryAutoApprove, setMemoryAutoApprove] = useState(true);
  const [savingPrivacy, setSavingPrivacy] = useState(false);

  // Username change dialog
  const [usernameDialogOpen, setUsernameDialogOpen] = useState(false);
  const [nextUsername, setNextUsername] = useState('');
  const [usernameError, setUsernameError] = useState<string | null>(null);
  const [savingUsername, setSavingUsername] = useState(false);

  // Safety records
  const [blocks, setBlocks] = useState<BlockRecord[]>([]);
  const [reports, setReports] = useState<ReportRecord[]>([]);
  const [isPlatformAdmin, setIsPlatformAdmin] = useState(false);

  // Feedback & Dialogs
  const [copiedId, setCopiedId] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tokensOpen, setTokensOpen] = useState(false);
  const [legalDoc, setLegalDoc] = useState<LegalDocumentType>(null);
  const [deactivateOpen, setDeactivateOpen] = useState(false);
  const [deactivating, setDeactivating] = useState(false);

  useEffect(() => {
    if (profile) {
      setDisplayName(profile.displayName);
      setBio(profile.bio);
      setUserLocation(profile.location);
      setAvatarUrl(profile.avatarUrl);
      setNextUsername(profile.username);
    }
    if (settings) {
      setDiscoverable(settings.discoverable);
      setProfileVisibility(settings.profile_visibility);
      setMessagePermission(settings.message_permission);
      setCallPermission(settings.call_permission ?? profile?.callPermission ?? 'everyone');
      setFirstMessageMode(settings.first_message_mode);
      setOnlineVisibility(settings.online_visibility);
      setReadReceiptsEnabled(settings.read_receipts_enabled);
      setActivityVisibility(settings.activity_visibility);
      setRecommendationEnabled(settings.recommendation_enabled);
      setPresenceStatus(settings.presence_status ?? 'online');
      setMemoryEnabled(settings.memory_enabled !== false);
      setMemorySharedEnabled(settings.memory_shared_enabled !== false);
      setMemoryAutoApprove(settings.memory_auto_approve_high_confidence !== false);
    }
    setSelectedInterestIds(interests.map((item) => item.interestId));
  }, [profile, settings, interests]);

  useEffect(() => {
    if (!menuOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (menuAnchorRef.current && !menuAnchorRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenuOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    window.addEventListener('keydown', handleEscape);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      window.removeEventListener('keydown', handleEscape);
    };
  }, [menuOpen]);

  const loadSafetyLists = useCallback(async () => {
    if (!user) return;
    try {
      const [blockList, reportList] = await Promise.all([
        listMyBlocks(user.uid),
        listMyReports(user.uid),
      ]);
      setBlocks(blockList);
      setReports(reportList);
    } catch {
      // Non-blocking
    }
  }, [user]);

  useEffect(() => {
    void loadSafetyLists();
  }, [loadSafetyLists]);

  useEffect(() => {
    if (!user) {
      setIsPlatformAdmin(false);
      return;
    }
    let active = true;
    void checkPlatformAdminStatus().then((ok) => {
      if (active) setIsPlatformAdmin(ok);
    });
    return () => {
      active = false;
    };
  }, [user]);

  const handleCopyPublicId = async () => {
    if (!profile?.publicId) return;
    try {
      await navigator.clipboard.writeText(profile.publicId);
      setCopiedId(true);
      window.setTimeout(() => setCopiedId(false), 2000);
    } catch {
      // Ignore clipboard failure
    }
  };

  const handleAvatarUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !user) return;
    setError(null);
    setUploadingAvatar(true);
    try {
      const url = await uploadAvatarFile(user.uid, file);
      setAvatarUrl(url);
      setShowUrlInput(false);
      setFeedback('Photo ready. Tap Save changes to update your profile.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to process photo.');
    } finally {
      setUploadingAvatar(false);
      e.target.value = '';
    }
  };

  const handleSaveProfile = async (e: FormEvent) => {
    e.preventDefault();
    if (!user) return;
    setError(null);
    setFeedback(null);

    const parsed = profileUpdateSchema.safeParse({
      displayName,
      bio,
      location: userLocation,
      avatarUrl: avatarUrl.trim(),
    });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? 'Check your profile inputs.');
      return;
    }

    setSavingProfile(true);
    try {
      await saveFullPersonalProfile({
        displayName: parsed.data.displayName,
        bio: parsed.data.bio,
        location: parsed.data.location,
        avatarUrl: parsed.data.avatarUrl,
        coverImageUrl: profile?.coverImageUrl ?? '',
        avatarStoragePath: profile?.avatarStoragePath ?? '',
        coverStoragePath: profile?.coverStoragePath ?? '',
        visibleCommunityIds: profile?.visibleCommunityIds ?? [],
        discoverable: settings?.discoverable ?? profile?.discoverable ?? true,
        profileVisibility: settings?.profile_visibility ?? profile?.profileVisibility ?? 'everyone',
        bioVisibility: settings?.bio_visibility ?? profile?.bioVisibility ?? 'everyone',
        locationVisibility:
          settings?.location_visibility ?? profile?.locationVisibility ?? 'everyone',
        interestsVisibility:
          settings?.interests_visibility ?? profile?.interestsVisibility ?? 'everyone',
        communitiesVisibility:
          settings?.communities_visibility ?? profile?.communitiesVisibility ?? 'everyone',
        onlineVisibility: settings?.online_visibility ?? profile?.onlineVisibility ?? 'everyone',
        activityVisibility: settings?.activity_visibility ?? profile?.activityVisibility ?? true,
        messagePermission: settings?.message_permission ?? profile?.messagePermission ?? 'everyone',
        callPermission: settings?.call_permission ?? profile?.callPermission ?? 'everyone',
        firstMessageMode: settings?.first_message_mode ?? profile?.firstMessageMode ?? 'requests',
        recommendationEnabled:
          settings?.recommendation_enabled ?? profile?.recommendationEnabled ?? true,
      });
      await refreshAccount();
      setFeedback('Profile updated.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update profile.');
    } finally {
      setSavingProfile(false);
    }
  };

  const handleSaveInterests = async () => {
    if (!user) return;
    setError(null);
    setFeedback(null);
    setSavingInterests(true);
    try {
      const existingIds = interests.map((item) => item.interestId);
      await saveUserInterestsSelection(user.uid, selectedInterestIds, existingIds);
      await refreshAccount();
      setFeedback('Interests updated.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update interests.');
    } finally {
      setSavingInterests(false);
    }
  };

  const handleSavePrivacy = async (e: FormEvent) => {
    e.preventDefault();
    if (!user) return;
    setError(null);
    setFeedback(null);
    setSavingPrivacy(true);
    try {
      await saveUserPrivacySettings(user.uid, {
        discoverable,
        profile_visibility: profileVisibility,
        bio_visibility: settings?.bio_visibility ?? 'everyone',
        location_visibility: settings?.location_visibility ?? 'everyone',
        interests_visibility: settings?.interests_visibility ?? 'everyone',
        communities_visibility: settings?.communities_visibility ?? 'everyone',
        message_permission: messagePermission,
        call_permission: callPermission,
        first_message_mode: firstMessageMode,
        online_visibility: onlineVisibility,
        read_receipts_enabled: readReceiptsEnabled,
        activity_visibility: activityVisibility,
        recommendation_enabled: recommendationEnabled,
        theme_preference: preference,
        presence_status: presenceStatus,
        memory_enabled: memoryEnabled,
        memory_shared_enabled: memorySharedEnabled,
        memory_auto_approve_high_confidence: memoryAutoApprove,
      });
      if (profile) {
        await saveFullPersonalProfile({
          displayName: profile.displayName,
          bio: profile.bio,
          location: profile.location,
          avatarUrl: profile.avatarUrl,
          coverImageUrl: profile.coverImageUrl ?? '',
          avatarStoragePath: profile.avatarStoragePath ?? '',
          coverStoragePath: profile.coverStoragePath ?? '',
          visibleCommunityIds: profile.visibleCommunityIds ?? [],
          discoverable,
          profileVisibility,
          bioVisibility: settings?.bio_visibility ?? profile.bioVisibility ?? 'everyone',
          locationVisibility:
            settings?.location_visibility ?? profile.locationVisibility ?? 'everyone',
          interestsVisibility:
            settings?.interests_visibility ?? profile.interestsVisibility ?? 'everyone',
          communitiesVisibility:
            settings?.communities_visibility ?? profile.communitiesVisibility ?? 'everyone',
          onlineVisibility,
          activityVisibility,
          messagePermission,
          callPermission,
          firstMessageMode,
          recommendationEnabled,
        });
      }
      void realtimeManager.setPresencePreference(presenceStatus);
      await refreshAccount();
      setFeedback('Privacy, presence, and memory settings saved.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save privacy settings.');
    } finally {
      setSavingPrivacy(false);
    }
  };

  const handleUsernameRename = async (e: FormEvent) => {
    e.preventDefault();
    if (!profile) return;
    setUsernameError(null);

    const parsed = usernameSchema.safeParse(nextUsername);
    if (!parsed.success) {
      setUsernameError(parsed.error.issues[0]?.message ?? 'Invalid username.');
      return;
    }

    setSavingUsername(true);
    try {
      const availability = await checkServerUsername(parsed.data);
      if (!availability.available && !availability.ownedByCaller) {
        setUsernameError(availability.reason || 'Username is unavailable.');
        setSavingUsername(false);
        return;
      }
      await changeAccountUsername(profile, parsed.data);
      await refreshAccount();
      setUsernameDialogOpen(false);
      setFeedback(`Username updated to @${parsed.data}.`);
    } catch (err) {
      setUsernameError(err instanceof Error ? err.message : 'Unable to change username.');
    } finally {
      setSavingUsername(false);
    }
  };

  const handleUnblock = async (blockedUid: string) => {
    if (!user) return;
    try {
      await unblockUserAccount(user.uid, blockedUid);
      setBlocks((prev) => prev.filter((item) => item.blockedUid !== blockedUid));
      setFeedback('User unblocked.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to unblock user.');
    }
  };

  const handleDeactivate = async () => {
    if (!user) return;
    setDeactivating(true);
    try {
      await setAccountDeactivated(user.uid, true);
      await refreshAccount();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to deactivate account.');
    } finally {
      setDeactivating(false);
      setDeactivateOpen(false);
    }
  };

  const profileDirty =
    displayName.trim() !== (profile?.displayName ?? '') ||
    bio !== (profile?.bio ?? '') ||
    userLocation !== (profile?.location ?? '') ||
    avatarUrl.trim() !== (profile?.avatarUrl ?? '');

  return (
    <div className="mx-auto max-w-[480px] lg:max-w-4xl flex flex-col gap-4">
      {/* Top Identity Hero Card */}
      <Surface padding="none" className="overflow-visible">
        <div className="p-4 sm:p-5 flex items-start justify-between gap-3">
          <div className="flex items-center gap-3.5 min-w-0">
            <label className="relative group cursor-pointer shrink-0">
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp,image/gif"
                onChange={handleAvatarUpload}
                className="sr-only"
              />
              <Avatar
                name={displayName || profile?.displayName || 'RIVEN'}
                src={avatarUrl || profile?.avatarUrl || undefined}
                size="lg"
                className="size-14 text-base transition-transform duration-150 group-hover:scale-[1.03]"
              />
              <span
                aria-hidden="true"
                className="absolute -bottom-0.5 -right-0.5 size-5 rounded-full bg-[var(--riven-accent)] text-[var(--riven-accent-ink)] border-2 border-[var(--riven-bg-surface)] inline-flex items-center justify-center shadow-xs"
              >
                <Camera className="size-2.5" />
              </span>
            </label>

            <div className="min-w-0">
              <h1 className="text-base sm:text-lg font-semibold tracking-tight text-[var(--riven-text-primary)] truncate">
                {displayName || profile?.displayName || 'RIVEN Member'}
              </h1>
              <p className="text-xs font-mono text-[var(--riven-text-muted)] truncate mt-0.5">
                @{profile?.username || 'pending'}
                {user?.email ? ` · ${user.email}` : ''}
              </p>
              {(bio || userLocation) && (
                <p className="mt-1 text-xs text-[var(--riven-text-secondary)] line-clamp-2">
                  {bio || userLocation}
                </p>
              )}
            </div>
          </div>

          {/* Three-dot action menu */}
          <div ref={menuAnchorRef} className="relative shrink-0">
            <button
              type="button"
              onClick={() => setMenuOpen((prev) => !prev)}
              aria-label="Account and appearance menu"
              aria-expanded={menuOpen}
              className="min-h-[44px] min-w-[44px] -mr-2 -mt-1 inline-flex items-center justify-center rounded-[var(--riven-radius-md)] text-[var(--riven-text-secondary)] hover:bg-[var(--riven-bg-subtle)] hover:text-[var(--riven-text-primary)] active:scale-95 transition-all cursor-pointer"
            >
              <MoreVertical className="size-5" aria-hidden="true" />
            </button>

            <AnimatePresence>
              {menuOpen && (
                <motion.div
                  initial={{ opacity: 0, scale: 0.96, y: -6 }}
                  animate={{ opacity: 1, scale: 1, y: 0 }}
                  exit={{ opacity: 0, scale: 0.96, y: -6 }}
                  transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
                  className="absolute right-0 mt-1.5 w-72 z-40 rounded-[var(--riven-radius-lg)] border border-[var(--riven-border)] bg-[var(--riven-bg-surface)] shadow-[var(--riven-shadow-md)] p-2"
                >
                  <div className="flex items-center justify-between px-2.5 py-2 border-b border-[var(--riven-border)] mb-1.5">
                    <span className="text-xs font-medium text-[var(--riven-text-secondary)]">
                      Appearance
                    </span>
                    <ThemeToggle compact />
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      setUsernameError(null);
                      setNextUsername(profile?.username || '');
                      setUsernameDialogOpen(true);
                    }}
                    className="w-full min-h-[40px] px-2.5 rounded-[var(--riven-radius-md)] flex items-center gap-2.5 text-xs font-medium text-[var(--riven-text-primary)] hover:bg-[var(--riven-bg-subtle)] cursor-pointer text-left"
                  >
                    <AtSign className="size-4 text-[var(--riven-text-muted)]" />
                    <span>Change @username</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      setTokensOpen(true);
                    }}
                    className="w-full min-h-[40px] px-2.5 rounded-[var(--riven-radius-md)] flex items-center gap-2.5 text-xs font-medium text-[var(--riven-text-primary)] hover:bg-[var(--riven-bg-subtle)] cursor-pointer text-left"
                  >
                    <Palette className="size-4 text-[var(--riven-text-muted)]" />
                    <span>Design system</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      setLegalDoc('privacy');
                    }}
                    className="w-full min-h-[40px] px-2.5 rounded-[var(--riven-radius-md)] flex items-center gap-2.5 text-xs font-medium text-[var(--riven-text-primary)] hover:bg-[var(--riven-bg-subtle)] cursor-pointer text-left"
                  >
                    <Shield className="size-4 text-[var(--riven-text-muted)]" />
                    <span>Privacy &amp; Terms</span>
                  </button>

                  <div className="my-1.5 border-t border-[var(--riven-border)]" />

                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      setDeactivateOpen(true);
                    }}
                    className="w-full min-h-[40px] px-2.5 rounded-[var(--riven-radius-md)] flex items-center gap-2.5 text-xs font-medium text-[var(--riven-danger)] hover:bg-[var(--riven-danger-soft)] cursor-pointer text-left"
                  >
                    <Power className="size-4" />
                    <span>Deactivate account</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      void logoutUser();
                    }}
                    className="w-full min-h-[40px] px-2.5 rounded-[var(--riven-radius-md)] flex items-center gap-2.5 text-xs font-medium text-[var(--riven-danger)] hover:bg-[var(--riven-danger-soft)] cursor-pointer text-left"
                  >
                    <LogOut className="size-4" />
                    <span>Sign out</span>
                  </button>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </div>

        {/* Permanent ID & Personal Profile Link Strip */}
        {profile?.publicId && (
          <div className="px-4 sm:px-5 py-2.5 border-t border-[var(--riven-border)] bg-[var(--riven-bg-subtle)]/60 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 min-w-0 text-xs">
              <span className="text-[var(--riven-text-muted)]">Permanent ID</span>
              <span aria-hidden="true" className="text-[var(--riven-border-strong)]">
                ·
              </span>
              <span className="font-mono font-semibold text-[var(--riven-text-primary)] tabular-nums truncate">
                {profile.publicId}
              </span>
              <button
                type="button"
                onClick={handleCopyPublicId}
                className="inline-flex items-center gap-1 min-h-[28px] px-2 rounded-[var(--riven-radius-sm)] text-xs font-medium text-[var(--riven-accent)] hover:bg-[var(--riven-accent-soft)] transition-colors cursor-pointer shrink-0"
              >
                {copiedId ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
                <span>{copiedId ? 'Copied' : 'Copy'}</span>
              </button>
            </div>
            <Link
              to="/profile"
              className="text-xs font-medium text-[var(--riven-accent)] hover:underline whitespace-nowrap shrink-0"
            >
              View personal profile
            </Link>
          </div>
        )}
      </Surface>

      {/* Feedback Banners */}
      <AnimatePresence>
        {feedback && (
          <motion.div
            initial={{ opacity: 0, y: -6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.16 }}
            role="status"
            className="px-4 py-2.5 rounded-[var(--riven-radius-md)] border border-[var(--riven-accent)]/40 bg-[var(--riven-accent-soft)] text-xs sm:text-sm text-[var(--riven-text-primary)] flex items-center justify-between gap-3"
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
          </motion.div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {error && (
          <motion.div
            initial={{ opacity: 0, y: -6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.16 }}
            role="alert"
            className="px-4 py-2.5 rounded-[var(--riven-radius-md)] border border-[var(--riven-danger)]/40 bg-[var(--riven-danger-soft)] text-xs sm:text-sm text-[var(--riven-danger)] flex items-center justify-between gap-3"
          >
            <span>{error}</span>
            <button
              type="button"
              onClick={() => setError(null)}
              aria-label="Dismiss error"
              className="p-1 cursor-pointer"
            >
              <X className="size-4" />
            </button>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Animated Segmented Section Navigation */}
      <nav
        aria-label="Profile sections"
        className="grid grid-cols-5 gap-1 p-1 rounded-[var(--riven-radius-md)] bg-[var(--riven-bg-subtle)] border border-[var(--riven-border)]"
      >
        {SECTIONS.map(({ id, label, icon: Icon }) => {
          const active = section === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => setSection(id)}
              className={cn(
                'relative min-h-[38px] sm:min-h-[40px] min-w-0 px-2 rounded-[var(--riven-radius-sm)] flex items-center justify-center gap-1.5',
                'text-xs sm:text-sm font-medium whitespace-nowrap transition-colors cursor-pointer z-0',
                active
                  ? 'text-[var(--riven-text-primary)] font-semibold'
                  : 'text-[var(--riven-text-muted)] hover:text-[var(--riven-text-primary)]'
              )}
            >
              {active && (
                <motion.span
                  layoutId="you-section-active-tab"
                  transition={{ type: 'spring', stiffness: 460, damping: 35 }}
                  className="absolute inset-0 rounded-[var(--riven-radius-sm)] bg-[var(--riven-bg-surface)] shadow-[var(--riven-shadow-sm)] border border-[var(--riven-border)] -z-10"
                />
              )}
              <Icon className="hidden sm:inline-flex size-4 shrink-0" aria-hidden="true" />
              <span className="truncate">{label}</span>
            </button>
          );
        })}
      </nav>

      {/* Active Section Content */}
      <AnimatePresence mode="wait">
        {section === 'profile' && (
          <motion.form
            key="profile"
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
            onSubmit={handleSaveProfile}
            className="flex flex-col gap-4"
          >
            <Surface padding="none" className="divide-y divide-[var(--riven-border)] overflow-hidden">
              {/* Photo Row */}
              <div className="p-4 sm:p-5 flex flex-col gap-3">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <h2 className="text-sm font-semibold text-[var(--riven-text-primary)]">
                      Profile photo
                    </h2>
                    <p className="text-xs text-[var(--riven-text-muted)] mt-0.5">
                      PNG, JPEG, WebP, or GIF
                    </p>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <label className="inline-flex">
                      <input
                        type="file"
                        accept="image/png,image/jpeg,image/webp,image/gif"
                        onChange={handleAvatarUpload}
                        className="sr-only"
                      />
                      <span className="inline-flex items-center gap-1.5 min-h-[36px] px-3 py-1.5 rounded-[var(--riven-radius-sm)] border border-[var(--riven-border)] bg-[var(--riven-bg-subtle)] text-xs font-medium text-[var(--riven-text-primary)] hover:bg-[var(--riven-bg-hover)] active:scale-95 transition-all cursor-pointer">
                        <ImagePlus className="size-3.5" aria-hidden="true" />
                        <span>{uploadingAvatar ? 'Processing...' : 'Upload'}</span>
                      </span>
                    </label>
                    {avatarUrl && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => setAvatarUrl('')}
                        aria-label="Remove profile photo"
                        className="text-[var(--riven-danger)] hover:bg-[var(--riven-danger-soft)]"
                      >
                        <Trash2 className="size-3.5" />
                      </Button>
                    )}
                  </div>
                </div>

                <div>
                  <button
                    type="button"
                    onClick={() => setShowUrlInput((prev) => !prev)}
                    className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--riven-accent)] hover:underline cursor-pointer"
                  >
                    <Link2 className="size-3.5" />
                    <span>{showUrlInput ? 'Hide image URL' : 'Use an image URL instead'}</span>
                  </button>

                  <AnimatePresence initial={false}>
                    {showUrlInput && (
                      <motion.div
                        initial={{ opacity: 0, y: -4 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: -4 }}
                        transition={{ duration: 0.15 }}
                        className="mt-3"
                      >
                        <Input
                          label="Avatar image URL"
                          type="url"
                          placeholder={
                            avatarUrl.startsWith('data:')
                              ? 'Uploaded photo active — paste an HTTPS URL to replace'
                              : 'https://example.com/avatar.jpg'
                          }
                          value={avatarUrl.startsWith('data:') ? '' : avatarUrl}
                          onChange={(e) => setAvatarUrl(e.target.value)}
                        />
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>
              </div>

              {/* Public Details */}
              <div className="p-4 sm:p-5 flex flex-col gap-4">
                <Input
                  label="Display name"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  leftAdornment={<UserIcon className="size-4" />}
                />

                <div className="flex flex-col gap-1.5">
                  <div className="flex items-center justify-between">
                    <label
                      htmlFor="you-bio"
                      className="text-sm font-medium text-[var(--riven-text-primary)]"
                    >
                      Bio
                    </label>
                    <span className="text-xs font-mono tabular-nums text-[var(--riven-text-muted)]">
                      {bio.length}/280
                    </span>
                  </div>
                  <textarea
                    id="you-bio"
                    rows={3}
                    maxLength={280}
                    placeholder="Share what you are exploring, building, or discussing..."
                    value={bio}
                    onChange={(e) => setBio(e.target.value)}
                    className="w-full px-3 py-2 rounded-[var(--riven-radius-md)] border border-[var(--riven-border)] bg-[var(--riven-bg-surface)] text-sm text-[var(--riven-text-primary)] placeholder:text-[var(--riven-text-muted)] focus:outline-none focus:border-[var(--riven-accent)]"
                  />
                </div>

                <Input
                  label="General location"
                  placeholder="City, region, or time zone"
                  value={userLocation}
                  onChange={(e) => setUserLocation(e.target.value)}
                  leftAdornment={<MapPin className="size-4" />}
                />
              </div>

              {/* Username Row */}
              <button
                type="button"
                onClick={() => {
                  setUsernameError(null);
                  setNextUsername(profile?.username || '');
                  setUsernameDialogOpen(true);
                }}
                className="w-full min-h-[54px] px-4 sm:px-5 py-3 flex items-center justify-between gap-3 hover:bg-[var(--riven-bg-subtle)] transition-colors cursor-pointer text-left"
              >
                <div className="min-w-0">
                  <p className="text-xs text-[var(--riven-text-muted)]">Username handle</p>
                  <p className="text-sm font-mono font-medium text-[var(--riven-text-primary)] truncate mt-0.5">
                    @{profile?.username || 'pending'}
                  </p>
                </div>
                <span className="inline-flex items-center gap-1 text-xs font-medium text-[var(--riven-accent)] shrink-0">
                  <span>Change</span>
                  <ChevronRight className="size-4" />
                </span>
              </button>
            </Surface>

            {/* Save CTA */}
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5">
              <p className="text-xs text-[var(--riven-text-muted)]">
                {profileDirty
                  ? 'You have unsaved profile changes.'
                  : 'All profile details are up to date.'}
              </p>
              <Button
                type="submit"
                size="md"
                loading={savingProfile}
                className="w-full sm:w-auto min-h-[44px]"
              >
                Save changes
              </Button>
            </div>
          </motion.form>
        )}

        {section === 'interests' && (
          <motion.div
            key="interests"
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
          >
            <Surface padding="md" className="flex flex-col gap-5">
              <div className="pb-4 border-b border-[var(--riven-border)] flex items-center justify-between gap-3">
                <div>
                  <h2 className="text-base font-semibold text-[var(--riven-text-primary)]">
                    Topics &amp; Interests
                  </h2>
                  <p className="text-xs text-[var(--riven-text-muted)] mt-0.5">
                    Guides community discovery and people suggestions.
                  </p>
                </div>
                <span className="text-xs font-mono tabular-nums text-[var(--riven-text-secondary)] shrink-0">
                  {selectedInterestIds.length} selected
                </span>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                {CURATED_INTERESTS.map((topic) => {
                  const selected = selectedInterestIds.includes(topic.id);
                  return (
                    <motion.button
                      key={topic.id}
                      type="button"
                      whileTap={{ scale: 0.97 }}
                      aria-pressed={selected}
                      onClick={() =>
                        setSelectedInterestIds((prev) =>
                          prev.includes(topic.id)
                            ? prev.filter((item) => item !== topic.id)
                            : [...prev, topic.id]
                        )
                      }
                      className={cn(
                        'min-h-[48px] px-3 py-2.5 rounded-[var(--riven-radius-md)] border text-left text-xs font-medium flex items-center justify-between gap-2 cursor-pointer transition-colors',
                        selected
                          ? 'border-[var(--riven-accent)] bg-[var(--riven-accent-soft)] text-[var(--riven-text-primary)]'
                          : 'border-[var(--riven-border)] bg-[var(--riven-bg-surface)] text-[var(--riven-text-secondary)] hover:bg-[var(--riven-bg-subtle)]'
                      )}
                    >
                      <span className="truncate">{topic.label}</span>
                      {selected && (
                        <Check className="size-3.5 text-[var(--riven-accent)] shrink-0" />
                      )}
                    </motion.button>
                  );
                })}
              </div>

              <div className="flex justify-end pt-1">
                <Button
                  type="button"
                  size="md"
                  loading={savingInterests}
                  onClick={handleSaveInterests}
                  className="w-full sm:w-auto min-h-[44px]"
                >
                  Save interests
                </Button>
              </div>
            </Surface>
          </motion.div>
        )}

        {section === 'preferences' && (
          <motion.div
            key="preferences"
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
            className="flex flex-col gap-4"
          >
            {activePrefPanel === null ? (
              <>
                <div className="flex flex-col gap-1.5">
                  <p className="px-1 text-[11px] font-semibold uppercase tracking-wider text-[var(--riven-text-muted)]">
                    Look &amp; feel
                  </p>
                  <Surface padding="none" className="overflow-hidden border-[var(--riven-border-hairline)] sm:border-[var(--riven-border)]">
                    {[
                      {
                        id: 'appearance' as const,
                        label: 'Appearance & theme',
                        desc: 'Light, dark, and accent colors',
                        Icon: Palette,
                      },
                      {
                        id: 'atmospheres' as const,
                        label: 'Chat atmospheres',
                        desc: 'Custom backgrounds, bubbles & tones per chat',
                        Icon: Sparkles,
                      },
                    ].map((row, idx) => (
                      <button
                        key={row.id}
                        type="button"
                        onClick={() => setActivePrefPanel(row.id)}
                        className={cn(
                          'w-full px-4 py-3.5 flex items-center gap-3 text-left hover:bg-[var(--riven-bg-subtle)]/70 active:scale-[0.992] transition-all cursor-pointer',
                          idx > 0 && 'border-t border-[var(--riven-border-hairline)]'
                        )}
                      >
                        <span className="size-9 rounded-[var(--riven-radius-md)] bg-[var(--riven-accent-soft)] text-[var(--riven-accent)] inline-flex items-center justify-center shrink-0">
                          <row.Icon className="size-4" aria-hidden="true" />
                        </span>
                        <span className="flex-1 min-w-0">
                          <span className="block text-sm font-semibold text-[var(--riven-text-primary)] truncate">
                            {row.label}
                          </span>
                          <span className="block text-xs text-[var(--riven-text-muted)] truncate">
                            {row.desc}
                          </span>
                        </span>
                        <ChevronRight className="size-4 text-[var(--riven-text-muted)] shrink-0" aria-hidden="true" />
                      </button>
                    ))}
                  </Surface>
                </div>

                <div className="flex flex-col gap-1.5">
                  <p className="px-1 text-[11px] font-semibold uppercase tracking-wider text-[var(--riven-text-muted)]">
                    Interaction &amp; accounts
                  </p>
                  <Surface padding="none" className="overflow-hidden border-[var(--riven-border-hairline)] sm:border-[var(--riven-border)]">
                    {[
                      {
                        id: 'gestures' as const,
                        label: 'Touch gestures',
                        desc: 'Swipes, pull-to-refresh & haptics',
                        Icon: Hand,
                      },
                      {
                        id: 'shortcuts' as const,
                        label: 'Floating Assistant & Memory',
                        desc: 'Shortcut position and quick actions',
                        Icon: SlidersHorizontal,
                      },
                      {
                        id: 'notifications' as const,
                        label: 'Notifications',
                        desc: 'Alerts, previews & quiet hours',
                        Icon: Bell,
                      },
                      {
                        id: 'accounts' as const,
                        label: 'Connected accounts',
                        desc: 'Switch profiles and manage sessions',
                        Icon: Users,
                      },
                    ].map((row, idx) => (
                      <button
                        key={row.id}
                        type="button"
                        onClick={() => setActivePrefPanel(row.id)}
                        className={cn(
                          'w-full px-4 py-3.5 flex items-center gap-3 text-left hover:bg-[var(--riven-bg-subtle)]/70 active:scale-[0.992] transition-all cursor-pointer',
                          idx > 0 && 'border-t border-[var(--riven-border-hairline)]'
                        )}
                      >
                        <span className="size-9 rounded-[var(--riven-radius-md)] bg-[var(--riven-bg-subtle)] text-[var(--riven-text-secondary)] inline-flex items-center justify-center shrink-0">
                          <row.Icon className="size-4" aria-hidden="true" />
                        </span>
                        <span className="flex-1 min-w-0">
                          <span className="block text-sm font-semibold text-[var(--riven-text-primary)] truncate">
                            {row.label}
                          </span>
                          <span className="block text-xs text-[var(--riven-text-muted)] truncate">
                            {row.desc}
                          </span>
                        </span>
                        <ChevronRight className="size-4 text-[var(--riven-text-muted)] shrink-0" aria-hidden="true" />
                      </button>
                    ))}
                  </Surface>
                </div>
              </>
            ) : (
              <motion.div
                key={activePrefPanel}
                initial={{ opacity: 0, x: 12 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -8 }}
                transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
                className="flex flex-col gap-3"
              >
                <button
                  type="button"
                  onClick={() => setActivePrefPanel(null)}
                  className="self-start min-h-[36px] px-2 -ml-2 rounded-[var(--riven-radius-md)] inline-flex items-center gap-1 text-xs font-semibold text-[var(--riven-accent)] hover:bg-[var(--riven-accent-soft)] cursor-pointer transition-colors"
                >
                  <ChevronLeft className="size-4" aria-hidden="true" />
                  <span>All preferences</span>
                </button>
                {activePrefPanel === 'appearance' && (
                  <AppearanceSettingsPanel uid={user?.uid ?? ''} onSynced={refreshAccount} />
                )}
                {activePrefPanel === 'atmospheres' && (
                  <ChatAtmospheresSettingsPanel uid={user?.uid ?? ''} />
                )}
                {activePrefPanel === 'gestures' && <GestureSettingsPanel />}
                {activePrefPanel === 'shortcuts' && (
                  <ShortcutsSettingsPanel
                    uid={user?.uid ?? ''}
                    settings={settings}
                    onSaved={refreshAccount}
                  />
                )}
                {activePrefPanel === 'notifications' && (
                  <NotificationSettingsPanel
                    uid={user?.uid ?? ''}
                    settings={settings}
                    onSaved={refreshAccount}
                  />
                )}
                {activePrefPanel === 'accounts' && <AccountsSettingsPanel />}
              </motion.div>
            )}
          </motion.div>
        )}

        {section === 'privacy' && (
          <motion.div
            key="privacy"
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
            className="flex flex-col gap-5"
          >
            <Surface padding="md" className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-[var(--riven-accent)]/30 bg-[var(--riven-accent-soft)]/50">
              <div className="flex items-start gap-3 min-w-0">
                <Shield className="size-5 text-[var(--riven-accent)] shrink-0 mt-0.5" aria-hidden="true" />
                <div className="min-w-0">
                  <h2 className="text-sm font-semibold text-[var(--riven-text-primary)]">
                    Privacy &amp; Data Dashboard
                  </h2>
                  <p className="text-xs text-[var(--riven-text-secondary)] mt-0.5">
                    Review your 24-category data inventory, download a copy of your data, manage active Moments &amp; AI memory, or delete your account.
                  </p>
                </div>
              </div>
              <Link
                to="/privacy"
                className="inline-flex items-center justify-center gap-1.5 min-h-[40px] px-4 rounded-[var(--riven-radius-md)] bg-[var(--riven-accent)] text-[var(--riven-accent-ink)] text-xs font-semibold hover:opacity-95 whitespace-nowrap shrink-0"
              >
                <span>Open dashboard</span>
                <ChevronRight className="size-3.5" aria-hidden="true" />
              </Link>
            </Surface>

            <form onSubmit={handleSavePrivacy} className="flex flex-col gap-5">
            <Surface padding="md" className="flex flex-col gap-5">
              <div className="pb-4 border-b border-[var(--riven-border)] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <h2 className="text-base font-semibold text-[var(--riven-text-primary)]">
                    Discovery &amp; Messaging
                  </h2>
                  <p className="text-xs text-[var(--riven-text-muted)] mt-0.5">
                    Control who can find you and how new messages arrive.
                  </p>
                </div>
                <ThemeToggle compact />
              </div>

              <div className="divide-y divide-[var(--riven-border)]">
                <Toggle
                  checked={discoverable}
                  onChange={setDiscoverable}
                  label="Discoverable by @username and RVN- ID"
                  description="Controls whether you appear in people search."
                />
                <Toggle
                  checked={recommendationEnabled}
                  onChange={setRecommendationEnabled}
                  label="People recommendations"
                  description="Allow explainable shared-interest suggestions."
                />
                <Toggle
                  checked={readReceiptsEnabled}
                  onChange={setReadReceiptsEnabled}
                  label="Read receipts"
                  description="Share when you have read messages."
                />
                <Toggle
                  checked={activityVisibility}
                  onChange={setActivityVisibility}
                  label="Activity visibility"
                  description="Show basic participation indicators in shared spaces."
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-4 border-t border-[var(--riven-border)]">
                <div className="flex flex-col gap-1.5">
                  <label className="text-xs font-medium text-[var(--riven-text-primary)]">
                    Who can message you
                  </label>
                  <select
                    value={messagePermission}
                    onChange={(e) => setMessagePermission(e.target.value as MessagePermission)}
                    className="min-h-[44px] px-3 rounded-[var(--riven-radius-md)] border border-[var(--riven-border)] bg-[var(--riven-bg-surface)] text-sm text-[var(--riven-text-primary)]"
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
                    className="min-h-[44px] px-3 rounded-[var(--riven-radius-md)] border border-[var(--riven-border)] bg-[var(--riven-bg-surface)] text-sm text-[var(--riven-text-primary)]"
                  >
                    <option value="requests">Message Requests</option>
                    <option value="direct">Main Inbox directly</option>
                  </select>
                </div>

                <div className="flex flex-col gap-1.5">
                  <label className="text-xs font-medium text-[var(--riven-text-primary)]">
                    Profile visibility
                  </label>
                  <select
                    value={profileVisibility}
                    onChange={(e) => setProfileVisibility(e.target.value as ProfileVisibility)}
                    className="min-h-[44px] px-3 rounded-[var(--riven-radius-md)] border border-[var(--riven-border)] bg-[var(--riven-bg-surface)] text-sm text-[var(--riven-text-primary)]"
                  >
                    <option value="everyone">Everyone</option>
                    <option value="communities">Shared communities</option>
                    <option value="nobody">Private</option>
                  </select>
                </div>

                <div className="flex flex-col gap-1.5">
                  <label className="text-xs font-medium text-[var(--riven-text-primary)]">
                    Who can call you
                  </label>
                  <select
                    value={callPermission}
                    onChange={(e) => setCallPermission(e.target.value as CallPermission)}
                    className="min-h-[44px] px-3 rounded-[var(--riven-radius-md)] border border-[var(--riven-border)] bg-[var(--riven-bg-surface)] text-sm text-[var(--riven-text-primary)]"
                  >
                    <option value="everyone">Everyone</option>
                    <option value="conversations">Existing conversations only</option>
                    <option value="nobody">Nobody</option>
                  </select>
                </div>

                <div className="flex flex-col gap-1.5">
                  <label className="text-xs font-medium text-[var(--riven-text-primary)]">
                    Online status visibility
                  </label>
                  <select
                    value={onlineVisibility}
                    onChange={(e) => setOnlineVisibility(e.target.value as OnlineVisibility)}
                    className="min-h-[44px] px-3 rounded-[var(--riven-radius-md)] border border-[var(--riven-border)] bg-[var(--riven-bg-surface)] text-sm text-[var(--riven-text-primary)]"
                  >
                    <option value="everyone">Everyone</option>
                    <option value="communities">Shared communities</option>
                    <option value="nobody">Hidden</option>
                  </select>
                </div>
              </div>

              <div className="pt-4 border-t border-[var(--riven-border)] flex flex-col gap-4">
                <div className="flex items-center gap-2">
                  <Bell className="size-4 text-[var(--riven-accent)]" aria-hidden="true" />
                  <div>
                    <h3 className="text-sm font-semibold text-[var(--riven-text-primary)]">
                      Presence &amp; Notifications
                    </h3>
                    <p className="text-xs text-[var(--riven-text-muted)]">
                      Set your live availability and choose which events notify you.
                    </p>
                  </div>
                </div>

                <div className="flex flex-col gap-1.5 sm:max-w-xs">
                  <label className="text-xs font-medium text-[var(--riven-text-primary)]">
                    Current availability status
                  </label>
                  <select
                    value={presenceStatus}
                    onChange={(e) => {
                      const nextPref = e.target.value as UserPresencePreference;
                      setPresenceStatus(nextPref);
                      void realtimeManager.setPresencePreference(nextPref);
                    }}
                    className="min-h-[44px] px-3 rounded-[var(--riven-radius-md)] border border-[var(--riven-border)] bg-[var(--riven-bg-surface)] text-sm text-[var(--riven-text-primary)]"
                  >
                    <option value="online">Online</option>
                    <option value="away">Away</option>
                    <option value="dnd">Do not disturb</option>
                    <option value="invisible">Invisible (appear offline)</option>
                  </select>
                </div>

                <div className="rounded-[var(--riven-radius-md)] border border-[var(--riven-border)] bg-[var(--riven-bg-subtle)]/60 p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div className="flex items-start gap-2">
                    <Bell className="size-4 text-[var(--riven-accent)] shrink-0 mt-0.5" />
                    <p className="text-xs text-[var(--riven-text-secondary)]">
                      Notification categories, preview privacy, quiet hours, sound, and registered devices are managed under <span className="font-semibold text-[var(--riven-text-primary)]">Prefs</span>.
                    </p>
                  </div>
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={() => setSection('preferences')}
                    className="shrink-0"
                  >
                    Open Prefs
                  </Button>
                </div>
              </div>

              <div className="pt-4 border-t border-[var(--riven-border)] flex flex-col gap-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Brain className="size-4 text-[var(--riven-accent)]" aria-hidden="true" />
                    <div>
                      <h3 className="text-sm font-semibold text-[var(--riven-text-primary)]">
                        Conversation Memory &amp; AI
                      </h3>
                      <p className="text-xs text-[var(--riven-text-muted)]">
                        Control automatic memory extraction from authorized chats.
                      </p>
                    </div>
                  </div>
                  <Link
                    to="/memory"
                    className="text-xs font-medium text-[var(--riven-accent)] hover:underline whitespace-nowrap shrink-0"
                  >
                    Open Memory
                  </Link>
                </div>

                <div className="divide-y divide-[var(--riven-border)]">
                  <Toggle
                    checked={memoryEnabled}
                    onChange={setMemoryEnabled}
                    label="Enable Conversation Memory"
                    description="Extract decisions, commitments, tasks, and dates from your chats."
                  />
                  <Toggle
                    checked={memorySharedEnabled}
                    onChange={setMemorySharedEnabled}
                    label="Allow shared group memories"
                    description="Create and query shared memories inside active group chats."
                  />
                  <Toggle
                    checked={memoryAutoApprove}
                    onChange={setMemoryAutoApprove}
                    label="Auto-approve high-confidence facts"
                    description="Uncertain plans and suggestions still require manual review."
                  />
                </div>
              </div>

              <div className="flex justify-end pt-1">
                <Button
                  type="submit"
                  size="md"
                  loading={savingPrivacy}
                  className="w-full sm:w-auto min-h-[44px]"
                >
                  Save privacy settings
                </Button>
              </div>
              </Surface>
            </form>
            {user && (
              <OfflineSettingsPanel
                ownerUid={user.uid}
                senderName={profile?.displayName || profile?.username || 'Member'}
                readReceiptsEnabled={readReceiptsEnabled}
              />
            )}
          </motion.div>
        )}

        {section === 'safety' && (
          <motion.div
            key="safety"
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
            className="flex flex-col gap-5"
          >
            <Surface padding="md" className="flex flex-col gap-5">
              <div>
                <h2 className="text-base font-semibold text-[var(--riven-text-primary)]">
                  Blocked accounts ({blocks.length})
                </h2>
                {blocks.length === 0 ? (
                  <p className="mt-1.5 text-xs text-[var(--riven-text-muted)]">
                    You have not blocked any accounts.
                  </p>
                ) : (
                  <ul className="mt-2 divide-y divide-[var(--riven-border)]">
                    {blocks.map((b) => (
                      <li key={b.id} className="py-3 flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <p className="text-xs font-mono text-[var(--riven-text-primary)] truncate">
                            {b.blockedUid}
                          </p>
                          {b.reason && (
                            <p className="text-[11px] text-[var(--riven-text-muted)] truncate">
                              {b.reason}
                            </p>
                          )}
                        </div>
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() => void handleUnblock(b.blockedUid)}
                        >
                          Unblock
                        </Button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              <div className="pt-5 border-t border-[var(--riven-border)]">
                <div className="flex items-center gap-2">
                  <Flag className="size-4 text-[var(--riven-accent)]" aria-hidden="true" />
                  <h2 className="text-base font-semibold text-[var(--riven-text-primary)]">
                    Submitted reports ({reports.length})
                  </h2>
                </div>
                {reports.length === 0 ? (
                  <p className="mt-1.5 text-xs text-[var(--riven-text-muted)]">
                    No abuse reports submitted.
                  </p>
                ) : (
                  <ul className="mt-2 divide-y divide-[var(--riven-border)]">
                    {reports.map((r) => (
                      <li key={r.id} className="py-3 flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <p className="text-xs font-medium text-[var(--riven-text-primary)] truncate">
                            {r.reason}
                          </p>
                          <p className="text-[11px] font-mono text-[var(--riven-text-muted)] truncate">
                            {r.referenceType} · {r.referenceId}
                          </p>
                        </div>
                        <span className="text-xs font-mono text-[var(--riven-text-secondary)] shrink-0">
                          {r.status}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              {isPlatformAdmin && (
                <div className="pt-5 border-t border-[var(--riven-border)] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="min-w-0">
                    <h2 className="text-sm font-semibold text-[var(--riven-text-primary)]">
                      Platform Moderation Console
                    </h2>
                    <p className="text-xs text-[var(--riven-text-secondary)] mt-0.5">
                      Review platform reports, enforce account actions, and handle suspension appeals.
                    </p>
                  </div>
                  <Link
                    to="/admin/moderation"
                    className="inline-flex items-center justify-center gap-1.5 min-h-[38px] px-3.5 rounded-[var(--riven-radius-md)] bg-[var(--riven-accent)] text-[var(--riven-accent-ink)] text-xs font-semibold hover:opacity-95 whitespace-nowrap shrink-0"
                  >
                    <span>Open console</span>
                    <ChevronRight className="size-3.5" aria-hidden="true" />
                  </Link>
                </div>
              )}

              <div className="pt-5 border-t border-[var(--riven-border)] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    variant="ghost"
                    size="sm"
                    leftIcon={<Palette className="size-3.5" />}
                    onClick={() => setTokensOpen(true)}
                  >
                    Design system
                  </Button>
                  <Button variant="ghost" size="sm" onClick={() => setLegalDoc('terms')}>
                    Terms
                  </Button>
                  <Button variant="ghost" size="sm" onClick={() => setLegalDoc('privacy')}>
                    Privacy
                  </Button>
                </div>
                <Button
                  variant="danger"
                  size="sm"
                  leftIcon={<Power className="size-3.5" />}
                  onClick={() => setDeactivateOpen(true)}
                >
                  Deactivate account
                </Button>
              </div>
            </Surface>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Username Rename Dialog */}
      <Dialog
        open={usernameDialogOpen}
        onClose={() => setUsernameDialogOpen(false)}
        title="Change your @username"
        description="Previous usernames are placed into a 14-day anti-impersonation cooldown. Changes are limited to once every 7 days."
      >
        <form onSubmit={handleUsernameRename} className="flex flex-col gap-4">
          {usernameError && (
            <div
              role="alert"
              className="p-3 rounded-[var(--riven-radius-md)] border border-[var(--riven-danger)]/40 bg-[var(--riven-danger)]/10 text-xs text-[var(--riven-danger)]"
            >
              {usernameError}
            </div>
          )}
          <Input
            label="New username"
            value={nextUsername}
            onChange={(e) =>
              setNextUsername(e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, ''))
            }
            leftAdornment={<AtSign className="size-4" />}
            hint="3–24 lowercase letters, numbers, or underscores."
          />
          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="secondary"
              onClick={() => setUsernameDialogOpen(false)}
            >
              Cancel
            </Button>
            <Button type="submit" loading={savingUsername}>
              Update username
            </Button>
          </div>
        </form>
      </Dialog>

      {/* Deactivate Confirmation Dialog */}
      <Dialog
        open={deactivateOpen}
        onClose={() => setDeactivateOpen(false)}
        title="Deactivate your RIVEN account?"
        description="Your profile will be hidden from discovery and protected features until you sign back in and reactivate it."
        footer={
          <div className="flex items-center gap-2">
            <Button variant="secondary" size="sm" onClick={() => setDeactivateOpen(false)}>
              Cancel
            </Button>
            <Button variant="danger" size="sm" loading={deactivating} onClick={handleDeactivate}>
              Confirm deactivation
            </Button>
          </div>
        }
      >
        <p className="text-sm text-[var(--riven-text-secondary)]">
          Your permanent user ID (<span className="font-mono">{profile?.publicId}</span>) and
          reserved <span className="font-mono">@{profile?.username}</span> remain preserved while
          deactivated.
        </p>
      </Dialog>

      {/* Design System Dialog */}
      <Dialog
        open={tokensOpen}
        onClose={() => setTokensOpen(false)}
        title="RIVEN Design System Tokens"
        description="Semantic palette, typography scale, spacing, and radii defined in src/index.css."
        footer={
          <Button variant="secondary" size="sm" onClick={() => setTokensOpen(false)}>
            Close
          </Button>
        }
      >
        <div className="flex flex-col gap-4">
          <div>
            <p className="text-xs font-semibold text-[var(--riven-text-primary)] mb-2">
              Typography Pairing
            </p>
            <p className="text-xs text-[var(--riven-text-secondary)]">
              Display: {DESIGN_TOKENS.typography.displayFont} · Body:{' '}
              {DESIGN_TOKENS.typography.bodyFont} · Mono: {DESIGN_TOKENS.typography.monoFont}
            </p>
          </div>
          <div>
            <p className="text-xs font-semibold text-[var(--riven-text-primary)] mb-2">
              Type Scale
            </p>
            <ul className="divide-y divide-[var(--riven-border)] border border-[var(--riven-border)] rounded-[var(--riven-radius-md)]">
              {DESIGN_TOKENS.typography.scale.map((item) => (
                <li
                  key={item.token}
                  className="px-3 py-2 flex items-center justify-between text-xs font-mono tabular-nums"
                >
                  <span className="text-[var(--riven-text-primary)]">{item.token}</span>
                  <span className="text-[var(--riven-text-muted)]">
                    {item.size} / {item.lineHeight} · w{item.weight}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </Dialog>

      <LegalDialog docType={legalDoc} onClose={() => setLegalDoc(null)} />
    </div>
  );
}
