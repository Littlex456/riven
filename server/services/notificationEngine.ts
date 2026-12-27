import crypto from 'node:crypto';

export type ServerNotificationType =
  | 'message'
  | 'message_request'
  | 'group_invite'
  | 'group_mention'
  | 'community_announcement'
  | 'community_activity'
  | 'community_invite'
  | 'community_request'
  | 'collaboration'
  | 'moment'
  | 'call'
  | 'missed_call'
  | 'live_room_invite'
  | 'live_room_speaker'
  | 'live_room_activity'
  | 'ai_update'
  | 'task_reminder'
  | 'scheduled_event';

export type NotificationPreviewMode = 'full' | 'sender' | 'generic';

function parseTimeToMinutes(value: unknown, fallbackMinutes: number): number {
  if (typeof value !== 'string') return fallbackMinutes;
  const match = value.trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!match) return fallbackMinutes;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (hours < 0 || hours > 23 || minutes < 0 || minutes > 59) return fallbackMinutes;
  return hours * 60 + minutes;
}

function getCurrentMinutesInTimezone(now: Date, timeZoneRaw: unknown): number {
  const tz = typeof timeZoneRaw === 'string' && timeZoneRaw.trim() ? timeZoneRaw.trim() : 'UTC';
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: tz,
      hour12: false,
      hour: '2-digit',
      minute: '2-digit',
    }).formatToParts(now);
    const hourPart = Number(parts.find((p) => p.type === 'hour')?.value ?? '0') % 24;
    const minPart = Number(parts.find((p) => p.type === 'minute')?.value ?? '0');
    return hourPart * 60 + minPart;
  } catch {
    return now.getUTCHours() * 60 + now.getUTCMinutes();
  }
}

export function isWithinQuietHoursServer(
  settings: Record<string, unknown> | null,
  now: Date = new Date()
): boolean {
  if (!settings || settings.quiet_hours_enabled !== true) return false;
  const startMin = parseTimeToMinutes(settings.quiet_hours_start, 22 * 60);
  const endMin = parseTimeToMinutes(settings.quiet_hours_end, 7 * 60);
  if (startMin === endMin) return false;

  const currentMin = getCurrentMinutesInTimezone(now, settings.quiet_hours_timezone);
  // Handles ranges crossing midnight (e.g. 22:00 -> 07:00)
  if (startMin > endMin) {
    return currentMin >= startMin || currentMin < endMin;
  }
  return currentMin >= startMin && currentMin < endMin;
}

export function isCategoryEnabledServer(
  settings: Record<string, unknown> | null,
  type: ServerNotificationType,
  isGroupMessage = false
): boolean {
  if (!settings) return true;
  if (settings.notify_in_app === false) return false;
  if (type === 'message') {
    return isGroupMessage ? settings.notify_group_messages !== false : settings.notify_messages !== false;
  }
  if (type === 'message_request' && settings.notify_requests === false) return false;
  if (type === 'group_mention' && settings.notify_mentions === false) return false;
  if (type === 'community_announcement' && settings.notify_announcements === false) return false;
  if (type === 'community_activity' && settings.notify_community_activity === false) return false;
  if (type === 'moment' && settings.notify_moments === false) return false;
  if (type === 'call' && settings.notify_calls === false) return false;
  if (type === 'missed_call' && settings.notify_missed_calls === false) return false;
  if ((type === 'live_room_invite' || type === 'live_room_speaker') && settings.notify_live_rooms === false) return false;
  if (type === 'live_room_activity' && settings.notify_live_room_activity === false) return false;
  if (type === 'ai_update' && settings.notify_ai === false) return false;
  if (type === 'task_reminder' && settings.notify_tasks === false) return false;
  if (type === 'scheduled_event' && settings.notify_events === false) return false;
  return true;
}

export function shouldDeliverNotificationServer(params: {
  settings: Record<string, unknown> | null;
  type: ServerNotificationType;
  isGroupMessage?: boolean;
  now?: Date;
}): { deliver: boolean; suppressedReason?: string; quietHoursBypassed?: boolean } {
  const { settings, type, isGroupMessage = false, now = new Date() } = params;

  if (!isCategoryEnabledServer(settings, type, isGroupMessage)) {
    return { deliver: false, suppressedReason: 'category_disabled' };
  }

  if (isWithinQuietHoursServer(settings, now)) {
    const canBypassCall =
      (type === 'call' || type === 'missed_call') && settings?.quiet_hours_bypass_calls === true;
    const canBypassMention =
      type === 'group_mention' && settings?.quiet_hours_bypass_mentions === true;
    if (canBypassCall || canBypassMention) {
      return { deliver: true, quietHoursBypassed: true };
    }
    return { deliver: false, suppressedReason: 'quiet_hours' };
  }

  return { deliver: true };
}

export function redactNotificationContentServer(params: {
  previewModeRaw: unknown;
  type: ServerNotificationType;
  title: string;
  body: string;
}): { title: string; body: string } {
  const mode: NotificationPreviewMode =
    params.previewModeRaw === 'sender' || params.previewModeRaw === 'generic'
      ? params.previewModeRaw
      : 'full';

  if (mode === 'generic') {
    return {
      title: 'RIVEN',
      body: 'You have new activity. Open RIVEN to view.',
    };
  }

  if (mode === 'sender') {
    const safeTitle = params.title.trim().slice(0, 120) || 'RIVEN';
    const genericLabel =
      params.type === 'call'
        ? 'Incoming call'
        : params.type === 'missed_call'
          ? 'Missed call'
          : params.type === 'live_room_invite'
            ? 'Live Room invitation'
            : params.type === 'message_request'
              ? 'New message request'
              : params.type === 'community_announcement'
                ? 'New community announcement'
                : 'Sent a notification';
    return {
      title: safeTitle,
      body: genericLabel,
    };
  }

  return {
    title: params.title.trim().slice(0, 120) || 'RIVEN',
    body: params.body.trim().slice(0, 240) || 'New activity',
  };
}

export function dedupeNotificationId(dedupeKey: string): string {
  const hash = crypto.createHash('sha256').update(dedupeKey).digest('hex').slice(0, 16);
  return `ntf_${hash}`;
}

export function getFcmCapabilityStatus(): {
  fcmConfigured: boolean;
  browserWebPushSupported: boolean;
  missingConfig: string[];
} {
  const missingConfig: string[] = [];
  if (!process.env.VITE_FIREBASE_VAPID_KEY) {
    missingConfig.push('VITE_FIREBASE_VAPID_KEY');
  }
  if (!process.env.FCM_SERVICE_ACCOUNT_JSON) {
    missingConfig.push('FCM_SERVICE_ACCOUNT_JSON');
  }
  return {
    fcmConfigured: missingConfig.length === 0,
    browserWebPushSupported: true,
    missingConfig,
  };
}
