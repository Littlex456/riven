import {
  GoogleAuthProvider,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import { doc, getDoc, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import { auth, db } from '../lib/firebase/client';
import { clearMessagingProfileCache } from './messagingService';
import { clearRuntimeCachesAndOfflineMedia } from './outboxService';
import { realtimeManager } from './realtimeService';
import type { PublicUser, SavedAccountSummary } from '../types/domain';

const ACCOUNTS_STORAGE_KEY = 'riven.accounts.directory_v1';
const MAX_SAVED_ACCOUNTS = 8;

type DirectoryListener = (accounts: SavedAccountSummary[]) => void;
const listeners = new Set<DirectoryListener>();

function emit(accounts: SavedAccountSummary[]): void {
  listeners.forEach((fn) => fn(accounts));
}

function sanitizeSummary(raw: unknown): SavedAccountSummary | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.uid !== 'string' || !r.uid.trim()) return null;
  const provider = r.provider === 'password' ? 'password' : 'google';
  const accountStatus =
    r.accountStatus === 'active' ||
    r.accountStatus === 'onboarding_incomplete' ||
    r.accountStatus === 'suspended' ||
    r.accountStatus === 'deactivated' ||
    r.accountStatus === 'deletion_pending'
      ? r.accountStatus
      : 'active';

  return {
    uid: r.uid,
    publicId: typeof r.publicId === 'string' ? r.publicId : '',
    username: typeof r.username === 'string' ? r.username : '',
    displayName: typeof r.displayName === 'string' ? r.displayName : 'RIVEN Member',
    email: typeof r.email === 'string' ? r.email : '',
    avatarUrl: typeof r.avatarUrl === 'string' ? r.avatarUrl : '',
    accountStatus,
    provider,
    lastActiveAt: typeof r.lastActiveAt === 'number' && Number.isFinite(r.lastActiveAt) ? r.lastActiveAt : 0,
  };
}

export function listSavedAccounts(): SavedAccountSummary[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(ACCOUNTS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map(sanitizeSummary)
      .filter((item): item is SavedAccountSummary => item !== null)
      .sort((a, b) => b.lastActiveAt - a.lastActiveAt)
      .slice(0, MAX_SAVED_ACCOUNTS);
  } catch {
    return [];
  }
}

function writeSavedAccounts(accounts: SavedAccountSummary[]): void {
  if (typeof window === 'undefined') return;
  try {
    const trimmed = accounts
      .slice()
      .sort((a, b) => b.lastActiveAt - a.lastActiveAt)
      .slice(0, MAX_SAVED_ACCOUNTS);
    localStorage.setItem(ACCOUNTS_STORAGE_KEY, JSON.stringify(trimmed));
    emit(trimmed);
  } catch {
    // Ignore storage quota errors
  }
}

export function subscribeSavedAccounts(listener: DirectoryListener): () => void {
  listeners.add(listener);
  listener(listSavedAccounts());
  return () => {
    listeners.delete(listener);
  };
}

function detectProvider(user: User): 'google' | 'password' {
  const hasGoogle = user.providerData?.some((p) => p.providerId === 'google.com');
  return hasGoogle ? 'google' : 'password';
}

/**
 * Records strictly non-sensitive directory metadata for fast account switching.
 * Passwords, ID tokens, and refresh tokens are never persisted here.
 */
export function recordSavedAccount(user: User, profile: PublicUser | null): void {
  if (!user?.uid) return;
  const existing = listSavedAccounts().filter((item) => item.uid !== user.uid);
  const summary: SavedAccountSummary = {
    uid: user.uid,
    publicId: profile?.publicId ?? '',
    username: profile?.username ?? '',
    displayName: profile?.displayName || user.displayName || profile?.username || user.email || 'RIVEN Member',
    email: user.email ?? '',
    avatarUrl: profile?.avatarUrl || user.photoURL || '',
    accountStatus: profile?.accountStatus ?? 'active',
    provider: detectProvider(user),
    lastActiveAt: Date.now(),
  };
  writeSavedAccounts([summary, ...existing]);
}

export function removeSavedAccount(uid: string): SavedAccountSummary[] {
  const next = listSavedAccounts().filter((item) => item.uid !== uid);
  writeSavedAccounts(next);
  return next;
}

export function clearAllSavedAccounts(): void {
  writeSavedAccounts([]);
}

async function syncSwitchedUserPrivateInfo(user: User): Promise<void> {
  if (!user.email) return;
  const ref = doc(db, 'users', user.uid, 'private', 'info');
  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      await setDoc(ref, {
        uid: user.uid,
        email: user.email,
        emailVerified: user.emailVerified,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, {
        email: user.email,
        emailVerified: user.emailVerified,
        updatedAt: serverTimestamp(),
      });
    }
  } catch {
    // Non-blocking sync
  }
}

function clearSessionCachesWithoutDeletingDrafts(): void {
  clearMessagingProfileCache();
  if (typeof navigator !== 'undefined' && navigator.serviceWorker?.controller) {
    navigator.serviceWorker.controller.postMessage({ type: 'CLEAR_RUNTIME_CACHES' });
  }
}

export async function switchToGoogleAccount(emailHint?: string): Promise<User> {
  const previousUid = auth.currentUser?.uid ?? null;
  const provider = new GoogleAuthProvider();
  const params: Record<string, string> = { prompt: 'select_account' };
  if (emailHint && emailHint.trim()) {
    params.login_hint = emailHint.trim();
  }
  provider.setCustomParameters(params);

  const credential = await signInWithPopup(auth, provider);
  if (previousUid && previousUid !== credential.user.uid) {
    realtimeManager.stop();
    clearSessionCachesWithoutDeletingDrafts();
  }
  await syncSwitchedUserPrivateInfo(credential.user);
  return credential.user;
}

export async function switchToPasswordAccount(email: string, password: string): Promise<User> {
  const previousUid = auth.currentUser?.uid ?? null;
  const credential = await signInWithEmailAndPassword(auth, email.trim(), password);
  await credential.user.reload().catch(() => undefined);
  if (previousUid && previousUid !== credential.user.uid) {
    realtimeManager.stop();
    clearSessionCachesWithoutDeletingDrafts();
  }
  await syncSwitchedUserPrivateInfo(credential.user);
  return credential.user;
}

export async function signOutAllAccounts(): Promise<void> {
  const saved = listSavedAccounts();
  const currentUid = auth.currentUser?.uid;
  const allUids = new Set<string>(saved.map((a) => a.uid));
  if (currentUid) allUids.add(currentUid);

  realtimeManager.stop();
  clearMessagingProfileCache();
  for (const uid of allUids) {
    await clearRuntimeCachesAndOfflineMedia(uid).catch(() => undefined);
  }
  clearAllSavedAccounts();
  await signOut(auth);
}
