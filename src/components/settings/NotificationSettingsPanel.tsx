import { useCallback, useEffect, useState } from 'react';
import {
  Bell,
  Clock,
  Laptop,
  RefreshCw,
  ShieldAlert,
  Trash2,
  Volume2,
} from 'lucide-react';
import { doc, serverTimestamp, updateDoc } from 'firebase/firestore';
import { Button } from '../ui/Button';
import { Surface } from '../ui/Surface';
import { Toggle } from '../ui/Toggle';
import { PREVIEW_MODE_OPTIONS } from '../../constants/personalization';
import { db } from '../../lib/firebase/client';
import { enableFcmWebPush, isFcmVapidConfigured } from '../../services/fcmPushService';
import {
  getBrowserNotificationPermission,
  getNotificationCapabilities,
  getStableDeviceId,
  isWithinQuietHours,
  listRegisteredDevices,
  playSubtleNotificationSound,
  revokeRegisteredDevice,
  type NotificationCapabilities,
} from '../../services/notificationService';
import type {
  NotificationPreviewMode,
  UserDeviceRecord,
  UserSettings,
} from '../../types/domain';

const TIMEZONE_OPTIONS = [
  'UTC',
  'America/New_York',
  'America/Chicago',
  'America/Denver',
  'America/Los_Angeles',
  'Europe/London',
  'Europe/Berlin',
  'Africa/Lagos',
  'Asia/Dubai',
  'Asia/Kolkata',
  'Asia/Singapore',
  'Asia/Tokyo',
  'Australia/Sydney',
];

function detectedBrowserTimezone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    return 'UTC';
  }
}

export function NotificationSettingsPanel({
  uid,
  settings,
  onSaved,
}: {
  uid: string;
  settings: UserSettings | null;
  onSaved?: () => Promise<void> | void;
}) {
  const [notifyInApp, setNotifyInApp] = useState(settings?.notify_in_app ?? true);
  const [notifyPush, setNotifyPush] = useState(settings?.notify_push ?? false);
  const [notifySound, setNotifySound] = useState(settings?.notify_sound ?? false);
  const [previewMode, setPreviewMode] = useState<NotificationPreviewMode>(
    settings?.notify_preview_mode ?? 'full'
  );

  // Categories
  const [notifyMessages, setNotifyMessages] = useState(settings?.notify_messages ?? true);
  const [notifyGroupMessages, setNotifyGroupMessages] = useState(settings?.notify_group_messages ?? true);
  const [notifyRequests, setNotifyRequests] = useState(settings?.notify_requests ?? true);
  const [notifyMentions, setNotifyMentions] = useState(settings?.notify_mentions ?? true);
  const [notifyCommunityActivity, setNotifyCommunityActivity] = useState(
    settings?.notify_community_activity ?? true
  );
  const [notifyAnnouncements, setNotifyAnnouncements] = useState(settings?.notify_announcements ?? true);
  const [notifyMoments, setNotifyMoments] = useState(settings?.notify_moments ?? true);
  const [notifyCalls, setNotifyCalls] = useState(settings?.notify_calls ?? true);
  const [notifyMissedCalls, setNotifyMissedCalls] = useState(settings?.notify_missed_calls ?? true);
  const [notifyLiveRooms, setNotifyLiveRooms] = useState(settings?.notify_live_rooms ?? true);
  const [notifyLiveRoomActivity, setNotifyLiveRoomActivity] = useState(
    settings?.notify_live_room_activity ?? true
  );
  const [notifyAi, setNotifyAi] = useState(settings?.notify_ai ?? true);
  const [notifyTasks, setNotifyTasks] = useState(settings?.notify_tasks ?? true);
  const [notifyEvents, setNotifyEvents] = useState(settings?.notify_events ?? true);

  // Quiet hours
  const [quietEnabled, setQuietEnabled] = useState(settings?.quiet_hours_enabled ?? false);
  const [quietStart, setQuietStart] = useState(settings?.quiet_hours_start || '22:00');
  const [quietEnd, setQuietEnd] = useState(settings?.quiet_hours_end || '07:00');
  const [quietTimezone, setQuietTimezone] = useState(
    settings?.quiet_hours_timezone || detectedBrowserTimezone()
  );
  const [bypassCalls, setBypassCalls] = useState(settings?.quiet_hours_bypass_calls ?? true);
  const [bypassMentions, setBypassMentions] = useState(settings?.quiet_hours_bypass_mentions ?? false);

  // Permissions & devices
  const [permission, setPermission] = useState<NotificationPermission | 'unsupported'>(() =>
    getBrowserNotificationPermission()
  );
  const [capabilities, setCapabilities] = useState<NotificationCapabilities | null>(null);
  const [devices, setDevices] = useState<UserDeviceRecord[]>([]);
  const [busyDevice, setBusyDevice] = useState(false);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const currentDeviceId = getStableDeviceId();

  useEffect(() => {
    if (!settings) return;
    setNotifyInApp(settings.notify_in_app ?? true);
    setNotifyPush(settings.notify_push ?? false);
    setNotifySound(settings.notify_sound ?? false);
    setPreviewMode(settings.notify_preview_mode ?? 'full');
    setNotifyMessages(settings.notify_messages ?? true);
    setNotifyGroupMessages(settings.notify_group_messages ?? true);
    setNotifyRequests(settings.notify_requests ?? true);
    setNotifyMentions(settings.notify_mentions ?? true);
    setNotifyCommunityActivity(settings.notify_community_activity ?? true);
    setNotifyAnnouncements(settings.notify_announcements ?? true);
    setNotifyMoments(settings.notify_moments ?? true);
    setNotifyCalls(settings.notify_calls ?? true);
    setNotifyMissedCalls(settings.notify_missed_calls ?? true);
    setNotifyLiveRooms(settings.notify_live_rooms ?? true);
    setNotifyLiveRoomActivity(settings.notify_live_room_activity ?? true);
    setNotifyAi(settings.notify_ai ?? true);
    setNotifyTasks(settings.notify_tasks ?? true);
    setNotifyEvents(settings.notify_events ?? true);
    setQuietEnabled(settings.quiet_hours_enabled ?? false);
    setQuietStart(settings.quiet_hours_start || '22:00');
    setQuietEnd(settings.quiet_hours_end || '07:00');
    setQuietTimezone(settings.quiet_hours_timezone || detectedBrowserTimezone());
    setBypassCalls(settings.quiet_hours_bypass_calls ?? true);
    setBypassMentions(settings.quiet_hours_bypass_mentions ?? false);
  }, [settings]);

  const loadDevicesAndCaps = useCallback(async () => {
    if (!uid) return;
    const [devRows, caps] = await Promise.all([
      listRegisteredDevices(uid),
      getNotificationCapabilities().catch(() => null),
    ]);
    setDevices(devRows);
    setCapabilities(caps);
    setPermission(getBrowserNotificationPermission());
  }, [uid]);

  useEffect(() => {
    void loadDevicesAndCaps();
  }, [loadDevicesAndCaps]);

  const handleRequestPermission = async () => {
    setBusyDevice(true);
    setError(null);
    setFeedback(null);
    try {
      const result = await enableFcmWebPush(uid);
      setPermission(getBrowserNotificationPermission());
      await loadDevicesAndCaps();
      if (result.status === 'registered' || result.status === 'missing_vapid') {
        setNotifyPush(true);
        setFeedback(result.message);
      } else if (result.status === 'denied') {
        setNotifyPush(false);
        setError(result.message);
      } else {
        setError(result.message);
      }
    } finally {
      setBusyDevice(false);
    }
  };

  const handleRegisterDevice = async () => {
    setBusyDevice(true);
    setError(null);
    setFeedback(null);
    try {
      const result = await enableFcmWebPush(uid);
      setPermission(getBrowserNotificationPermission());
      await loadDevicesAndCaps();
      if (result.status === 'registered' || result.status === 'missing_vapid') {
        setFeedback(result.message);
      } else {
        setError(result.message);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to register device.');
    } finally {
      setBusyDevice(false);
    }
  };

  const handleRevokeDevice = async (deviceId: string) => {
    setBusyDevice(true);
    try {
      await revokeRegisteredDevice(uid, deviceId);
      setDevices((prev) => prev.filter((d) => d.id !== deviceId));
      setFeedback('Device removed from your account.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to remove device.');
    } finally {
      setBusyDevice(false);
    }
  };

  const handleSave = async () => {
    setSaving(true);
    setError(null);
    setFeedback(null);
    try {
      await updateDoc(doc(db, 'userSettings', uid), {
        notify_in_app: notifyInApp,
        notify_push: notifyPush,
        notify_sound: notifySound,
        notify_preview_mode: previewMode,
        notify_messages: notifyMessages,
        notify_group_messages: notifyGroupMessages,
        notify_requests: notifyRequests,
        notify_mentions: notifyMentions,
        notify_community_activity: notifyCommunityActivity,
        notify_announcements: notifyAnnouncements,
        notify_moments: notifyMoments,
        notify_calls: notifyCalls,
        notify_missed_calls: notifyMissedCalls,
        notify_live_rooms: notifyLiveRooms,
        notify_live_room_activity: notifyLiveRoomActivity,
        notify_ai: notifyAi,
        notify_tasks: notifyTasks,
        notify_events: notifyEvents,
        quiet_hours_enabled: quietEnabled,
        quiet_hours_start: quietStart,
        quiet_hours_end: quietEnd,
        quiet_hours_timezone: quietTimezone,
        quiet_hours_bypass_calls: bypassCalls,
        quiet_hours_bypass_mentions: bypassMentions,
        updatedAt: serverTimestamp(),
      });
      await onSaved?.();
      setFeedback('Notification preferences saved and synced.');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to save notification preferences.';
      setError(msg);
      console.error('NotificationSettingsPanel save error:', err);
    } finally {
      setSaving(false);
    }
  };

  const quietActiveNow = isWithinQuietHours({
    ...(settings ?? ({} as UserSettings)),
    quiet_hours_enabled: quietEnabled,
    quiet_hours_start: quietStart,
    quiet_hours_end: quietEnd,
    quiet_hours_timezone: quietTimezone,
  });

  const allTimezones = TIMEZONE_OPTIONS.includes(quietTimezone)
    ? TIMEZONE_OPTIONS
    : [quietTimezone, ...TIMEZONE_OPTIONS];

  return (
    <Surface padding="md" className="flex flex-col gap-5">
      <div className="pb-4 border-b border-[var(--riven-border)] flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Bell className="size-4 text-[var(--riven-accent)]" aria-hidden="true" />
          <div>
            <h2 className="text-base font-semibold text-[var(--riven-text-primary)]">
              Notifications &amp; Quiet Hours
            </h2>
            <p className="text-xs text-[var(--riven-text-muted)] mt-0.5">
              Control categories, preview privacy, quiet hours, and registered devices.
            </p>
          </div>
        </div>
        {quietEnabled && (
          <span className="text-[11px] font-mono text-[var(--riven-text-secondary)]">
            {quietActiveNow ? 'Quiet hours active' : 'Quiet hours scheduled'}
          </span>
        )}
      </div>

      {feedback && (
        <p role="status" className="px-3 py-2 rounded-[var(--riven-radius-sm)] border border-[var(--riven-accent)]/30 bg-[var(--riven-accent-soft)] text-xs text-[var(--riven-text-primary)]">
          {feedback}
        </p>
      )}
      {error && (
        <p role="alert" className="px-3 py-2 rounded-[var(--riven-radius-sm)] border border-[var(--riven-danger)]/40 bg-[var(--riven-danger-soft)] text-xs text-[var(--riven-danger)]">
          {error}
        </p>
      )}

      {/* Browser Permission & FCM Delivery Status */}
      <div className="p-3.5 rounded-[var(--riven-radius-md)] border border-[var(--riven-border)] bg-[var(--riven-bg-canvas)] flex flex-col gap-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="text-xs font-semibold text-[var(--riven-text-primary)]">
              Device notification permission:{' '}
              <span className="font-mono capitalize">{permission}</span>
            </p>
            <p className="text-[11px] text-[var(--riven-text-muted)] mt-0.5">
              {permission === 'granted'
                ? 'This browser allows opt-in desktop/background alerts.'
                : permission === 'denied'
                  ? 'Blocked by browser. Click the lock/settings icon in the address bar → Notifications → Allow.'
                  : permission === 'unsupported'
                    ? 'This browser environment does not support the Notification API.'
                    : 'Not granted yet. Enable notifications below to receive alerts when RIVEN is in the background.'}
            </p>
          </div>
          {permission === 'default' && (
            <Button type="button" variant="secondary" size="sm" onClick={() => void handleRequestPermission()}>
              Enable alerts
            </Button>
          )}
        </div>
        {capabilities && !capabilities.fcmConfigured && (
          <div className="pt-2 border-t border-[var(--riven-border)] flex items-start gap-2 text-[11px] text-[var(--riven-text-secondary)]">
            <ShieldAlert className="size-3.5 shrink-0 mt-0.5 text-[var(--riven-accent)]" aria-hidden="true" />
            <span>
              Closed-tab Web Push needs{' '}
              {!isFcmVapidConfigured() ? 'VITE_FIREBASE_VAPID_KEY' : 'server push credentials'}{' '}
              configured. In-app notifications, quiet hours, preview privacy, and background-tab
              alerts are active right now.
            </span>
          </div>
        )}
      </div>

      {/* Sound & Message Previews */}
      <div className="flex flex-col gap-3">
        <div className="divide-y divide-[var(--riven-border)]">
          <Toggle
            checked={notifyInApp}
            onChange={setNotifyInApp}
            label="In-app notification feed"
            description="Show updates in the RIVEN notification bell."
          />
          <Toggle
            checked={notifyPush}
            onChange={(val) => {
              if (val && permission !== 'granted') {
                void handleRequestPermission();
              } else {
                setNotifyPush(val);
              }
            }}
            label="Background browser alerts"
            description="Opt-in desktop alerts when this tab is hidden."
          />
          <div className="flex items-center justify-between gap-2 py-1">
            <div className="flex-1 min-w-0">
              <Toggle
                checked={notifySound}
                onChange={setNotifySound}
                label="Notification sound"
                description="Play a subtle tone on incoming foreground alerts."
              />
            </div>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              leftIcon={<Volume2 className="size-3.5" />}
              onClick={playSubtleNotificationSound}
            >
              Test
            </Button>
          </div>
        </div>

        <div className="flex flex-col gap-1.5 pt-2 border-t border-[var(--riven-border)]">
          <label className="text-xs font-semibold text-[var(--riven-text-primary)]">
            Notification message previews
          </label>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            {PREVIEW_MODE_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                aria-pressed={previewMode === opt.id}
                onClick={() => setPreviewMode(opt.id)}
                className={`p-2.5 rounded-[var(--riven-radius-md)] border text-left cursor-pointer transition-colors ${
                  previewMode === opt.id
                    ? 'border-[var(--riven-accent)] bg-[var(--riven-accent-soft)]'
                    : 'border-[var(--riven-border)] bg-[var(--riven-bg-canvas)] hover:bg-[var(--riven-bg-subtle)]'
                }`}
              >
                <p className="text-xs font-semibold text-[var(--riven-text-primary)]">{opt.label}</p>
                <p className="text-[11px] text-[var(--riven-text-muted)] mt-0.5">{opt.description}</p>
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Category Toggles */}
      <div className="pt-4 border-t border-[var(--riven-border)] flex flex-col gap-2">
        <p className="text-xs font-semibold text-[var(--riven-text-primary)]">Categories</p>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 divide-y sm:divide-y-0 divide-[var(--riven-border)]">
          <Toggle checked={notifyMessages} onChange={setNotifyMessages} label="Direct messages" />
          <Toggle checked={notifyGroupMessages} onChange={setNotifyGroupMessages} label="Group messages" />
          <Toggle checked={notifyRequests} onChange={setNotifyRequests} label="Message requests" />
          <Toggle checked={notifyMentions} onChange={setNotifyMentions} label="Mentions (@username)" />
          <Toggle checked={notifyCommunityActivity} onChange={setNotifyCommunityActivity} label="Community activity" />
          <Toggle checked={notifyAnnouncements} onChange={setNotifyAnnouncements} label="Community announcements" />
          <Toggle checked={notifyLiveRooms} onChange={setNotifyLiveRooms} label="Live Room invitations" />
          <Toggle checked={notifyLiveRoomActivity} onChange={setNotifyLiveRoomActivity} label="Live Room activity" />
          <Toggle checked={notifyCalls} onChange={setNotifyCalls} label="Incoming calls" />
          <Toggle checked={notifyMissedCalls} onChange={setNotifyMissedCalls} label="Missed calls" />
          <Toggle checked={notifyMoments} onChange={setNotifyMoments} label="Moments updates" />
          <Toggle checked={notifyAi} onChange={setNotifyAi} label="AI & memory updates" />
          <Toggle checked={notifyTasks} onChange={setNotifyTasks} label="Tasks & reminders" />
          <Toggle checked={notifyEvents} onChange={setNotifyEvents} label="Scheduled events" />
        </div>
        <p className="text-[11px] text-[var(--riven-text-muted)] mt-1">
          Per-conversation and per-community mute controls are available inside each chat info menu
          and community settings page.
        </p>
      </div>

      {/* Quiet Hours */}
      <div className="pt-4 border-t border-[var(--riven-border)] flex flex-col gap-3">
        <div className="flex items-center gap-2">
          <Clock className="size-4 text-[var(--riven-accent)]" aria-hidden="true" />
          <h3 className="text-sm font-semibold text-[var(--riven-text-primary)]">Quiet Hours</h3>
        </div>
        <Toggle
          checked={quietEnabled}
          onChange={setQuietEnabled}
          label="Enable quiet hours"
          description="Suppress non-exempt alerts during your chosen window (supports ranges crossing midnight)."
        />
        {quietEnabled && (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pl-1">
            <label className="flex flex-col gap-1 text-xs">
              <span className="font-medium text-[var(--riven-text-primary)]">Start time</span>
              <input
                type="time"
                value={quietStart}
                onChange={(e) => setQuietStart(e.target.value)}
                className="min-h-[40px] px-3 rounded-[var(--riven-radius-md)] border border-[var(--riven-border)] bg-[var(--riven-bg-canvas)] text-sm text-[var(--riven-text-primary)]"
              />
            </label>
            <label className="flex flex-col gap-1 text-xs">
              <span className="font-medium text-[var(--riven-text-primary)]">End time</span>
              <input
                type="time"
                value={quietEnd}
                onChange={(e) => setQuietEnd(e.target.value)}
                className="min-h-[40px] px-3 rounded-[var(--riven-radius-md)] border border-[var(--riven-border)] bg-[var(--riven-bg-canvas)] text-sm text-[var(--riven-text-primary)]"
              />
            </label>
            <label className="flex flex-col gap-1 text-xs">
              <span className="font-medium text-[var(--riven-text-primary)]">Timezone</span>
              <select
                value={quietTimezone}
                onChange={(e) => setQuietTimezone(e.target.value)}
                className="min-h-[40px] px-3 rounded-[var(--riven-radius-md)] border border-[var(--riven-border)] bg-[var(--riven-bg-canvas)] text-sm text-[var(--riven-text-primary)]"
              >
                {allTimezones.map((tz) => (
                  <option key={tz} value={tz}>
                    {tz}
                  </option>
                ))}
              </select>
            </label>
            <div className="sm:col-span-3 flex flex-col gap-1 pt-1">
              <Toggle
                checked={bypassCalls}
                onChange={setBypassCalls}
                label="Allow calls to bypass quiet hours"
              />
              <Toggle
                checked={bypassMentions}
                onChange={setBypassMentions}
                label="Allow direct @mentions to bypass quiet hours"
              />
            </div>
          </div>
        )}
      </div>

      {/* Registered Devices */}
      <div className="pt-4 border-t border-[var(--riven-border)] flex flex-col gap-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Laptop className="size-4 text-[var(--riven-accent)]" aria-hidden="true" />
            <h3 className="text-sm font-semibold text-[var(--riven-text-primary)]">
              Registered Devices ({devices.length})
            </h3>
          </div>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            loading={busyDevice}
            leftIcon={<RefreshCw className="size-3.5" />}
            onClick={() => void handleRegisterDevice()}
          >
            Register this device
          </Button>
        </div>

        {devices.length === 0 ? (
          <p className="text-xs text-[var(--riven-text-muted)]">
            No devices registered yet. Register this browser to track per-device notification permission.
          </p>
        ) : (
          <ul className="divide-y divide-[var(--riven-border)] border border-[var(--riven-border)] rounded-[var(--riven-radius-md)]">
            {devices.map((dev) => (
              <li key={dev.id} className="px-3 py-2.5 flex items-center justify-between gap-2 text-xs">
                <div className="min-w-0">
                  <p className="font-medium text-[var(--riven-text-primary)] truncate">
                    {dev.label}
                    {dev.id === currentDeviceId && (
                      <span className="ml-2 font-mono text-[10px] text-[var(--riven-accent)]">
                        this device
                      </span>
                    )}
                  </p>
                  <p className="text-[11px] font-mono text-[var(--riven-text-muted)]">
                    Permission: {dev.permission} · {dev.platform}
                  </p>
                </div>
                <button
                  type="button"
                  disabled={busyDevice}
                  onClick={() => void handleRevokeDevice(dev.id)}
                  aria-label={`Remove ${dev.label}`}
                  className="p-1.5 text-[var(--riven-text-muted)] hover:text-[var(--riven-danger)] cursor-pointer shrink-0"
                >
                  <Trash2 className="size-3.5" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="flex justify-end pt-1">
        <Button type="button" size="md" loading={saving} onClick={() => void handleSave()}>
          Save notification preferences
        </Button>
      </div>
    </Surface>
  );
}
