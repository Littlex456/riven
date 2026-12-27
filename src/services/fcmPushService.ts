import { getMessaging, getToken, isSupported, onMessage, type MessagePayload } from 'firebase/messaging';
import { firebaseApp } from '../lib/firebase/client';
import {
  registerCurrentDevice,
  requestOptInBrowserNotifications,
} from './notificationService';

export type FcmEnableStatus =
  | 'registered'
  | 'missing_vapid'
  | 'unsupported'
  | 'denied'
  | 'error';

export interface FcmEnableResult {
  status: FcmEnableStatus;
  token?: string;
  message: string;
}

export function getFirebaseVapidKey(): string {
  const key = import.meta.env.VITE_FIREBASE_VAPID_KEY;
  return typeof key === 'string' ? key.trim() : '';
}

export function isFcmVapidConfigured(): boolean {
  return getFirebaseVapidKey().length > 10;
}

export async function enableFcmWebPush(uid: string): Promise<FcmEnableResult> {
  const permission = await requestOptInBrowserNotifications();
  if (permission === 'unsupported') {
    return {
      status: 'unsupported',
      message: 'This browser does not support Web Push notifications.',
    };
  }
  if (permission === 'denied') {
    return {
      status: 'denied',
      message:
        'Notifications are blocked in browser site settings. Allow notifications in your address bar to enable alerts.',
    };
  }

  const vapidKey = getFirebaseVapidKey();
  if (!vapidKey) {
    await registerCurrentDevice(uid, '');
    return {
      status: 'missing_vapid',
      message:
        'Browser alerts enabled for open/background tabs. Full closed-tab Web Push requires VITE_FIREBASE_VAPID_KEY.',
    };
  }

  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) {
    await registerCurrentDevice(uid, '');
    return {
      status: 'unsupported',
      message: 'Service Workers are unavailable in this browser environment.',
    };
  }

  const supported = await isSupported().catch(() => false);
  if (!supported) {
    await registerCurrentDevice(uid, '');
    return {
      status: 'unsupported',
      message: 'Firebase Cloud Messaging is not supported in this browser.',
    };
  }

  try {
    const registration = await navigator.serviceWorker.register('/sw.js', { scope: '/' });
    await navigator.serviceWorker.ready;
    const messaging = getMessaging(firebaseApp);
    const token = await getToken(messaging, {
      vapidKey,
      serviceWorkerRegistration: registration,
    });
    if (!token) {
      await registerCurrentDevice(uid, '');
      return {
        status: 'error',
        message: 'Could not obtain a Web Push token from the browser.',
      };
    }

    await registerCurrentDevice(uid, token);
    return {
      status: 'registered',
      token,
      message: 'Web Push alerts enabled and this device token is registered.',
    };
  } catch (err) {
    await registerCurrentDevice(uid, '').catch(() => undefined);
    return {
      status: 'error',
      message:
        err instanceof Error
          ? err.message
          : 'Unable to activate Web Push in this browser right now.',
    };
  }
}

export async function subscribeForegroundFcmMessages(
  onPayload: (payload: MessagePayload) => void
): Promise<(() => void) | null> {
  if (!isFcmVapidConfigured()) return null;
  const supported = await isSupported().catch(() => false);
  if (!supported) return null;
  try {
    const messaging = getMessaging(firebaseApp);
    return onMessage(messaging, onPayload);
  } catch {
    return null;
  }
}
