import type { Response } from 'express';
import { z } from 'zod';
import type { AuthenticatedRequest } from '../middleware/auth.ts';
import {
  firestoreCommitWrites,
  firestoreGetDoc,
  SERVER_TIMESTAMP,
} from '../services/firestoreRest.ts';
import {
  dedupeNotificationId,
  getFcmCapabilityStatus,
  redactNotificationContentServer,
  shouldDeliverNotificationServer,
  type ServerNotificationType,
} from '../services/notificationEngine.ts';

const ID_REGEX = /^[a-zA-Z0-9_-]{3,128}$/;

const deviceSchema = z.object({
  id: z.string().regex(ID_REGEX),
  label: z.string().trim().min(1).max(80),
  platform: z.string().trim().max(64).default('Web'),
  browser: z.string().trim().max(64).default('Browser'),
  permission: z.enum(['granted', 'denied', 'default', 'unsupported']).default('default'),
  tokenRef: z.string().trim().max(256).default(''),
  active: z.boolean().default(true),
});

const dispatchSchema = z.object({
  recipientUid: z.string().regex(ID_REGEX),
  type: z.enum([
    'message',
    'message_request',
    'group_invite',
    'group_mention',
    'community_announcement',
    'community_activity',
    'community_invite',
    'community_request',
    'collaboration',
    'moment',
    'call',
    'missed_call',
    'live_room_invite',
    'live_room_speaker',
    'live_room_activity',
    'ai_update',
    'task_reminder',
    'scheduled_event',
  ]),
  title: z.string().trim().min(1).max(120),
  body: z.string().trim().min(1).max(240),
  conversationId: z.string().max(128).optional().default(''),
  referenceId: z.string().max(128).optional().default(''),
  dedupeKey: z.string().trim().max(160).optional(),
  isGroupMessage: z.boolean().optional().default(false),
});

export function getNotificationCapabilitiesHandler(_req: AuthenticatedRequest, res: Response): void {
  res.json(getFcmCapabilityStatus());
}

export async function registerDeviceHandler(req: AuthenticatedRequest, res: Response): Promise<void> {
  const caller = req.caller;
  if (!caller) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }

  const parsed = deviceSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid device registration payload.' });
    return;
  }

  const d = parsed.data;
  try {
    await firestoreCommitWrites(
      [
        {
          type: 'set',
          docPath: `users/${caller.uid}/devices/${d.id}`,
          data: {
            id: d.id,
            uid: caller.uid,
            label: d.label,
            platform: d.platform,
            browser: d.browser,
            permission: d.permission,
            tokenRef: d.tokenRef,
            active: d.active,
            lastSeenAt: SERVER_TIMESTAMP,
            updatedAt: SERVER_TIMESTAMP,
          },
        },
      ],
      caller.idToken
    );
    res.json({ ok: true, id: d.id, fcmConfigured: getFcmCapabilityStatus().fcmConfigured });
  } catch (err) {
    console.error('Register notification device error:', err);
    res.status(500).json({ error: 'Unable to register this device for notifications right now.' });
  }
}

export async function revokeDeviceHandler(req: AuthenticatedRequest, res: Response): Promise<void> {
  const caller = req.caller;
  if (!caller) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }

  const deviceId = String(req.params.deviceId || '');
  if (!ID_REGEX.test(deviceId)) {
    res.status(400).json({ error: 'Invalid device identifier.' });
    return;
  }

  try {
    await firestoreCommitWrites(
      [{ type: 'delete', docPath: `users/${caller.uid}/devices/${deviceId}` }],
      caller.idToken
    );
    res.json({ ok: true, revokedId: deviceId });
  } catch (err) {
    console.error('Revoke notification device error:', err);
    res.status(500).json({ error: 'Unable to remove this device right now.' });
  }
}

export async function dispatchNotificationHandler(req: AuthenticatedRequest, res: Response): Promise<void> {
  const caller = req.caller;
  if (!caller) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }

  const parsed = dispatchSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid notification payload.' });
    return;
  }

  const payload = parsed.data;
  if (payload.recipientUid === caller.uid) {
    res.json({ delivered: false, reason: 'self_recipient' });
    return;
  }

  try {
    // Load recipient settings only when caller is permitted (for self-notifications) or fall back safely.
    let recipientSettings: Record<string, unknown> | null = null;
    try {
      recipientSettings = await firestoreGetDoc(`userSettings/${payload.recipientUid}`, caller.idToken);
    } catch {
      recipientSettings = null;
    }

    const decision = shouldDeliverNotificationServer({
      settings: recipientSettings,
      type: payload.type as ServerNotificationType,
      isGroupMessage: payload.isGroupMessage,
    });

    if (!decision.deliver) {
      res.json({ delivered: false, reason: decision.suppressedReason ?? 'suppressed' });
      return;
    }

    const notificationId = payload.dedupeKey
      ? dedupeNotificationId(`${payload.recipientUid}:${payload.type}:${payload.dedupeKey}`)
      : dedupeNotificationId(`${payload.recipientUid}:${payload.type}:${Date.now()}:${Math.random()}`);

    // Idempotent deduplication check
    if (payload.dedupeKey) {
      const existing = await firestoreGetDoc(
        `users/${payload.recipientUid}/notifications/${notificationId}`,
        caller.idToken
      ).catch(() => null);
      if (existing) {
        res.json({ delivered: false, deduplicated: true, notificationId });
        return;
      }
    }

    const safeContent = redactNotificationContentServer({
      previewModeRaw: recipientSettings?.notify_preview_mode,
      type: payload.type as ServerNotificationType,
      title: payload.title,
      body: payload.body,
    });

    await firestoreCommitWrites(
      [
        {
          type: 'set',
          docPath: `users/${payload.recipientUid}/notifications/${notificationId}`,
          data: {
            id: notificationId,
            recipientUid: payload.recipientUid,
            senderUid: caller.uid,
            type: payload.type,
            title: safeContent.title,
            body: safeContent.body,
            conversationId: payload.conversationId,
            referenceId: payload.referenceId,
            read: false,
            createdAt: SERVER_TIMESTAMP,
          },
        },
      ],
      caller.idToken
    );

    res.json({
      delivered: true,
      notificationId,
      quietHoursBypassed: Boolean(decision.quietHoursBypassed),
      pushProviderStatus: getFcmCapabilityStatus().fcmConfigured ? 'fcm_configured' : 'in_app_and_browser_only',
    });
  } catch (err) {
    console.error('Notification delivery error:', err);
    res.status(403).json({ error: 'Could not deliver notification. Please try again.' });
  }
}
