import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { onAuthStateChanged, onIdTokenChanged, type User } from 'firebase/auth';
import { auth } from '../../lib/firebase/client';
import { testFirestoreConnection } from '../../lib/firebase/connectionCheck';
import { getFirebaseConfigSummary, type FirebaseConfigSummary } from '../../lib/firebase/config';
import { loadUserAccount } from '../../services/identityService';
import {
  isNotificationCategoryEnabled,
  subscribeNotifications,
  triggerRateLimitedBrowserNotification,
} from '../../services/notificationService';
import { realtimeManager } from '../../services/realtimeService';
import { clearMessagingProfileCache } from '../../services/messagingService';
import { subscribeOutbox, syncOutboxForUser } from '../../services/outboxService';
import { recordSavedAccount } from '../../services/multiAccountService';
import { pruneExpiredOfflineMedia } from '../../lib/offline/offlineDb';
import { useTheme } from './ThemeProvider';
import type {
  FirebaseConnectionStatus,
  PublicUser,
  UserInterestItem,
  UserNotification,
  UserSettings,
} from '../../types/domain';

export type ResolvedAccountGate =
  | 'loading'
  | 'signed_out'
  | 'unverified'
  | 'onboarding'
  | 'restricted'
  | 'active';

interface FirebaseContextValue {
  authReady: boolean;
  user: User | null;
  accountLoading: boolean;
  accountError: string | null;
  profile: PublicUser | null;
  settings: UserSettings | null;
  interests: UserInterestItem[];
  notifications: UserNotification[];
  unreadNotificationsCount: number;
  pendingOutboxCount: number;
  accountGate: ResolvedAccountGate;
  connection: FirebaseConnectionStatus;
  configSummary: FirebaseConfigSummary;
  recheckConnection: () => Promise<FirebaseConnectionStatus>;
  refreshAccount: () => Promise<void>;
}

const FirebaseContext = createContext<FirebaseContextValue | null>(null);

export function FirebaseProvider({ children }: { children: ReactNode }) {
  const { applyAccountTheme } = useTheme();
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [accountLoading, setAccountLoading] = useState(false);
  const [accountError, setAccountError] = useState<string | null>(null);
  const [profile, setProfile] = useState<PublicUser | null>(null);
  const [settings, setSettings] = useState<UserSettings | null>(null);
  const [interests, setInterests] = useState<UserInterestItem[]>([]);
  const [notifications, setNotifications] = useState<UserNotification[]>([]);
  const [connection, setConnection] = useState<FirebaseConnectionStatus>({
    state: 'checking',
    latencyMs: null,
    checkedAt: null,
    detail: 'Verifying Firestore connection...',
  });

  const seenNotifIdsRef = useRef<Set<string>>(new Set());
  const previousUidRef = useRef<string | null>(null);
  const settingsRef = useRef<UserSettings | null>(null);
  settingsRef.current = settings;
  const profileRef = useRef<PublicUser | null>(null);
  profileRef.current = profile;
  const [pendingOutboxCount, setPendingOutboxCount] = useState(0);

  const configSummary = getFirebaseConfigSummary();

  const recheckConnection = useCallback(async () => {
    setConnection((prev) => ({
      ...prev,
      state: 'checking',
      detail: 'Checking Firestore connectivity...',
    }));
    const result = await testFirestoreConnection();
    setConnection(result);
    return result;
  }, []);

  const fetchAccountForUser = useCallback(async (targetUser: User | null) => {
    if (!targetUser) {
      setProfile(null);
      setSettings(null);
      setInterests([]);
      setNotifications([]);
      seenNotifIdsRef.current.clear();
      setAccountError(null);
      setAccountLoading(false);
      return;
    }

    if (!targetUser.emailVerified) {
      setProfile(null);
      setSettings(null);
      setInterests([]);
      setNotifications([]);
      setAccountError(null);
      setAccountLoading(false);
      return;
    }

    setAccountLoading(true);
    setAccountError(null);
    try {
      const loaded = await loadUserAccount(targetUser.uid);
      setProfile(loaded.profile);
      setSettings(loaded.settings);
      setInterests(loaded.interests);
      applyAccountTheme(
        targetUser.uid,
        loaded.settings?.theme_preference,
        loaded.settings?.accent_color
      );
      recordSavedAccount(targetUser, loaded.profile);
    } catch (err) {
      setAccountError(err instanceof Error ? err.message : 'Unable to load account profile.');
    } finally {
      setAccountLoading(false);
    }
  }, [applyAccountTheme]);

  const refreshAccount = useCallback(async () => {
    const current = auth.currentUser;
    if (current) {
      await current.reload().catch(() => undefined);
      await current.getIdToken(true).catch(() => undefined);
      setUser(auth.currentUser);
      await fetchAccountForUser(auth.currentUser);
    } else {
      await fetchAccountForUser(null);
    }
  }, [fetchAccountForUser]);

  useEffect(() => {
    const unsubAuth = onAuthStateChanged(auth, (firebaseUser) => {
      const nextUid = firebaseUser?.uid ?? null;
      if (previousUidRef.current && previousUidRef.current !== nextUid) {
        realtimeManager.stop();
        clearMessagingProfileCache();
        seenNotifIdsRef.current.clear();
        setNotifications([]);
        setPendingOutboxCount(0);
      }
      previousUidRef.current = nextUid;
      setUser(firebaseUser);
      setAuthReady(true);
      void fetchAccountForUser(firebaseUser);
    });
    const unsubToken = onIdTokenChanged(auth, (firebaseUser) => {
      setUser(firebaseUser);
    });
    void recheckConnection();
    return () => {
      unsubAuth();
      unsubToken();
    };
  }, [fetchAccountForUser, recheckConnection]);

  let accountGate: ResolvedAccountGate = 'loading';
  if (!authReady || accountLoading) {
    accountGate = 'loading';
  } else if (!user) {
    accountGate = 'signed_out';
  } else if (!user.emailVerified) {
    accountGate = 'unverified';
  } else if (
    profile?.accountStatus === 'suspended' ||
    profile?.accountStatus === 'deactivated' ||
    profile?.accountStatus === 'deletion_pending'
  ) {
    accountGate = 'restricted';
  } else if (!profile || !profile.onboardingCompleted) {
    accountGate = 'onboarding';
  } else {
    accountGate = 'active';
  }

  // Real-time presence + notifications lifecycle for active verified users
  useEffect(() => {
    if (accountGate !== 'active' || !user) {
      realtimeManager.stop();
      return;
    }

    realtimeManager.start(
      user.uid,
      settingsRef.current?.presence_status ?? 'online',
      settingsRef.current?.online_visibility ?? 'everyone'
    );

    let initialLoad = true;
    const unsubNotifs = subscribeNotifications(user.uid, (rows) => {
      const currentSettings = settingsRef.current;
      const filtered = rows.filter((item) => isNotificationCategoryEnabled(currentSettings, item.type));
      setNotifications(filtered);

      if (initialLoad) {
        initialLoad = false;
        rows.forEach((r) => seenNotifIdsRef.current.add(r.id));
        return;
      }

      for (const item of filtered) {
        if (!seenNotifIdsRef.current.has(item.id)) {
          seenNotifIdsRef.current.add(item.id);
          if (!item.read) {
            triggerRateLimitedBrowserNotification(currentSettings, item);
          }
        }
      }
    });

    return () => {
      unsubNotifs();
    };
  }, [accountGate, user]);

  // Account-scoped offline outbox subscription, TTL pruning, and reconnect sync
  useEffect(() => {
    if (accountGate !== 'active' || !user) {
      setPendingOutboxCount(0);
      return;
    }

    const activeUid = user.uid;
    void pruneExpiredOfflineMedia(activeUid).catch(() => undefined);

    const unsubOutbox = subscribeOutbox(activeUid, (rows) => {
      setPendingOutboxCount(
        rows.filter((r) => r.status === 'queued' || r.status === 'sending').length
      );
    });

    const triggerSync = () => {
      if (!navigator.onLine) return;
      const currentProfile = profileRef.current;
      const senderName = currentProfile?.displayName || currentProfile?.username || 'Member';
      const readReceiptsEnabled = settingsRef.current?.read_receipts_enabled !== false;
      void syncOutboxForUser({
        ownerUid: activeUid,
        senderName,
        readReceiptsEnabled,
      });
    };

    triggerSync();
    window.addEventListener('online', triggerSync);
    const intervalId = window.setInterval(triggerSync, 20_000);

    return () => {
      unsubOutbox();
      window.removeEventListener('online', triggerSync);
      window.clearInterval(intervalId);
    };
  }, [accountGate, user]);

  useEffect(() => {
    if (accountGate === 'active' && settings) {
      void realtimeManager.setPresencePreference(
        settings.presence_status ?? 'online',
        settings.online_visibility ?? 'everyone'
      );
    }
  }, [accountGate, settings?.presence_status, settings?.online_visibility]);

  const unreadNotificationsCount = notifications.filter((n) => !n.read).length;

  return (
    <FirebaseContext.Provider
      value={{
        authReady,
        user,
        accountLoading,
        accountError,
        profile,
        settings,
        interests,
        notifications,
        unreadNotificationsCount,
        pendingOutboxCount,
        accountGate,
        connection,
        configSummary,
        recheckConnection,
        refreshAccount,
      }}
    >
      {children}
    </FirebaseContext.Provider>
  );
}

export function useFirebase(): FirebaseContextValue {
  const ctx = useContext(FirebaseContext);
  if (!ctx) throw new Error('useFirebase must be used within FirebaseProvider');
  return ctx;
}
