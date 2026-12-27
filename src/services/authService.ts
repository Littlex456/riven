import {
  applyActionCode,
  confirmPasswordReset,
  createUserWithEmailAndPassword,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  verifyBeforeUpdateEmail,
  verifyPasswordResetCode,
  type User,
} from 'firebase/auth';
import { doc, getDoc, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import { auth, db, googleProvider } from '../lib/firebase/client';
import { handleFirestoreError, OperationType } from '../lib/firebase/errorHandler';
import { clearMessagingProfileCache } from './messagingService';
import { clearRuntimeCachesAndOfflineMedia } from './outboxService';
import { realtimeManager } from './realtimeService';

function getOriginUrl(path: string): string {
  if (typeof window === 'undefined') return path;
  return `${window.location.origin}${path}`;
}

export function mapAuthError(error: unknown, context: 'login' | 'signup' | 'reset' | 'verify' | 'general'): string {
  const code =
    typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { code: unknown }).code)
      : '';

  if (code === 'auth/network-request-failed') {
    return 'Network connection failed. Check your connection and try again.';
  }
  if (code === 'auth/too-many-requests') {
    return 'Too many attempts. Please wait a few minutes before trying again.';
  }
  if (code === 'auth/user-disabled') {
    return 'This account has been disabled. Contact support for assistance.';
  }
  if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
    return 'Google sign-in was cancelled before completion.';
  }
  if (code === 'auth/popup-blocked') {
    return 'Pop-up was blocked by your browser. Allow pop-ups for this site and try again.';
  }
  if (code === 'auth/unauthorized-domain') {
    return 'This app domain is not yet authorized in Firebase Authentication. Add it under Authentication → Settings → Authorized domains.';
  }
  if (code === 'auth/account-exists-with-different-credential') {
    return 'An account already exists with this email using a different sign-in method. Try signing in with that method instead.';
  }
  if (code === 'auth/web-storage-unsupported') {
    return 'Your browser is blocking storage required for sign-in. Enable cookies/storage and try again.';
  }
  if (code === 'auth/operation-not-allowed') {
    return context === 'login' || context === 'signup'
      ? 'Email/password sign-in is not enabled yet in Firebase Authentication. Use Continue with Google, or enable Email/Password in the Firebase console.'
      : 'This sign-in method is not enabled yet in Firebase Authentication.';
  }
  if (code === 'auth/expired-action-code') {
    return 'This verification or reset link has expired. Request a new one.';
  }
  if (code === 'auth/invalid-action-code') {
    return 'This link is invalid or has already been used.';
  }
  if (code === 'auth/requires-recent-login') {
    return 'For security, please sign out and sign back in before changing your email.';
  }

  if (context === 'login') {
    if (
      code === 'auth/invalid-credential' ||
      code === 'auth/wrong-password' ||
      code === 'auth/user-not-found' ||
      code === 'auth/invalid-email'
    ) {
      return 'Invalid email or password.';
    }
  }

  if (context === 'signup') {
    if (code === 'auth/email-already-in-use') {
      return 'Unable to create an account with this email. If you already registered, try signing in or resetting your password.';
    }
    if (code === 'auth/weak-password') {
      return 'Choose a stronger password (at least 8 characters with letters and numbers).';
    }
  }

  if (context === 'reset') {
    if (code === 'auth/user-not-found') {
      // Never leak account existence
      return '';
    }
  }

  if (error instanceof Error && error.message) {
    return error.message;
  }
  return 'Authentication failed. Please try again.';
}

async function syncPrivateUserInfo(user: User): Promise<void> {
  if (!user.email) return;
  const path = `users/${user.uid}/private/info`;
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
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function registerWithEmail(email: string, password: string): Promise<User> {
  const credential = await createUserWithEmailAndPassword(auth, email.trim(), password);
  await syncPrivateUserInfo(credential.user);
  await sendEmailVerification(credential.user, {
    url: getOriginUrl('/auth/verify-email'),
  });
  return credential.user;
}

export async function loginWithEmail(email: string, password: string): Promise<User> {
  const credential = await signInWithEmailAndPassword(auth, email.trim(), password);
  await credential.user.reload();
  await syncPrivateUserInfo(credential.user);
  return credential.user;
}

export async function loginWithGoogle(): Promise<User> {
  const credential = await signInWithPopup(auth, googleProvider);
  await syncPrivateUserInfo(credential.user);
  return credential.user;
}

export async function resendVerificationEmail(user: User): Promise<void> {
  await sendEmailVerification(user, {
    url: getOriginUrl('/auth/verify-email'),
  });
}

export async function changeVerificationEmail(user: User, newEmail: string): Promise<void> {
  await verifyBeforeUpdateEmail(user, newEmail.trim(), {
    url: getOriginUrl('/auth/verify-email'),
  });
}

export async function refreshVerificationState(user: User): Promise<boolean> {
  await user.reload();
  await user.getIdToken(true);
  if (user.emailVerified) {
    await syncPrivateUserInfo(user);
  }
  return user.emailVerified;
}

export async function requestPasswordReset(email: string): Promise<void> {
  try {
    await sendPasswordResetEmail(auth, email.trim(), {
      url: getOriginUrl('/auth/login'),
    });
  } catch (err) {
    const code =
      typeof err === 'object' && err !== null && 'code' in err
        ? String((err as { code: unknown }).code)
        : '';
    // Prevent account enumeration on reset requests
    if (code === 'auth/user-not-found') return;
    throw err;
  }
}

export async function verifyActionResetCode(oobCode: string): Promise<string> {
  return verifyPasswordResetCode(auth, oobCode);
}

export async function confirmActionPasswordReset(oobCode: string, newPassword: string): Promise<void> {
  await confirmPasswordReset(auth, oobCode, newPassword);
}

export async function applyEmailActionVerification(oobCode: string): Promise<void> {
  await applyActionCode(auth, oobCode);
  if (auth.currentUser) {
    await refreshVerificationState(auth.currentUser);
  }
}

export async function logoutUser(): Promise<void> {
  const prevUid = auth.currentUser?.uid;
  realtimeManager.stop();
  clearMessagingProfileCache();
  await clearRuntimeCachesAndOfflineMedia(prevUid).catch(() => undefined);
  await signOut(auth);
}
