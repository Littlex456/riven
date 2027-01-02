import { useCallback, useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Navigate, useLocation } from 'react-router-dom';
import {
  AtSign,
  Camera,
  Check,
  CheckCircle2,
  Fingerprint,
  ImagePlus,
  Link2,
  LogOut,
  MapPin,
  MoreVertical,
  RefreshCw,
  Trash2,
  User as UserIcon,
  X,
} from 'lucide-react';
import { useFirebase } from '../../app/providers/FirebaseProvider';
import { useTheme } from '../../app/providers/ThemeProvider';
import { LoadingState } from '../../components/feedback/LoadingState';
import { BrandWordmark } from '../../components/shared/BrandWordmark';
import { ThemeToggle } from '../../components/shared/ThemeToggle';
import { Avatar } from '../../components/ui/Avatar';
import { Button } from '../../components/ui/Button';
import { Input } from '../../components/ui/Input';
import { Surface } from '../../components/ui/Surface';
import { Toggle } from '../../components/ui/Toggle';
import { CURATED_INTERESTS } from '../../constants/interests';
import { useDocumentTitle } from '../../hooks/useDocumentTitle';
import { cn } from '../../lib/utilities/cn';
import { profileUpdateSchema, usernameSchema } from '../../lib/validation/primitives';
import { logoutUser } from '../../services/authService';
import {
  changeAccountUsername,
  checkServerUsername,
  completeUserOnboarding,
  requestServerPublicId,
  reserveInitialIdentity,
  saveUserInterestsSelection,
  saveUserPrivacySettings,
  updateOnboardingProfile,
  uploadAvatarFile,
} from '../../services/identityService';
import type {
  FirstMessageMode,
  MessagePermission,
  OnlineVisibility,
  ProfileVisibility,
} from '../../types/domain';

const STEPS = [
  { num: 1, title: 'Identity', subtitle: 'Name, @username & RVN ID' },
  { num: 2, title: 'Profile', subtitle: 'Avatar, bio & location' },
  { num: 3, title: 'Interests', subtitle: 'Topics for discovery' },
  { num: 4, title: 'Privacy', subtitle: 'Search & messaging rules' },
  { num: 5, title: 'Review', subtitle: 'Confirm and finish' },
] as const;

function getSafeReturnPath(state: unknown): string {
  if (
    typeof state === 'object' &&
    state !== null &&
    'from' in state &&
    typeof (state as { from: unknown }).from === 'string'
  ) {
    const candidate = (state as { from: string }).from;
    if (candidate.startsWith('/') && !candidate.startsWith('//')) {
      return candidate;
    }
  }
  return '/';
}

export function OnboardingPage() {
  useDocumentTitle('Account setup');
  const location = useLocation();
  const { user, profile, settings, interests, accountGate, refreshAccount } = useFirebase();
  const { preference } = useTheme();

  const initializedRef = useRef(false);
  const publicIdRequestedRef = useRef(false);
  const [step, setStep] = useState<number>(1);
  const [direction, setDirection] = useState<number>(1);
  const [menuOpen, setMenuOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // Step 1: Identity
  const [displayName, setDisplayName] = useState('');
  const [username, setUsername] = useState('');
  const [publicId, setPublicId] = useState('');
  const [publicIdLoading, setPublicIdLoading] = useState(false);
  const [publicIdError, setPublicIdError] = useState<string | null>(null);
  const [usernameStatus, setUsernameStatus] = useState<{
    state: 'idle' | 'checking' | 'available' | 'unavailable';
    message?: string;
  }>({ state: 'idle' });

  // Step 2: Profile
  const [avatarUrl, setAvatarUrl] = useState('');
  const [showUrlInput, setShowUrlInput] = useState(false);
  const [bio, setBio] = useState('');
  const [userLocation, setUserLocation] = useState('');
  const [uploadingAvatar, setUploadingAvatar] = useState(false);

  // Step 3: Interests
  const [selectedInterestIds, setSelectedInterestIds] = useState<string[]>([]);

  // Step 4: Privacy
  const [discoverable, setDiscoverable] = useState(true);
  const [profileVisibility, setProfileVisibility] = useState<ProfileVisibility>('everyone');
  const [messagePermission, setMessagePermission] = useState<MessagePermission>('everyone');
  const [firstMessageMode, setFirstMessageMode] = useState<FirstMessageMode>('requests');
  const [onlineVisibility, setOnlineVisibility] = useState<OnlineVisibility>('everyone');
  const [readReceiptsEnabled, setReadReceiptsEnabled] = useState(true);
  const [activityVisibility, setActivityVisibility] = useState(true);
  const [recommendationEnabled, setRecommendationEnabled] = useState(true);

  const navigateStep = useCallback(
    (nextStep: number) => {
      setDirection(nextStep >= step ? 1 : -1);
      setStep(nextStep);
    },
    [step]
  );

  useEffect(() => {
    if (accountGate !== 'onboarding' || initializedRef.current) return;
    initializedRef.current = true;

    if (profile) {
      setStep(Math.min(5, Math.max(1, profile.onboardingStep || 1)));
      setDisplayName(profile.displayName || user?.displayName || '');
      setUsername(profile.username || '');
      setPublicId(profile.publicId || '');
      setAvatarUrl(profile.avatarUrl || user?.photoURL || '');
      setBio(profile.bio || '');
      setUserLocation(profile.location || '');
    } else if (user) {
      setStep(1);
      setDisplayName(user.displayName || '');
      setAvatarUrl(user.photoURL || '');
    }

    if (settings) {
      setDiscoverable(settings.discoverable);
      setProfileVisibility(settings.profile_visibility);
      setMessagePermission(settings.message_permission);
      setFirstMessageMode(settings.first_message_mode);
      setOnlineVisibility(settings.online_visibility);
      setReadReceiptsEnabled(settings.read_receipts_enabled);
      setActivityVisibility(settings.activity_visibility);
      setRecommendationEnabled(settings.recommendation_enabled);
    }

    if (interests.length > 0) {
      setSelectedInterestIds(interests.map((item) => item.interestId));
    }
  }, [accountGate, profile, settings, interests, user]);

  useEffect(() => {
    if (!menuOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenuOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [menuOpen]);

  const fetchPublicId = useCallback(async () => {
    if (!user) return;
    setPublicIdLoading(true);
    setPublicIdError(null);
    try {
      const res = await requestServerPublicId();
      setPublicId(res.publicId);
    } catch (err) {
      setPublicIdError(
        err instanceof Error
          ? err.message
          : 'Unable to generate your permanent public ID. Try again.'
      );
    } finally {
      setPublicIdLoading(false);
    }
  }, [user]);

  useEffect(() => {
    if (accountGate !== 'onboarding' || !user) return;
    if (profile?.publicId) {
      setPublicId(profile.publicId);
      return;
    }
    if (publicId || publicIdRequestedRef.current) return;
    publicIdRequestedRef.current = true;
    void fetchPublicId();
  }, [accountGate, user, profile?.publicId, publicId, fetchPublicId]);

  // Debounced username availability check
  useEffect(() => {
    const normalized = username.trim().toLowerCase();
    if (!normalized) {
      setUsernameStatus({ state: 'idle' });
      return;
    }

    const parsed = usernameSchema.safeParse(normalized);
    if (!parsed.success) {
      setUsernameStatus({
        state: 'unavailable',
        message: parsed.error.issues[0]?.message ?? 'Invalid username format.',
      });
      return;
    }

    if (profile && normalized === profile.username) {
      setUsernameStatus({ state: 'available', message: 'Your reserved username.' });
      return;
    }

    setUsernameStatus({ state: 'checking', message: 'Checking availability...' });
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      try {
        const res = await checkServerUsername(normalized);
        if (cancelled) return;
        if (res.available) {
          setUsernameStatus({
            state: 'available',
            message: res.ownedByCaller
              ? 'Your reserved username.'
              : `@${res.normalized} is available.`,
          });
        } else {
          setUsernameStatus({
            state: 'unavailable',
            message: res.reason || 'That username is not available.',
          });
        }
      } catch (err) {
        if (cancelled) return;
        setUsernameStatus({
          state: 'unavailable',
          message:
            err instanceof Error && err.message.trim().length > 0
              ? err.message
              : 'Unable to check username availability right now.',
        });
      }
    }, 350);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [username, profile]);

  if (accountGate === 'loading') {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[var(--riven-bg-canvas)]">
        <LoadingState label="Preparing your onboarding..." />
      </div>
    );
  }

  if (accountGate === 'signed_out') return <Navigate to="/welcome" replace />;
  if (accountGate === 'unverified') return <Navigate to="/auth/verify-email" replace />;
  if (accountGate === 'restricted') return <Navigate to="/auth/status" replace />;
  if (accountGate === 'active') return <Navigate to={getSafeReturnPath(location.state)} replace />;

  const handleStep1Submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!user) return;
    setError(null);

    const trimmedName = displayName.trim();
    if (!trimmedName || trimmedName.length > 60) {
      setError('Display name must be between 1 and 60 characters.');
      return;
    }

    const parsedUsername = usernameSchema.safeParse(username);
    if (!parsedUsername.success) {
      setError(parsedUsername.error.issues[0]?.message ?? 'Enter a valid username.');
      return;
    }

    if (!publicId) {
      setError('Permanent public ID is required before continuing. Tap Retry if it failed.');
      return;
    }

    setSaving(true);
    try {
      if (!profile) {
        const availability = await checkServerUsername(parsedUsername.data);
        if (!availability.available) {
          setError(availability.reason || 'That username is already taken.');
          setSaving(false);
          return;
        }
        await reserveInitialIdentity({
          uid: user.uid,
          email: user.email || '',
          emailVerified: user.emailVerified,
          displayName: trimmedName,
          username: parsedUsername.data,
          publicId,
        });
      } else {
        if (parsedUsername.data !== profile.username) {
          await changeAccountUsername(profile, parsedUsername.data);
        }
        await updateOnboardingProfile(user.uid, {
          displayName: trimmedName,
          bio,
          location: userLocation,
          avatarUrl,
          nextStep: Math.max(profile.onboardingStep || 2, 2),
        });
      }
      await refreshAccount();
      navigateStep(2);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save identity.');
    } finally {
      setSaving(false);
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
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to upload avatar.');
    } finally {
      setUploadingAvatar(false);
      e.target.value = '';
    }
  };

  const handleStep2Submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!user) return;
    setError(null);

    const parsed = profileUpdateSchema.safeParse({
      displayName: displayName.trim() || profile?.displayName || 'RIVEN Member',
      bio,
      location: userLocation,
      avatarUrl: avatarUrl.trim(),
    });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? 'Review your profile fields.');
      return;
    }

    setSaving(true);
    try {
      await updateOnboardingProfile(user.uid, {
        displayName: parsed.data.displayName,
        bio: parsed.data.bio,
        location: parsed.data.location,
        avatarUrl: parsed.data.avatarUrl,
        nextStep: Math.max(profile?.onboardingStep || 3, 3),
      });
      await refreshAccount();
      navigateStep(3);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save profile details.');
    } finally {
      setSaving(false);
    }
  };

  const handleStep3Save = async (skip = false) => {
    if (!user) return;
    setError(null);
    setSaving(true);
    try {
      const existingIds = interests.map((item) => item.interestId);
      const nextIds = skip ? existingIds : selectedInterestIds;
      await saveUserInterestsSelection(
        user.uid,
        nextIds,
        existingIds,
        Math.max(profile?.onboardingStep || 4, 4)
      );
      await refreshAccount();
      navigateStep(4);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save interests.');
    } finally {
      setSaving(false);
    }
  };

  const handleStep4Submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!user) return;
    setError(null);
    setSaving(true);
    try {
      await saveUserPrivacySettings(
        user.uid,
        {
          discoverable,
          profile_visibility: profileVisibility,
          message_permission: messagePermission,
          first_message_mode: firstMessageMode,
          online_visibility: onlineVisibility,
          read_receipts_enabled: readReceiptsEnabled,
          activity_visibility: activityVisibility,
          recommendation_enabled: recommendationEnabled,
          theme_preference: preference,
        },
        5
      );
      await refreshAccount();
      navigateStep(5);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save privacy preferences.');
    } finally {
      setSaving(false);
    }
  };

  const handleCompleteOnboarding = async () => {
    if (!user) return;
    setError(null);
    setSaving(true);
    try {
      await completeUserOnboarding(user.uid);
      await refreshAccount();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to finalize onboarding.');
    } finally {
      setSaving(false);
    }
  };

  const toggleInterest = (id: string) => {
    setSelectedInterestIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const currentStepMeta = STEPS.find((item) => item.num === step) ?? STEPS[0];
  const progressRatio = step / STEPS.length;

  return (
    <div className="min-h-screen flex flex-col overflow-x-clip bg-[var(--riven-bg-canvas)] text-[var(--riven-text-primary)]">
      {/* Compact Sticky Top Bar with Three-Dot Menu */}
      <header className="sticky top-0 z-30 w-full border-b border-[var(--riven-border)] bg-[var(--riven-bg-surface)]/92 backdrop-blur-md">
        <div className="mx-auto max-w-[480px] lg:max-w-5xl px-4 sm:px-6 h-14 sm:h-16 flex items-center justify-between gap-4">
          <BrandWordmark to="/onboarding" />
          <span className="lg:hidden text-xs font-mono tabular-nums text-[var(--riven-text-secondary)]">
            Step {step} of {STEPS.length}
          </span>
          <button
            type="button"
            onClick={() => setMenuOpen(true)}
            aria-label="Account setup menu"
            aria-expanded={menuOpen}
            className="min-h-[44px] min-w-[44px] -mr-2 inline-flex items-center justify-center rounded-[var(--riven-radius-md)] text-[var(--riven-text-secondary)] hover:bg-[var(--riven-bg-subtle)] hover:text-[var(--riven-text-primary)] active:scale-95 transition-all cursor-pointer"
          >
            <MoreVertical className="size-[19px]" aria-hidden="true" />
          </button>
        </div>

        {/* Continuous Animated Progress Track */}
        <div className="h-[2px] w-full bg-[var(--riven-border)] overflow-hidden">
          <motion.div
            className="h-full w-full bg-[var(--riven-accent)] origin-left"
            initial={false}
            animate={{ scaleX: progressRatio }}
            transition={{ type: 'spring', stiffness: 320, damping: 32 }}
          />
        </div>
      </header>

      {/* Three-Dot Action Sheet / Menu */}
      <AnimatePresence>
        {menuOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16 }}
            onClick={() => setMenuOpen(false)}
            className="fixed inset-0 z-50 flex items-end sm:items-center justify-center sm:p-4 bg-black/45 backdrop-blur-[2px]"
            role="dialog"
            aria-modal="true"
            aria-label="Setup options"
          >
            <motion.div
              initial={{ y: '100%', opacity: 0.6 }}
              animate={{ y: 0, opacity: 1 }}
              exit={{ y: '100%', opacity: 0 }}
              transition={{ type: 'spring', stiffness: 420, damping: 36 }}
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-[480px] sm:max-w-sm mx-auto rounded-t-3xl sm:rounded-[var(--riven-radius-xl)] border border-[var(--riven-border)] bg-[var(--riven-bg-surface)] px-5 pt-2 pb-6 pb-safe sm:p-5 shadow-[var(--riven-shadow-md)]"
            >
              <div className="sm:hidden w-10 h-1 rounded-full bg-[var(--riven-border-strong)] mx-auto mb-4" />
              <div className="flex items-center justify-between pb-3 border-b border-[var(--riven-border)]">
                <div>
                  <p className="text-sm font-semibold text-[var(--riven-text-primary)]">
                    Setup options
                  </p>
                  {user?.email && (
                    <p className="text-xs text-[var(--riven-text-muted)] truncate mt-0.5">
                      {user.email}
                    </p>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => setMenuOpen(false)}
                  aria-label="Close menu"
                  className="min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-full text-[var(--riven-text-muted)] hover:bg-[var(--riven-bg-subtle)] cursor-pointer"
                >
                  <X className="size-4" />
                </button>
              </div>

              <div className="py-4 border-b border-[var(--riven-border)] flex items-center justify-between gap-3">
                <div>
                  <p className="text-sm font-medium text-[var(--riven-text-primary)]">Appearance</p>
                  <p className="text-xs text-[var(--riven-text-muted)]">Light or dark theme</p>
                </div>
                <ThemeToggle compact />
              </div>

              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  void logoutUser();
                }}
                className="w-full min-h-[44px] px-3 mt-3 rounded-[var(--riven-radius-md)] flex items-center gap-3 text-sm font-medium text-[var(--riven-danger)] hover:bg-[var(--riven-danger-soft)] cursor-pointer text-left"
              >
                <LogOut className="size-4" />
                <span>Sign out</span>
              </button>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      <main className="flex-1 mx-auto w-full max-w-[480px] lg:max-w-5xl px-4 sm:px-6 py-4 sm:py-6 lg:py-8">
        <div className="grid grid-cols-1 lg:grid-cols-[260px_1fr] gap-4 lg:gap-8 items-start">
          {/* Mobile Compact Stepper */}
          <div className="lg:hidden flex items-center justify-between gap-3">
              <div className="min-w-0 flex-1">
                <h1 className="text-lg font-semibold text-[var(--riven-text-primary)] truncate">
                  {currentStepMeta.title}
                </h1>
                <p className="text-xs text-[var(--riven-text-muted)] truncate">
                  {currentStepMeta.subtitle}
                </p>
              </div>
              <div className="flex items-center gap-1.5 shrink-0" aria-label="Step progress">
                {STEPS.map((item) => {
                  const isCurrent = step === item.num;
                  const isDone = step > item.num;
                  const canJump =
                    Boolean(profile) && item.num <= Math.max(step, profile?.onboardingStep || 1);
                  return (
                    <button
                      key={item.num}
                      type="button"
                      disabled={!canJump}
                      onClick={() => canJump && navigateStep(item.num)}
                      aria-label={`Step ${item.num}: ${item.title}`}
                      className={cn(
                        'size-7 rounded-full text-[11px] font-mono tabular-nums inline-flex items-center justify-center border transition-all',
                        canJump ? 'cursor-pointer' : 'cursor-default',
                        isCurrent
                          ? 'border-[var(--riven-accent)] bg-[var(--riven-accent)] text-[var(--riven-accent-ink)] scale-105'
                          : isDone
                            ? 'border-[var(--riven-accent)] bg-[var(--riven-accent-soft)] text-[var(--riven-accent)]'
                            : 'border-[var(--riven-border-strong)] text-[var(--riven-text-muted)]'
                      )}
                    >
                      {isDone ? <Check className="size-3" /> : item.num}
                    </button>
                  );
                })}
              </div>
          </div>

          {/* Desktop Left Vertical Step Rail + Identity Preview */}
          <aside className="hidden lg:flex flex-col gap-6 lg:sticky lg:top-24">
            <div>
              <p className="text-xs font-medium text-[var(--riven-text-muted)]">
                Step {step} of {STEPS.length}
              </p>
              <h1 className="mt-1 text-lg font-semibold text-[var(--riven-text-primary)]">
                Set up your account
              </h1>
            </div>

            <nav aria-label="Onboarding steps">
              <ol className="flex flex-col gap-1.5">
                {STEPS.map((item) => {
                  const isCurrent = step === item.num;
                  const isDone = step > item.num;
                  const canJump =
                    Boolean(profile) && item.num <= Math.max(step, profile?.onboardingStep || 1);
                  return (
                    <li key={item.num}>
                      <button
                        type="button"
                        disabled={!canJump}
                        onClick={() => canJump && navigateStep(item.num)}
                        className={cn(
                          'relative w-full flex items-center gap-3 px-3 py-2.5 rounded-[var(--riven-radius-md)] text-left transition-colors',
                          canJump ? 'cursor-pointer' : 'cursor-default',
                          isCurrent
                            ? 'text-[var(--riven-text-primary)]'
                            : isDone
                              ? 'hover:bg-[var(--riven-bg-subtle)] text-[var(--riven-text-secondary)]'
                              : 'opacity-55 text-[var(--riven-text-muted)]'
                        )}
                      >
                        {isCurrent && (
                          <motion.span
                            layoutId="onboarding-desktop-step-bg"
                            transition={{ type: 'spring', stiffness: 450, damping: 35 }}
                            className="absolute inset-0 rounded-[var(--riven-radius-md)] bg-[var(--riven-accent-soft)] -z-10"
                          />
                        )}
                        <span
                          className={cn(
                            'size-6 rounded-full text-xs font-mono tabular-nums inline-flex items-center justify-center shrink-0 border',
                            isCurrent
                              ? 'border-[var(--riven-accent)] bg-[var(--riven-accent)] text-[var(--riven-accent-ink)]'
                              : isDone
                                ? 'border-[var(--riven-accent)] text-[var(--riven-accent)]'
                                : 'border-[var(--riven-border-strong)] text-[var(--riven-text-muted)]'
                          )}
                        >
                          {isDone ? <Check className="size-3.5" /> : item.num}
                        </span>
                        <div className="min-w-0">
                          <p className="text-sm font-medium leading-none">{item.title}</p>
                          <p className="text-xs text-[var(--riven-text-muted)] mt-1 truncate">
                            {item.subtitle}
                          </p>
                        </div>
                      </button>
                    </li>
                  );
                })}
              </ol>
            </nav>

            {(displayName || username || publicId) && (
              <div className="flex items-center gap-3 pt-5 border-t border-[var(--riven-border)]">
                <Avatar
                  name={displayName || username || 'R'}
                  src={avatarUrl || undefined}
                  size="md"
                />
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-[var(--riven-text-primary)] truncate">
                    {displayName || 'Your Display Name'}
                  </p>
                  <p className="text-xs font-mono text-[var(--riven-text-muted)] truncate">
                    {username ? `@${username}` : '@username'}
                    {publicId ? ` · ${publicId}` : ''}
                  </p>
                </div>
              </div>
            )}
          </aside>

          {/* Right Form Canvas with Animated Directional Step Transitions */}
          <div className="min-w-0 overflow-x-clip">
            <AnimatePresence>
              {error && (
                <motion.div
                  initial={{ opacity: 0, y: -6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -6 }}
                  transition={{ duration: 0.16 }}
                  role="alert"
                  className="mb-4 p-3.5 rounded-[var(--riven-radius-md)] border border-[var(--riven-danger)]/40 bg-[var(--riven-danger-soft)] text-xs text-[var(--riven-danger)] flex items-center justify-between gap-3"
                >
                  <span>{error}</span>
                  <button
                    type="button"
                    onClick={() => setError(null)}
                    aria-label="Dismiss error"
                    className="p-1 cursor-pointer shrink-0"
                  >
                    <X className="size-3.5" />
                  </button>
                </motion.div>
              )}
            </AnimatePresence>

            <AnimatePresence mode="wait" custom={direction}>
              {step === 1 && (
                <motion.div
                  key="step-1"
                  initial={{ opacity: 0, x: direction * 20 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0, x: direction * -16 }}
                  transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
                >
                  <Surface padding="md">
                    <form onSubmit={handleStep1Submit} className="flex flex-col gap-4" noValidate>
                      <div className="pb-3.5 border-b border-[var(--riven-border)]">
                        <h2 className="text-lg sm:text-xl font-semibold text-[var(--riven-text-primary)]">
                          Claim your RIVEN identity
                        </h2>
                        <p className="mt-1 text-xs sm:text-sm text-[var(--riven-text-secondary)]">
                          Choose how people find and recognize you across conversations and
                          communities.
                        </p>
                      </div>

                      <Input
                        label="Display name"
                        placeholder="e.g. Jordan Rivera"
                        value={displayName}
                        onChange={(e) => setDisplayName(e.target.value)}
                        leftAdornment={<UserIcon className="size-4" />}
                        hint="Up to 60 characters. Does not need to be unique."
                      />

                      <div className="flex flex-col gap-1.5">
                        <Input
                          label="Unique username"
                          placeholder="jordan_rivera"
                          value={username}
                          onChange={(e) =>
                            setUsername(e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, ''))
                          }
                          leftAdornment={<AtSign className="size-4" />}
                          hint="3–24 lowercase letters, numbers, or underscores."
                        />
                        {usernameStatus.state !== 'idle' && (
                          <p
                            className={cn(
                              'text-xs font-medium',
                              usernameStatus.state === 'available'
                                ? 'text-[var(--riven-success)]'
                                : usernameStatus.state === 'unavailable'
                                  ? 'text-[var(--riven-danger)]'
                                  : 'text-[var(--riven-text-muted)]'
                            )}
                          >
                            {usernameStatus.message}
                          </p>
                        )}
                      </div>

                      <div className="pt-4 border-t border-[var(--riven-border)] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 text-xs font-medium text-[var(--riven-text-secondary)]">
                            <Fingerprint
                              className="size-4 text-[var(--riven-accent)]"
                              aria-hidden="true"
                            />
                            <span>Permanent Public User ID</span>
                          </div>
                          <motion.p
                            key={publicId || (publicIdLoading ? 'loading' : 'pending')}
                            initial={{ opacity: 0.4, scale: 0.98 }}
                            animate={{ opacity: 1, scale: 1 }}
                            transition={{ duration: 0.2 }}
                            className="mt-1 font-mono text-sm sm:text-base font-semibold tabular-nums text-[var(--riven-text-primary)]"
                          >
                            {publicIdLoading
                              ? 'Generating...'
                              : publicId || (publicIdError ? 'Generation failed' : 'Pending')}
                          </motion.p>
                          <p className="mt-0.5 text-xs text-[var(--riven-text-muted)]">
                            {publicIdError
                              ? publicIdError
                              : 'System-assigned so you stay recognizable even if you rename @username.'}
                          </p>
                        </div>
                        {!publicId && !publicIdLoading && (
                          <Button
                            type="button"
                            variant="secondary"
                            size="sm"
                            onClick={() => void fetchPublicId()}
                            leftIcon={<RefreshCw className="size-3.5" />}
                          >
                            Retry
                          </Button>
                        )}
                      </div>

                      <div className="pt-1 flex justify-end">
                        <Button
                          type="submit"
                          size="md"
                          loading={saving}
                          disabled={
                            !publicId ||
                            usernameStatus.state === 'checking' ||
                            usernameStatus.state === 'unavailable'
                          }
                          className="w-full sm:w-auto min-h-[44px]"
                        >
                          Save identity &amp; continue
                        </Button>
                      </div>
                    </form>
                  </Surface>
                </motion.div>
              )}

              {step === 2 && (
                <motion.div
                  key="step-2"
                  initial={{ opacity: 0, x: direction * 20 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0, x: direction * -16 }}
                  transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
                >
                  <Surface padding="md">
                    <form onSubmit={handleStep2Submit} className="flex flex-col gap-4" noValidate>
                      <div className="pb-3.5 border-b border-[var(--riven-border)]">
                        <h2 className="text-lg sm:text-xl font-semibold text-[var(--riven-text-primary)]">
                          Set up your profile
                        </h2>
                        <p className="mt-1 text-xs sm:text-sm text-[var(--riven-text-secondary)]">
                          Add a photo, short bio, and optional general location.
                        </p>
                      </div>

                      <div className="pb-4 border-b border-[var(--riven-border)] flex flex-col gap-3">
                        <div className="flex items-center gap-3.5">
                          <label className="relative group cursor-pointer shrink-0">
                            <input
                              type="file"
                              accept="image/png,image/jpeg,image/webp,image/gif"
                              onChange={handleAvatarUpload}
                              className="sr-only"
                            />
                            <Avatar
                              name={displayName || username || 'R'}
                              src={avatarUrl || undefined}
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

                          <div className="flex-1 min-w-0 flex flex-col gap-1.5">
                            <div className="flex flex-wrap items-center gap-2">
                              <label className="inline-flex">
                                <input
                                  type="file"
                                  accept="image/png,image/jpeg,image/webp,image/gif"
                                  onChange={handleAvatarUpload}
                                  className="sr-only"
                                />
                                <span className="inline-flex items-center gap-1.5 min-h-[36px] px-3 py-1.5 rounded-[var(--riven-radius-sm)] border border-[var(--riven-border)] bg-[var(--riven-bg-subtle)] text-xs font-medium text-[var(--riven-text-primary)] hover:bg-[var(--riven-bg-hover)] active:scale-95 transition-all cursor-pointer">
                                  <ImagePlus className="size-3.5" aria-hidden="true" />
                                  <span>{uploadingAvatar ? 'Processing...' : 'Upload photo'}</span>
                                </span>
                              </label>
                              {avatarUrl && (
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="sm"
                                  onClick={() => setAvatarUrl('')}
                                  aria-label="Remove photo"
                                  className="text-[var(--riven-danger)] hover:bg-[var(--riven-danger-soft)]"
                                >
                                  <Trash2 className="size-3.5" />
                                </Button>
                              )}
                            </div>
                            <p className="text-xs text-[var(--riven-text-muted)]">
                              {avatarUrl.startsWith('data:')
                                ? 'Photo ready and optimized.'
                                : 'PNG, JPEG, WebP, or GIF · automatically optimized.'}
                            </p>
                          </div>
                        </div>

                        <div>
                          <button
                            type="button"
                            onClick={() => setShowUrlInput((prev) => !prev)}
                            className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--riven-accent)] hover:underline cursor-pointer"
                          >
                            <Link2 className="size-3.5" />
                            <span>
                              {showUrlInput ? 'Hide image URL field' : 'Paste an image URL instead'}
                            </span>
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
                                  label="Avatar image URL (optional)"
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

                      <div className="flex flex-col gap-1.5">
                        <div className="flex items-center justify-between">
                          <label
                            htmlFor="onboarding-bio"
                            className="text-sm font-medium text-[var(--riven-text-primary)]"
                          >
                            Short bio
                          </label>
                          <span className="text-xs font-mono tabular-nums text-[var(--riven-text-muted)]">
                            {bio.length}/280
                          </span>
                        </div>
                        <textarea
                          id="onboarding-bio"
                          rows={3}
                          maxLength={280}
                          placeholder="What are you working on, exploring, or interested in discussing?"
                          value={bio}
                          onChange={(e) => setBio(e.target.value)}
                          className="w-full px-3 py-2.5 rounded-[var(--riven-radius-md)] border border-[var(--riven-border)] bg-[var(--riven-bg-surface)] text-sm text-[var(--riven-text-primary)] placeholder:text-[var(--riven-text-muted)] focus:outline-none focus:border-[var(--riven-accent)]"
                        />
                      </div>

                      <Input
                        label="General location (optional)"
                        placeholder="e.g. Seattle, WA or UTC+1"
                        value={userLocation}
                        onChange={(e) => setUserLocation(e.target.value)}
                        leftAdornment={<MapPin className="size-4" />}
                        hint="Optional city, region, or time zone."
                      />

                      <div className="flex items-center justify-between gap-3 pt-1">
                        <Button
                          type="button"
                          variant="secondary"
                          size="md"
                          onClick={() => navigateStep(1)}
                          className="min-h-[44px]"
                        >
                          Back
                        </Button>
                        <Button
                          type="submit"
                          size="md"
                          loading={saving}
                          className="flex-1 sm:flex-initial min-h-[44px]"
                        >
                          Save &amp; continue
                        </Button>
                      </div>
                    </form>
                  </Surface>
                </motion.div>
              )}

              {step === 3 && (
                <motion.div
                  key="step-3"
                  initial={{ opacity: 0, x: direction * 20 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0, x: direction * -16 }}
                  transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
                >
                  <Surface padding="md" className="flex flex-col gap-4">
                    <div className="pb-3.5 border-b border-[var(--riven-border)]">
                      <h2 className="text-lg sm:text-xl font-semibold text-[var(--riven-text-primary)]">
                        Pick your interests
                      </h2>
                      <p className="mt-1 text-xs sm:text-sm text-[var(--riven-text-secondary)]">
                        Select topics to improve community discovery and explainable people
                        suggestions.
                      </p>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                      {CURATED_INTERESTS.map((topic) => {
                        const selected = selectedInterestIds.includes(topic.id);
                        return (
                          <motion.button
                            key={topic.id}
                            type="button"
                            whileTap={{ scale: 0.97 }}
                            onClick={() => toggleInterest(topic.id)}
                            aria-pressed={selected}
                            className={cn(
                              'min-h-[48px] p-2.5 sm:p-3 rounded-[var(--riven-radius-md)] border text-left transition-colors cursor-pointer flex items-start justify-between gap-2',
                              selected
                                ? 'border-[var(--riven-accent)] bg-[var(--riven-accent-soft)]'
                                : 'border-[var(--riven-border)] bg-[var(--riven-bg-surface)] hover:bg-[var(--riven-bg-subtle)]'
                            )}
                          >
                            <div className="min-w-0">
                              <p className="text-sm font-medium text-[var(--riven-text-primary)] truncate">
                                {topic.label}
                              </p>
                              <p className="text-[11px] text-[var(--riven-text-muted)] mt-0.5">
                                {topic.category}
                              </p>
                            </div>
                            {selected && (
                              <Check
                                className="size-4 text-[var(--riven-accent)] shrink-0 mt-0.5"
                                aria-hidden="true"
                              />
                            )}
                          </motion.button>
                        );
                      })}
                    </div>

                    <div className="flex flex-col-reverse sm:flex-row sm:items-center justify-between gap-2.5 pt-1">
                      <div className="flex items-center justify-between sm:justify-start gap-2">
                        <Button
                          type="button"
                          variant="secondary"
                          size="md"
                          onClick={() => navigateStep(2)}
                          className="min-h-[44px]"
                        >
                          Back
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="md"
                          disabled={saving}
                          onClick={() => void handleStep3Save(true)}
                          className="min-h-[44px]"
                        >
                          Skip
                        </Button>
                      </div>
                      <Button
                        type="button"
                        size="md"
                        loading={saving}
                        onClick={() => void handleStep3Save(false)}
                        className="w-full sm:w-auto min-h-[44px]"
                      >
                        Continue ({selectedInterestIds.length} selected)
                      </Button>
                    </div>
                  </Surface>
                </motion.div>
              )}

              {step === 4 && (
                <motion.div
                  key="step-4"
                  initial={{ opacity: 0, x: direction * 20 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0, x: direction * -16 }}
                  transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
                >
                  <Surface padding="md">
                    <form onSubmit={handleStep4Submit} className="flex flex-col gap-4">
                      <div className="pb-3.5 border-b border-[var(--riven-border)]">
                        <h2 className="text-lg sm:text-xl font-semibold text-[var(--riven-text-primary)]">
                          Privacy &amp; messaging defaults
                        </h2>
                        <p className="mt-1 text-xs sm:text-sm text-[var(--riven-text-secondary)]">
                          Search discoverability and who can message you are controlled separately.
                        </p>
                      </div>

                      <div className="divide-y divide-[var(--riven-border)]">
                        <Toggle
                          checked={discoverable}
                          onChange={setDiscoverable}
                          label="Discoverable in search"
                          description="Allow others to find you by @username or RVN- public ID."
                        />
                        <Toggle
                          checked={recommendationEnabled}
                          onChange={setRecommendationEnabled}
                          label="People recommendations"
                          description="Appear in and receive explainable shared-interest suggestions."
                        />
                        <Toggle
                          checked={readReceiptsEnabled}
                          onChange={setReadReceiptsEnabled}
                          label="Read receipts"
                          description="Let participants see when you have read messages."
                        />
                        <Toggle
                          checked={activityVisibility}
                          onChange={setActivityVisibility}
                          label="Activity visibility"
                          description="Share basic community participation status."
                        />
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-3 border-t border-[var(--riven-border)]">
                        <div className="flex flex-col gap-1.5">
                          <label className="text-sm font-medium text-[var(--riven-text-primary)]">
                            Who can message you
                          </label>
                          <select
                            value={messagePermission}
                            onChange={(e) => setMessagePermission(e.target.value as MessagePermission)}
                            className="min-h-[44px] px-3 rounded-[var(--riven-radius-md)] border border-[var(--riven-border)] bg-[var(--riven-bg-surface)] text-sm text-[var(--riven-text-primary)]"
                          >
                            <option value="everyone">Everyone</option>
                            <option value="communities">Shared communities only</option>
                            <option value="nobody">Nobody</option>
                          </select>
                        </div>

                        <div className="flex flex-col gap-1.5">
                          <label className="text-sm font-medium text-[var(--riven-text-primary)]">
                            First-message delivery
                          </label>
                          <select
                            value={firstMessageMode}
                            onChange={(e) => setFirstMessageMode(e.target.value as FirstMessageMode)}
                            className="min-h-[44px] px-3 rounded-[var(--riven-radius-md)] border border-[var(--riven-border)] bg-[var(--riven-bg-surface)] text-sm text-[var(--riven-text-primary)]"
                          >
                            <option value="requests">Send to Message Requests</option>
                            <option value="direct">Deliver to Main Inbox directly</option>
                          </select>
                        </div>

                        <div className="flex flex-col gap-1.5">
                          <label className="text-sm font-medium text-[var(--riven-text-primary)]">
                            Profile visibility
                          </label>
                          <select
                            value={profileVisibility}
                            onChange={(e) => setProfileVisibility(e.target.value as ProfileVisibility)}
                            className="min-h-[44px] px-3 rounded-[var(--riven-radius-md)] border border-[var(--riven-border)] bg-[var(--riven-bg-surface)] text-sm text-[var(--riven-text-primary)]"
                          >
                            <option value="everyone">Everyone</option>
                            <option value="communities">Shared communities only</option>
                            <option value="nobody">Private</option>
                          </select>
                        </div>

                        <div className="flex flex-col gap-1.5">
                          <label className="text-sm font-medium text-[var(--riven-text-primary)]">
                            Online presence visibility
                          </label>
                          <select
                            value={onlineVisibility}
                            onChange={(e) => setOnlineVisibility(e.target.value as OnlineVisibility)}
                            className="min-h-[44px] px-3 rounded-[var(--riven-radius-md)] border border-[var(--riven-border)] bg-[var(--riven-bg-surface)] text-sm text-[var(--riven-text-primary)]"
                          >
                            <option value="everyone">Everyone</option>
                            <option value="communities">Shared communities only</option>
                            <option value="nobody">Hidden</option>
                          </select>
                        </div>
                      </div>

                      <div className="flex items-center justify-between gap-3 pt-1">
                        <Button
                          type="button"
                          variant="secondary"
                          size="md"
                          onClick={() => navigateStep(3)}
                          className="min-h-[44px]"
                        >
                          Back
                        </Button>
                        <Button
                          type="submit"
                          size="md"
                          loading={saving}
                          className="flex-1 sm:flex-initial min-h-[44px]"
                        >
                          Save &amp; review
                        </Button>
                      </div>
                    </form>
                  </Surface>
                </motion.div>
              )}

              {step === 5 && (
                <motion.div
                  key="step-5"
                  initial={{ opacity: 0, x: direction * 20 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0, x: direction * -16 }}
                  transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
                >
                  <Surface padding="md" className="flex flex-col gap-4">
                    <div className="pb-3.5 border-b border-[var(--riven-border)]">
                      <h2 className="text-lg sm:text-xl font-semibold text-[var(--riven-text-primary)]">
                        Review your RIVEN profile
                      </h2>
                      <p className="mt-1 text-xs sm:text-sm text-[var(--riven-text-secondary)]">
                        Confirm your identity, interests, and privacy settings before entering RIVEN.
                      </p>
                    </div>

                    <div className="divide-y divide-[var(--riven-border)]">
                      <div className="pb-4 flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                        <div className="flex items-center gap-3.5 min-w-0">
                          <Avatar
                            name={displayName || username || 'R'}
                            src={avatarUrl || undefined}
                            size="lg"
                            className="size-14 text-base"
                          />
                          <div className="min-w-0">
                            <p className="text-base font-semibold text-[var(--riven-text-primary)] truncate">
                              {displayName}
                            </p>
                            <p className="text-xs text-[var(--riven-text-secondary)] font-mono truncate">
                              @{username} · {publicId}
                            </p>
                            {bio && (
                              <p className="mt-1.5 text-sm text-[var(--riven-text-secondary)]">
                                {bio}
                              </p>
                            )}
                            {userLocation && (
                              <p className="mt-1 text-xs text-[var(--riven-text-muted)]">
                                {userLocation}
                              </p>
                            )}
                          </div>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            onClick={() => navigateStep(1)}
                          >
                            Identity
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            onClick={() => navigateStep(2)}
                          >
                            Profile
                          </Button>
                        </div>
                      </div>

                      <div className="py-4 flex items-start justify-between gap-4">
                        <div>
                          <p className="text-sm font-medium text-[var(--riven-text-primary)]">
                            Interests
                          </p>
                          <p className="mt-1 text-sm text-[var(--riven-text-secondary)]">
                            {selectedInterestIds.length > 0
                              ? selectedInterestIds
                                  .map(
                                    (id) =>
                                      CURATED_INTERESTS.find((item) => item.id === id)?.label ?? id
                                  )
                                  .join(' · ')
                              : 'No interests selected yet'}
                          </p>
                        </div>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={() => navigateStep(3)}
                        >
                          Edit
                        </Button>
                      </div>

                      <div className="py-4 flex items-start justify-between gap-4">
                        <div>
                          <p className="text-sm font-medium text-[var(--riven-text-primary)]">
                            Privacy &amp; Messaging
                          </p>
                          <p className="mt-1 text-sm text-[var(--riven-text-secondary)]">
                            {discoverable ? 'Discoverable' : 'Hidden from search'} · Messages from{' '}
                            {messagePermission} · First messages to{' '}
                            {firstMessageMode === 'requests' ? 'Message Requests' : 'Main Inbox'}
                          </p>
                        </div>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={() => navigateStep(4)}
                        >
                          Edit
                        </Button>
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-3 pt-1">
                      <Button
                        type="button"
                        variant="secondary"
                        size="md"
                        onClick={() => navigateStep(4)}
                        className="min-h-[44px]"
                      >
                        Back
                      </Button>
                      <Button
                        type="button"
                        size="md"
                        loading={saving}
                        onClick={handleCompleteOnboarding}
                        leftIcon={<CheckCircle2 className="size-4" />}
                        className="flex-1 sm:flex-initial min-h-[44px]"
                      >
                        Complete setup
                      </Button>
                    </div>
                  </Surface>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </div>
      </main>
    </div>
  );
}
