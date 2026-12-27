import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import { apiRequest } from '../lib/api/client';
import { db } from '../lib/firebase/client';
import { handleFirestoreError, OperationType } from '../lib/firebase/errorHandler';
import type {
  NotificationPreviewMode,
  NotificationType,
  UserDeviceRecord,
  UserNotification,
  UserSettings,
} from '../types/domain';

const DEVICE_ID_STORAGE_KEY = 'riven.device.id_v1';

export interface NotificationCapabilities {
  fcmConfigured: boolean;
  browserWebPushSupported: boolean;
  missingConfig: string[];
}

function makeNotificationId(): string {
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  return `ntf_${Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')}`;
}

export function getStableDeviceId(): string {
  if (typeof window === 'undefined') return 'dev_server';
  try {
    const existing = localStorage.getItem(DEVICE_ID_STORAGE_KEY);
    if (existing && /^[a-zA-Z0-9_-]{6,64}$/.test(existing)) return existing;
    const bytes = new Uint8Array(8);
    crypto.getRandomValues(bytes);
    const created = `dev_${Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')}`;
    localStorage.setItem(DEVICE_ID_STORAGE_KEY, created);
    return created;
  } catch {
    return 'dev_browser';
  }
}

function detectDeviceMeta(): { label: string; platform: string; browser: string } {
  if (typeof navigator === 'undefined') {
    return { label: 'Web Browser', platform: 'Web', browser: 'Browser' };
  }
  const ua = navigator.userAgent || '';
  const platform = /iPhone|iPad|iPod/.test(ua)
    ? 'iOS'
    : /Android/.test(ua)
      ? 'Android'
      : /Mac/.test(ua)
        ? 'macOS'
        : /Win/.test(ua)
          ? 'Windows'
          : /Linux/.test(ua)
            ? 'Linux'
            : 'Web';
  const browser = /Edg\//.test(ua)
    ? 'Edge'
    : /Chrome\//.test(ua)
      ? 'Chrome'
      : /Firefox\//.test(ua)
        ? 'Firefox'
        : /Safari\//.test(ua)
          ? 'Safari'
          : 'Browser';
  return { label: `${browser} on ${platform}`, platform, browser };
}

function toMillis(val: unknown): number {
  if (val && typeof val === 'object' && 'toMillis' in val && typeof (val as { toMillis: unknown }).toMillis === 'function') {
    return (val as { toMillis: () => number }).toMillis();
  }
  if (typeof val === 'string') {
    const parsed = Date.parse(val);
    return Number.isNaN(parsed) ? 0 : parsed;
  }
  return 0;
}

export function subscribeNotifications(
  uid: string,
  onUpdate: (items: UserNotification[]) => void
): () => void {
  const q = query(collection(db, 'users', uid, 'notifications'), limit(50));
  return onSnapshot(
    q,
    (snap) => {
      const rows = snap.docs
        .map((d) => d.data() as UserNotification)
        .sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt));
      onUpdate(rows);
    },
    (err) => {
      handleFirestoreError(err, OperationType.LIST, `users/${uid}/notifications`);
    }
  );
}

export async function dispatchNotification(params: {
  recipientUid: string;
  senderUid: string;
  type: NotificationType;
  title: string;
  body: string;
  conversationId?: string;
  referenceId?: string;
  dedupeKey?: string;
  isGroupMessage?: boolean;
}): Promise<void> {
  if (!params.recipientUid || params.recipientUid === params.senderUid) return;
  try {
    await apiRequest('/api/notifications/dispatch', {
      method: 'POST',
      body: JSON.stringify({
        recipientUid: params.recipientUid,
        type: params.type,
        title: params.title.trim().slice(0, 120) || 'RIVEN',
        body: params.body.trim().slice(0, 240) || 'New activity',
        conversationId: params.conversationId ?? '',
        referenceId: params.referenceId ?? '',
        dedupeKey: params.dedupeKey,
        isGroupMessage: params.isGroupMessage ?? false,
      }),
    });
  } catch {
    // Fallback to direct Firestore write when permitted (e.g. non-blocked direct conversation notification)
    const notificationId = makeNotificationId();
    try {
      await setDoc(doc(db, 'users', params.recipientUid, 'notifications', notificationId), {
        id: notificationId,
        recipientUid: params.recipientUid,
        senderUid: params.senderUid,
        type: params.type,
        title: params.title.trim().slice(0, 120) || 'RIVEN',
        body: params.body.trim().slice(0, 240) || 'New activity',
        conversationId: params.conversationId ?? '',
        referenceId: params.referenceId ?? '',
        read: false,
        createdAt: serverTimestamp(),
      });
    } catch {
      // Non-blocking: respect recipient block/privacy rejection without failing primary action
    }
  }
}

export async function markNotificationRead(uid: string, notificationId: string): Promise<void> {
  try {
    await updateDoc(doc(db, 'users', uid, 'notifications', notificationId), { read: true });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `users/${uid}/notifications/${notificationId}`);
  }
}

export async function markAllNotificationsRead(
  uid: string,
  notifications: UserNotification[]
): Promise<void> {
  const unread = notifications.filter((n) => !n.read);
  if (unread.length === 0) return;
  try {
    const batch = writeBatch(db);
    for (const item of unread.slice(0, 40)) {
      batch.update(doc(db, 'users', uid, 'notifications', item.id), { read: true });
    }
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `users/${uid}/notifications`);
  }
}

export async function removeNotification(uid: string, notificationId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'users', uid, 'notifications', notificationId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `users/${uid}/notifications/${notificationId}`);
  }
}

export function isWithinQuietHours(settings: UserSettings | null, now: Date = new Date()): boolean {
  if (!settings || settings.quiet_hours_enabled !== true) return false;
  const parse = (raw: string | undefined, fallback: number) => {
    if (!raw) return fallback;
    const m = raw.match(/^(\d{1,2}):(\d{2})$/);
    if (!m) return fallback;
    return Math.min(23, Number(m[1])) * 60 + Math.min(59, Number(m[2]));
  };
  const startMin = parse(settings.quiet_hours_start, 22 * 60);
  const endMin = parse(settings.quiet_hours_end, 7 * 60);
  if (startMin === endMin) return false;

  const tz = settings.quiet_hours_timezone || 'UTC';
  let currentMin = now.getUTCHours() * 60 + now.getUTCMinutes();
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: tz,
      hour12: false,
      hour: '2-digit',
      minute: '2-digit',
    }).formatToParts(now);
    const h = Number(parts.find((p) => p.type === 'hour')?.value ?? '0') % 24;
    const min = Number(parts.find((p) => p.type === 'minute')?.value ?? '0');
    currentMin = h * 60 + min;
  } catch {
    // Fallback to UTC above
  }

  return startMin > endMin
    ? currentMin >= startMin || currentMin < endMin
    : currentMin >= startMin && currentMin < endMin;
}

export function isNotificationCategoryEnabled(
  settings: UserSettings | null,
  type: NotificationType
): boolean {
  if (!settings) return true;
  if (settings.notify_in_app === false) return false;
  if (type === 'message' && settings.notify_messages === false) return false;
  if (type === 'message_request' && settings.notify_requests === false) return false;
  if (type === 'group_mention' && settings.notify_mentions === false) return false;
  if (type === 'community_announcement' && settings.notify_announcements === false) return false;
  if (type === 'community_activity' && settings.notify_community_activity === false) return false;
  if (type === 'moment' && settings.notify_moments === false) return false;
  if (type === 'call' && settings.notify_calls === false) return false;
  if (type === 'missed_call' && settings.notify_missed_calls === false) return false;
  if ((type === 'live_room_invite' || type === 'live_room_speaker') && settings.notify_live_rooms === false) {
    return false;
  }
  if (type === 'live_room_activity' && settings.notify_live_room_activity === false) return false;
  if (type === 'ai_update' && settings.notify_ai === false) return false;
  if (type === 'task_reminder' && settings.notify_tasks === false) return false;
  if (type === 'scheduled_event' && settings.notify_events === false) return false;
  return true;
}

export function shouldAlertNow(settings: UserSettings | null, type: NotificationType): boolean {
  if (!isNotificationCategoryEnabled(settings, type)) return false;
  if (isWithinQuietHours(settings)) {
    if ((type === 'call' || type === 'missed_call') && settings?.quiet_hours_bypass_calls) return true;
    if (type === 'group_mention' && settings?.quiet_hours_bypass_mentions) return true;
    return false;
  }
  return true;
}

export function formatNotificationPreview(
  settings: UserSettings | null,
  notification: UserNotification
): { title: string; body: string } {
  const mode: NotificationPreviewMode = settings?.notify_preview_mode ?? 'full';
  const normalizedBody = notification.body.trim().toLowerCase();
  const isSensitivePreview =
    normalizedBody === 'whisper message' ||
    normalizedBody.startsWith('hidden message');

  if (mode === 'generic') {
    return { title: 'RIVEN', body: 'You have new activity. Open RIVEN to view.' };
  }
  if (isSensitivePreview) {
    return {
      title: notification.title,
      body:
        normalizedBody === 'whisper message'
          ? 'Sent a Whisper message'
          : 'Sent a hidden message',
    };
  }
  if (mode === 'sender') {
    const label =
      notification.type === 'call'
        ? 'Incoming call'
        : notification.type === 'missed_call'
          ? 'Missed call'
          : notification.type === 'live_room_invite'
            ? 'Live Room invitation'
            : notification.type === 'message_request'
              ? 'New message request'
              : 'New notification';
    return { title: notification.title, body: label };
  }
  return { title: notification.title, body: notification.body };
}

export function playSubtleNotificationSound(): void {
  if (typeof window === 'undefined') return;
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(660, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(880, ctx.currentTime + 0.08);
    gain.gain.setValueAtTime(0.05, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.22);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.24);
    window.setTimeout(() => void ctx.close().catch(() => undefined), 400);
  } catch {
    // Ignore autoplay/audio restriction errors
  }
}

export function getBrowserNotificationPermission(): NotificationPermission | 'unsupported' {
  if (typeof window === 'undefined' || !('Notification' in window)) return 'unsupported';
  return Notification.permission;
}

export async function requestOptInBrowserNotifications(): Promise<NotificationPermission | 'unsupported'> {
  if (typeof window === 'undefined' || !('Notification' in window)) return 'unsupported';
  if (Notification.permission === 'granted') return 'granted';
  if (Notification.permission === 'denied') return 'denied';
  return Notification.requestPermission();
}

export function getNotificationCapabilities(): Promise<NotificationCapabilities> {
  return apiRequest<NotificationCapabilities>('/api/notifications/capabilities', {
    method: 'GET',
  });
}

export async function registerCurrentDevice(
  uid: string,
  tokenRef = ''
): Promise<UserDeviceRecord> {
  const id = getStableDeviceId();
  const meta = detectDeviceMeta();
  const permission = getBrowserNotificationPermission();
  const payload = {
    id,
    label: meta.label,
    platform: meta.platform,
    browser: meta.browser,
    permission,
    tokenRef: tokenRef.trim().slice(0, 256),
    active: true,
  };
  try {
    await apiRequest('/api/notifications/devices', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  } catch {
    await setDoc(doc(db, 'users', uid, 'devices', id), {
      ...payload,
      uid,
      lastSeenAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }
  return { ...payload, uid };
}

export async function revokeRegisteredDevice(uid: string, deviceId: string): Promise<void> {
  try {
    await apiRequest(`/api/notifications/devices/${encodeURIComponent(deviceId)}`, {
      method: 'DELETE',
    });
  } catch {
    await deleteDoc(doc(db, 'users', uid, 'devices', deviceId));
  }
}

export async function listRegisteredDevices(uid: string): Promise<UserDeviceRecord[]> {
  try {
    const snap = await getDocs(query(collection(db, 'users', uid, 'devices'), limit(20)));
    return snap.docs
      .map((d) => d.data() as UserDeviceRecord)
      .sort((a, b) => toMillis(b.updatedAt) - toMillis(a.updatedAt));
  } catch {
    return [];
  }
}

let lastBrowserNotificationAt = 0;

export function triggerRateLimitedBrowserNotification(
  settings: UserSettings | null,
  notification: UserNotification
): void {
  if (!shouldAlertNow(settings, notification.type)) return;

  if (settings?.notify_sound === true && typeof document !== 'undefined' && document.visibilityState === 'visible') {
    playSubtleNotificationSound();
  }

  if (typeof window === 'undefined' || !('Notification' in window)) return;
  if (settings?.notify_push !== true) return;
  if (Notification.permission !== 'granted') return;
  if (typeof document !== 'undefined' && document.visibilityState === 'visible') return;

  const now = Date.now();
  if (now - lastBrowserNotificationAt < 3500) return;
  lastBrowserNotificationAt = now;

  const safe = formatNotificationPreview(settings, notification);
  try {
    const note = new Notification(safe.title, {
      body: safe.body,
      tag: notification.conversationId || notification.id,
    });
    window.setTimeout(() => note.close(), 5000);
  } catch {
    // Ignore browser notification errors in restricted frames
  }
}
