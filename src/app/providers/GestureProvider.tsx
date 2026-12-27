import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import {
  DEFAULT_GESTURE_PREFERENCES,
  getGestureThresholds,
  normalizeGesturePreferences,
  type GesturePreferences,
  type GestureThresholds,
} from '../../constants/gestures';
import { isHapticsSupported, triggerHaptic, type HapticStyle } from '../../lib/gestures/haptics';
import {
  getMotionPermissionSupport,
  requestDeviceMotionPermission,
  type MotionPermissionState,
} from '../../hooks/gestures/useDeviceShake';
import { saveUserGesturePreferences } from '../../services/identityService';
import { useFirebase } from './FirebaseProvider';

const STORAGE_PREFIX = 'riven_gesture_prefs_v1:';

function readCachedPrefs(uid: string | undefined): GesturePreferences | null {
  if (!uid || typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(`${STORAGE_PREFIX}${uid}`);
    if (!raw) return null;
    return normalizeGesturePreferences(JSON.parse(raw));
  } catch {
    return null;
  }
}

function writeCachedPrefs(uid: string | undefined, prefs: GesturePreferences): void {
  if (!uid || typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(`${STORAGE_PREFIX}${uid}`, JSON.stringify(prefs));
  } catch {
    // Ignore storage quota issues
  }
}

interface GestureContextValue {
  prefs: GesturePreferences;
  thresholds: GestureThresholds;
  prefersReducedMotion: boolean;
  shouldAnimate: boolean;
  hapticsSupported: boolean;
  savingPrefs: boolean;
  motionPermissionState: MotionPermissionState;
  quickActionsOpen: boolean;
  setQuickActionsOpen: (open: boolean) => void;
  haptic: (style?: HapticStyle) => void;
  updatePrefs: (patch: Partial<GesturePreferences>) => Promise<void>;
  resetPrefs: () => Promise<void>;
  requestMotionPermission: () => Promise<MotionPermissionState>;
}

const GestureContext = createContext<GestureContextValue | null>(null);

export function GestureProvider({ children }: { children: ReactNode }) {
  const { user, settings } = useFirebase();
  const uid = user?.uid;

  const [prefs, setPrefs] = useState<GesturePreferences>(() => {
    const cached = readCachedPrefs(uid);
    return cached ?? { ...DEFAULT_GESTURE_PREFERENCES };
  });
  const [savingPrefs, setSavingPrefs] = useState(false);
  const [prefersReducedMotion, setPrefersReducedMotion] = useState(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return false;
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  });
  const [motionPermissionState, setMotionPermissionState] = useState<MotionPermissionState>(() =>
    getMotionPermissionSupport()
  );
  const [quickActionsOpen, setQuickActionsOpen] = useState(false);

  // Listen to OS reduced motion preference
  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mql = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onChange = (e: MediaQueryListEvent) => setPrefersReducedMotion(e.matches);
    setPrefersReducedMotion(mql.matches);
    if (typeof mql.addEventListener === 'function') {
      mql.addEventListener('change', onChange);
      return () => mql.removeEventListener('change', onChange);
    }
    mql.addListener(onChange);
    return () => mql.removeListener(onChange);
  }, []);

  // Hydrate from synced account settings first, falling back to per-user cache
  useEffect(() => {
    if (!uid) {
      setPrefs({ ...DEFAULT_GESTURE_PREFERENCES });
      return;
    }
    if (settings?.gesture_preferences) {
      const normalized = normalizeGesturePreferences(settings.gesture_preferences);
      setPrefs(normalized);
      writeCachedPrefs(uid, normalized);
      return;
    }
    const cached = readCachedPrefs(uid);
    if (cached) {
      setPrefs(cached);
    }
  }, [uid, settings?.gesture_preferences]);

  const thresholds = useMemo(() => getGestureThresholds(prefs.sensitivity), [prefs.sensitivity]);
  const shouldAnimate = prefs.animationsEnabled && !prefersReducedMotion;
  const hapticsSupported = useMemo(() => isHapticsSupported(), []);

  const haptic = useCallback(
    (style: HapticStyle = 'light') => {
      if (!prefs.enabled || !prefs.hapticsEnabled) return;
      triggerHaptic(style, true);
    },
    [prefs.enabled, prefs.hapticsEnabled]
  );

  const persistPrefs = useCallback(
    async (next: GesturePreferences) => {
      const normalized = normalizeGesturePreferences(next);
      setPrefs(normalized);
      writeCachedPrefs(uid, normalized);
      if (!uid) return;
      setSavingPrefs(true);
      try {
        await saveUserGesturePreferences(uid, normalized, settings);
      } catch {
        // Keep optimistic local preference active while offline/unavailable
      } finally {
        setSavingPrefs(false);
      }
    },
    [settings, uid]
  );

  const updatePrefs = useCallback(
    async (patch: Partial<GesturePreferences>) => {
      await persistPrefs({ ...prefs, ...patch });
    },
    [persistPrefs, prefs]
  );

  const resetPrefs = useCallback(async () => {
    await persistPrefs({ ...DEFAULT_GESTURE_PREFERENCES });
  }, [persistPrefs]);

  const requestMotionPermission = useCallback(async () => {
    const result = await requestDeviceMotionPermission();
    setMotionPermissionState(result);
    return result;
  }, []);

  const value = useMemo<GestureContextValue>(
    () => ({
      prefs,
      thresholds,
      prefersReducedMotion,
      shouldAnimate,
      hapticsSupported,
      savingPrefs,
      motionPermissionState,
      quickActionsOpen,
      setQuickActionsOpen,
      haptic,
      updatePrefs,
      resetPrefs,
      requestMotionPermission,
    }),
    [
      prefs,
      thresholds,
      prefersReducedMotion,
      shouldAnimate,
      hapticsSupported,
      savingPrefs,
      motionPermissionState,
      quickActionsOpen,
      haptic,
      updatePrefs,
      resetPrefs,
      requestMotionPermission,
    ]
  );

  return <GestureContext.Provider value={value}>{children}</GestureContext.Provider>;
}

export function useGestures(): GestureContextValue {
  const ctx = useContext(GestureContext);
  if (!ctx) {
    throw new Error('useGestures must be used inside GestureProvider');
  }
  return ctx;
}
