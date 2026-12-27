import { Router, type Request, type Response } from 'express';
import dns from 'node:dns/promises';
import net from 'node:net';
import { z } from 'zod';
import { verifyBearerToken, type AuthenticatedRequest } from '../middleware/auth.ts';
import { firestoreGetDoc, firestoreRunQuery } from '../services/firestoreRest.ts';
import {
  checkReactionRateLimit,
  emitLiveReactionSettingsUpdate,
  emitLiveReactionToUsers,
  getRawEffectivePresence,
  getRoomReactionControls,
  registerSseSubscriber,
  removePresenceDevice,
  setConversationTyping,
  setPresenceHeartbeat,
  setRoomReactionControls,
  setWatchedPeers,
  type EffectivePresenceStatus,
} from '../services/realtimeHub.ts';

const ID_REGEX = /^[a-zA-Z0-9_-]+$/;
const PRESET_REACTION_EMOJIS = new Set(['❤️', '👍', '😂', '🎉', '😮', '😢', '🔥']);
const EMOJI_PICTOGRAPHIC_REGEX = /\p{Extended_Pictographic}/u;

const preflightSchema = z.object({
  targetUid: z.string().min(1).max(128).regex(ID_REGEX),
});

const linkPreviewSchema = z.object({
  url: z.string().trim().min(8).max(1000),
});

const presenceUpdateSchema = z.object({
  deviceId: z.string().min(1).max(64).default('web'),
  preference: z.enum(['online', 'away', 'dnd', 'invisible']).default('online'),
  isIdle: z.boolean().optional(),
});

const presenceQuerySchema = z.object({
  uids: z.array(z.string().min(1).max(128).regex(ID_REGEX)).max(50),
});

const typingSchema = z.object({
  conversationId: z.string().min(1).max(128).regex(ID_REGEX),
  isTyping: z.boolean(),
  activity: z.enum(['typing', 'recording_voice', 'uploading', 'preparing']).optional(),
});

const liveReactionSchema = z.object({
  scope: z.enum(['conversation', 'call', 'live_room']),
  targetId: z.string().min(1).max(128).regex(ID_REGEX),
  emoji: z.string().trim().min(1).max(16),
});

const reactionSettingsUpdateSchema = z.object({
  roomId: z.string().min(1).max(128).regex(ID_REGEX),
  enabled: z.boolean().optional(),
  cooldownMs: z.number().finite().min(1000).max(15000).optional(),
});

function buildPairKey(uidA: string, uidB: string): string {
  return uidA < uidB ? `${uidA}__${uidB}` : `${uidB}__${uidA}`;
}

async function getUserCommunityIds(uid: string, idToken: string): Promise<Set<string>> {
  const rows = await firestoreRunQuery(
    {
      from: [{ collectionId: 'userCommunities' }],
      where: {
        fieldFilter: {
          field: { fieldPath: 'uid' },
          op: 'EQUAL',
          value: { stringValue: uid },
        },
      },
      limit: 50,
    },
    idToken
  ).catch(() => []);

  const set = new Set<string>();
  for (const row of rows) {
    if (typeof row.communityId === 'string') set.add(row.communityId);
  }
  return set;
}

async function sharesAnyCommunity(
  callerCommunities: Set<string>,
  targetUid: string,
  idToken: string
): Promise<boolean> {
  for (const communityId of callerCommunities) {
    const member = await firestoreGetDoc(`communities/${communityId}/members/${targetUid}`, idToken).catch(
      () => null
    );
    if (member) return true;
  }
  return false;
}

function normalizeVisibility(raw: unknown): 'everyone' | 'communities' | 'nobody' {
  if (raw === 'communities' || raw === 'nobody') return raw;
  return 'everyone';
}

async function ensureCallerActiveDoc(
  uid: string,
  idToken: string
): Promise<Record<string, unknown> | null> {
  const doc = await firestoreGetDoc(`users/${uid}`, idToken).catch(() => null);
  if (!doc || doc.accountStatus !== 'active') return null;
  return doc;
}

export async function directPreflightHandler(
  req: AuthenticatedRequest,
  res: Response
): Promise<void> {
  const caller = req.caller;
  if (!caller) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }

  const parsed = preflightSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid recipient identifier.' });
    return;
  }

  const { targetUid } = parsed.data;
  if (targetUid === caller.uid) {
    res.status(400).json({ error: 'You cannot open a direct conversation with yourself.' });
    return;
  }

  try {
    const [callerDoc, targetDoc, blockedTarget, blockedByTarget] = await Promise.all([
      firestoreGetDoc(`users/${caller.uid}`, caller.idToken),
      firestoreGetDoc(`users/${targetUid}`, caller.idToken),
      firestoreGetDoc(`blocks/${caller.uid}_${targetUid}`, caller.idToken),
      firestoreGetDoc(`blocks/${targetUid}_${caller.uid}`, caller.idToken),
    ]);

    if (!callerDoc || callerDoc.accountStatus !== 'active') {
      res.status(403).json({ error: 'Complete onboarding before starting conversations.' });
      return;
    }

    if (blockedTarget || blockedByTarget) {
      res.status(403).json({ allowed: false, reason: 'Messaging is unavailable because a block is active.' });
      return;
    }

    const pairKey = buildPairKey(caller.uid, targetUid);
    const existingPair = await firestoreGetDoc(`directPairs/${pairKey}`, caller.idToken).catch(() => null);

    if (!targetDoc || targetDoc.accountStatus !== 'active') {
      if (existingPair && typeof existingPair.conversationId === 'string') {
        res.status(200).json({
          allowed: true,
          route: 'direct',
          existingConversationId: existingPair.conversationId,
          pairKey,
          target: null,
        });
        return;
      }
      res.status(404).json({ allowed: false, reason: 'Recipient account is not available for messaging.' });
      return;
    }

    const targetSummary = {
      uid: String(targetDoc.uid ?? targetUid),
      publicId: String(targetDoc.publicId ?? ''),
      username: String(targetDoc.username ?? ''),
      displayName: String(targetDoc.displayName ?? ''),
      avatarUrl: String(targetDoc.avatarUrl ?? ''),
      firstMessageMode: String(targetDoc.firstMessageMode ?? 'requests'),
    };

    if (existingPair && typeof existingPair.conversationId === 'string') {
      res.status(200).json({
        allowed: true,
        route: 'direct',
        existingConversationId: existingPair.conversationId,
        pairKey,
        target: targetSummary,
      });
      return;
    }

    const permission = String(targetDoc.messagePermission ?? 'everyone');
    if (permission === 'nobody') {
      res.status(403).json({
        allowed: false,
        reason: `@${targetSummary.username} does not accept new messages.`,
      });
      return;
    }

    if (permission === 'communities') {
      const callerCommunities = await getUserCommunityIds(caller.uid, caller.idToken);
      const shared = await sharesAnyCommunity(callerCommunities, targetUid, caller.idToken);
      if (!shared) {
        res.status(403).json({
          allowed: false,
          reason: `@${targetSummary.username} only accepts messages from shared community members.`,
        });
        return;
      }
    }

    const route = targetSummary.firstMessageMode === 'direct' ? 'direct' : 'request';
    res.status(200).json({
      allowed: true,
      route,
      existingConversationId: null,
      pairKey,
      target: targetSummary,
    });
  } catch (err) {
    console.error('directPreflightHandler error:', err);
    res.status(500).json({ error: 'Unable to verify messaging permissions right now.' });
  }
}

function isDisallowedIpAddress(ip: string): boolean {
  const lower = ip.toLowerCase();
  const mappedPrefix = '::ffff:';
  if (lower.startsWith(mappedPrefix)) {
    const embedded = lower.slice(mappedPrefix.length);
    if (net.isIP(embedded) === 4) {
      return isDisallowedIpAddress(embedded);
    }
    return true;
  }

  const ipVersion = net.isIP(lower);
  if (ipVersion === 4) {
    const parts = lower.split('.').map(Number);
    if (parts.length !== 4) return true;
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 100 && b >= 64 && b <= 127) return true; // Carrier-grade NAT
    if (a === 169 && b === 254) return true; // Link-local & cloud metadata
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a >= 224) return true;
  } else if (ipVersion === 6) {
    if (
      lower === '::1' ||
      lower === '::' ||
      lower.startsWith('fe80:') ||
      lower.startsWith('fc') ||
      lower.startsWith('fd') ||
      lower.startsWith('ff')
    ) {
      return true;
    }
  }
  return false;
}

function isDisallowedHostname(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  if (
    lower === 'localhost' ||
    lower.endsWith('.localhost') ||
    lower.endsWith('.local') ||
    lower.endsWith('.internal') ||
    lower === 'metadata.google.internal'
  ) {
    return true;
  }
  if (net.isIP(lower) !== 0) {
    return isDisallowedIpAddress(lower);
  }
  return false;
}

async function resolvesToDisallowedAddress(hostname: string): Promise<boolean> {
  if (isDisallowedHostname(hostname)) return true;
  if (net.isIP(hostname) !== 0) return false;
  try {
    const records = await dns.lookup(hostname, { all: true, verbatim: true });
    if (records.length === 0) return true;
    return records.some((rec) => isDisallowedIpAddress(rec.address));
  } catch {
    return true;
  }
}

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

function extractMetaContent(html: string, key: string): string {
  const escaped = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const pattern = new RegExp(
    `<meta[^>]+(?:property|name)=["']${escaped}["'][^>]+content=["']([^"']{1,400})["'][^>]*>|<meta[^>]+content=["']([^"']{1,400})["'][^>]+(?:property|name)=["']${escaped}["'][^>]*>`,
    'i'
  );
  const match = pattern.exec(html);
  const raw = match?.[1] ?? match?.[2] ?? '';
  return decodeHtmlEntities(raw.replace(/<[^>]*>/g, ''));
}

interface CachedLinkPreview {
  preview: {
    url: string;
    hostname: string;
    title: string;
    description: string;
    siteName: string;
    thumbnailUrl?: string;
  };
  expiresAtMs: number;
}

const LINK_PREVIEW_CACHE_TTL_MS = 30 * 60 * 1000;
const LINK_PREVIEW_CACHE_MAX = 250;
const linkPreviewCache = new Map<string, CachedLinkPreview>();

function resolveSafeThumbnailUrl(rawCandidate: string, baseUrl: URL): string | undefined {
  if (!rawCandidate) return undefined;
  try {
    const resolved = new URL(rawCandidate, baseUrl);
    if (resolved.protocol !== 'https:') return undefined;
    if (isDisallowedHostname(resolved.hostname)) return undefined;
    const str = resolved.toString();
    return str.length <= 1000 ? str : undefined;
  } catch {
    return undefined;
  }
}

export async function linkPreviewHandler(req: AuthenticatedRequest, res: Response): Promise<void> {
  const caller = req.caller;
  if (!caller) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }

  const callerDoc = await ensureCallerActiveDoc(caller.uid, caller.idToken);
  if (!callerDoc) {
    res.status(403).json({ error: 'Active account required to generate link previews.' });
    return;
  }

  const parsed = linkPreviewSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid URL.' });
    return;
  }

  let targetUrl: URL;
  try {
    targetUrl = new URL(parsed.data.url);
  } catch {
    res.status(400).json({ error: 'Malformed URL.' });
    return;
  }

  if (targetUrl.protocol !== 'http:' && targetUrl.protocol !== 'https:') {
    res.status(400).json({ error: 'Only http:// and https:// URLs are supported.' });
    return;
  }

  if (targetUrl.username || targetUrl.password) {
    res.status(400).json({ error: 'URLs with embedded credentials cannot be previewed.' });
    return;
  }

  if (await resolvesToDisallowedAddress(targetUrl.hostname)) {
    res.status(400).json({ error: 'Private or local network URLs cannot be previewed.' });
    return;
  }

  const cacheKey = targetUrl.toString();
  const cached = linkPreviewCache.get(cacheKey);
  if (cached && cached.expiresAtMs > Date.now()) {
    res.status(200).json({ preview: cached.preview, cached: true });
    return;
  }

  const fallback = {
    url: targetUrl.toString(),
    hostname: targetUrl.hostname,
    title: targetUrl.hostname,
    description: '',
    siteName: targetUrl.hostname,
  };

  try {
    let currentUrl = targetUrl;
    let response: globalThis.Response | null = null;
    for (let hop = 0; hop <= 3; hop++) {
      const nextResp = await fetch(currentUrl.toString(), {
        method: 'GET',
        redirect: 'manual',
        signal: AbortSignal.timeout(4000),
        headers: {
          'User-Agent': 'RIVEN-LinkPreview/1.0',
          Accept: 'text/html,application/xhtml+xml;q=0.9',
        },
      });
      if (
        nextResp.status >= 300 &&
        nextResp.status < 400 &&
        nextResp.headers.get('location')
      ) {
        if (hop === 3) {
          res.status(200).json({ preview: fallback, cached: false });
          return;
        }
        let redirectUrl: URL;
        try {
          redirectUrl = new URL(nextResp.headers.get('location')!, currentUrl);
        } catch {
          res.status(200).json({ preview: fallback, cached: false });
          return;
        }
        if (
          (redirectUrl.protocol !== 'http:' && redirectUrl.protocol !== 'https:') ||
          redirectUrl.username ||
          redirectUrl.password ||
          (await resolvesToDisallowedAddress(redirectUrl.hostname))
        ) {
          res.status(200).json({ preview: fallback, cached: false });
          return;
        }
        currentUrl = redirectUrl;
        continue;
      }
      response = nextResp;
      break;
    }

    if (!response) {
      res.status(200).json({ preview: fallback, cached: false });
      return;
    }

    const contentType = response.headers.get('content-type') ?? '';
    const contentLength = Number(response.headers.get('content-length') ?? '0');
    if (
      !response.ok ||
      !contentType.includes('text/html') ||
      (Number.isFinite(contentLength) && contentLength > 2_000_000)
    ) {
      res.status(200).json({ preview: fallback, cached: false });
      return;
    }

    // Stream at most 128 KB so large pages cannot exhaust server memory
    let html = '';
    if (response.body) {
      const reader = response.body.getReader();
      const decoder = new TextDecoder('utf-8', { fatal: false });
      let received = 0;
      const MAX_PREVIEW_BYTES = 131_072;
      while (received < MAX_PREVIEW_BYTES) {
        const { done, value } = await reader.read();
        if (done || !value) break;
        received += value.byteLength;
        html += decoder.decode(value, { stream: true });
        if (received >= MAX_PREVIEW_BYTES) {
          void reader.cancel().catch(() => undefined);
          break;
        }
      }
      html += decoder.decode();
    } else {
      html = (await response.text()).slice(0, 131_072);
    }

    const ogTitle = extractMetaContent(html, 'og:title') || extractMetaContent(html, 'twitter:title');
    const titleTagMatch = /<title[^>]*>([^<]{1,200})<\/title>/i.exec(html);
    const rawTitle = ogTitle || decodeHtmlEntities(titleTagMatch?.[1] ?? '');
    const ogDescription =
      extractMetaContent(html, 'og:description') ||
      extractMetaContent(html, 'twitter:description') ||
      extractMetaContent(html, 'description');
    const ogSiteName = extractMetaContent(html, 'og:site_name');
    const ogImage =
      extractMetaContent(html, 'og:image') || extractMetaContent(html, 'twitter:image');
    const thumbnailUrl = resolveSafeThumbnailUrl(ogImage, currentUrl);

    const preview = {
      url: targetUrl.toString(),
      hostname: currentUrl.hostname,
      title: (rawTitle || currentUrl.hostname).slice(0, 140),
      description: ogDescription.slice(0, 220),
      siteName: (ogSiteName || currentUrl.hostname).slice(0, 60),
      ...(thumbnailUrl ? { thumbnailUrl } : {}),
    };

    if (linkPreviewCache.size >= LINK_PREVIEW_CACHE_MAX) {
      const oldestKey = linkPreviewCache.keys().next().value;
      if (oldestKey) linkPreviewCache.delete(oldestKey);
    }
    linkPreviewCache.set(cacheKey, {
      preview,
      expiresAtMs: Date.now() + LINK_PREVIEW_CACHE_TTL_MS,
    });

    res.status(200).json({ preview, cached: false });
  } catch {
    res.status(200).json({ preview: fallback, cached: false });
  }
}

export async function realtimeStreamHandler(req: AuthenticatedRequest, res: Response): Promise<void> {
  const caller = req.caller;
  if (!caller) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }

  const callerDoc = await ensureCallerActiveDoc(caller.uid, caller.idToken);
  if (!callerDoc) {
    res.status(403).json({ error: 'Active account required for real-time stream.' });
    return;
  }

  const onlineVisibility = normalizeVisibility(callerDoc.onlineVisibility);
  const deviceId =
    typeof req.query.deviceId === 'string' && req.query.deviceId.trim()
      ? req.query.deviceId.trim().slice(0, 64)
      : 'web';
  const prefRaw = typeof req.query.preference === 'string' ? req.query.preference : 'online';
  const preference =
    prefRaw === 'away' || prefRaw === 'dnd' || prefRaw === 'invisible' ? prefRaw : 'online';

  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();

  const sendEvent = (eventName: string, data: Record<string, unknown>) => {
    res.write(`event: ${eventName}\n`);
    res.write(`data: ${JSON.stringify(data)}\n\n`);
  };

  const isIdle = req.query.idle === '1' || req.query.idle === 'true';
  const activityVisibility = callerDoc.activityVisibility !== false;
  setPresenceHeartbeat(caller.uid, deviceId, preference, onlineVisibility, {
    isIdle,
    activityVisibility,
  });
  sendEvent('connected', { uid: caller.uid, deviceId, connectedAt: new Date().toISOString() });

  const unsubscribe = registerSseSubscriber(caller.uid, (event) => {
    sendEvent(event.type, event.payload);
  });

  const heartbeatTimer = setInterval(() => {
    res.write(`: heartbeat ${Date.now()}\n\n`);
  }, 20_000);

  req.on('close', () => {
    clearInterval(heartbeatTimer);
    unsubscribe();
    removePresenceDevice(caller.uid, deviceId);
  });
}

export async function realtimePresenceUpdateHandler(
  req: AuthenticatedRequest,
  res: Response
): Promise<void> {
  const caller = req.caller;
  if (!caller) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }

  const parsed = presenceUpdateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid presence payload.' });
    return;
  }

  const callerDoc = await ensureCallerActiveDoc(caller.uid, caller.idToken);
  if (!callerDoc) {
    res.status(403).json({ error: 'Active account required to update presence.' });
    return;
  }

  const onlineVisibility = normalizeVisibility(callerDoc.onlineVisibility);
  const activityVisibility = callerDoc.activityVisibility !== false;
  const effective = setPresenceHeartbeat(
    caller.uid,
    parsed.data.deviceId,
    parsed.data.preference,
    onlineVisibility,
    {
      isIdle: parsed.data.isIdle,
      activityVisibility,
    }
  );
  res.status(200).json({ status: effective, preference: parsed.data.preference });
}

export async function realtimePresenceLeaveHandler(req: Request, res: Response): Promise<void> {
  let uid = '';
  const deviceId = typeof req.body?.deviceId === 'string' ? req.body.deviceId : 'web';

  const authHeader = req.headers.authorization;
  const bodyToken = typeof req.body?.token === 'string' ? req.body.token : '';
  const rawToken =
    authHeader && authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : bodyToken.trim();

  if (!rawToken) {
    res.status(204).end();
    return;
  }

  try {
    const caller = await verifyBearerToken(`Bearer ${rawToken}`);
    uid = caller.uid;
  } catch {
    res.status(204).end();
    return;
  }

  if (uid) {
    removePresenceDevice(uid, deviceId);
  }
  res.status(204).end();
}

export async function realtimePresenceQueryHandler(
  req: AuthenticatedRequest,
  res: Response
): Promise<void> {
  const caller = req.caller;
  if (!caller) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }

  const parsed = presenceQuerySchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid peer list.' });
    return;
  }

  const callerDoc = await ensureCallerActiveDoc(caller.uid, caller.idToken);
  if (!callerDoc) {
    res.status(403).json({ error: 'Active account required to query presence.' });
    return;
  }

  const uniqueUids = Array.from(new Set(parsed.data.uids)).filter((id) => id !== caller.uid);
  const authorizedWatchUids: string[] = [];

  let callerCommunities: Set<string> | null = null;
  const statuses: Record<string, { status: EffectivePresenceStatus; lastSeenAt: string | null }> = {};

  await Promise.all(
    uniqueUids.map(async (targetUid) => {
      const [blockedByTarget, blockedTarget, targetDoc] = await Promise.all([
        firestoreGetDoc(`blocks/${targetUid}_${caller.uid}`, caller.idToken).catch(() => null),
        firestoreGetDoc(`blocks/${caller.uid}_${targetUid}`, caller.idToken).catch(() => null),
        firestoreGetDoc(`users/${targetUid}`, caller.idToken).catch(() => null),
      ]);

      if (blockedByTarget || blockedTarget || !targetDoc || targetDoc.accountStatus !== 'active') {
        statuses[targetUid] = { status: 'offline', lastSeenAt: null };
        return;
      }

      const visibility = normalizeVisibility(targetDoc.onlineVisibility);
      if (visibility === 'nobody') {
        statuses[targetUid] = { status: 'offline', lastSeenAt: null };
        return;
      }

      if (visibility === 'communities') {
        if (!callerCommunities) {
          callerCommunities = await getUserCommunityIds(caller.uid, caller.idToken);
        }
        const shared = await sharesAnyCommunity(callerCommunities, targetUid, caller.idToken);
        if (!shared) {
          statuses[targetUid] = { status: 'offline', lastSeenAt: null };
          return;
        }
      }

      authorizedWatchUids.push(targetUid);
      const raw = getRawEffectivePresence(targetUid);
      // Only expose exact lastSeenAt when the user explicitly allows activity/last-active visibility
      const allowLastActive = targetDoc.activityVisibility !== false && raw.status !== 'offline';
      statuses[targetUid] = {
        status: raw.status,
        lastSeenAt: allowLastActive ? raw.lastSeenAt : null,
      };
    })
  );

  // Only register live SSE presence watch edges for peers who passed block, status, and visibility authorization.
  setWatchedPeers(caller.uid, authorizedWatchUids);

  res.status(200).json({ statuses });
}

export async function realtimeTypingHandler(
  req: AuthenticatedRequest,
  res: Response
): Promise<void> {
  const caller = req.caller;
  if (!caller) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }

  const parsed = typingSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid typing payload.' });
    return;
  }

  const { conversationId, isTyping, activity } = parsed.data;

  try {
    const [callerDoc, membership, convDoc, memberRows] = await Promise.all([
      firestoreGetDoc(`users/${caller.uid}`, caller.idToken).catch(() => null),
      firestoreGetDoc(`conversationMembers/${conversationId}_${caller.uid}`, caller.idToken).catch(
        () => null
      ),
      firestoreGetDoc(`conversations/${conversationId}`, caller.idToken).catch(() => null),
      firestoreRunQuery(
        {
          from: [{ collectionId: 'conversationMembers' }],
          where: {
            fieldFilter: {
              field: { fieldPath: 'conversationId' },
              op: 'EQUAL',
              value: { stringValue: conversationId },
            },
          },
          limit: 60,
        },
        caller.idToken
      ).catch(() => []),
    ]);

    if (!callerDoc || callerDoc.accountStatus !== 'active') {
      res.status(403).json({ error: 'Active account required.' });
      return;
    }

    if (!membership || membership.membershipStatus !== 'active' || !convDoc || convDoc.status !== 'active') {
      res.status(403).json({ error: 'Active conversation membership required.' });
      return;
    }

    const presenceState = getRawEffectivePresence(caller.uid);
    if (
      callerDoc.activityVisibility === false ||
      callerDoc.onlineVisibility === 'nobody' ||
      presenceState.rawPreference === 'invisible'
    ) {
      res.status(200).json({ ok: true, suppressed: true });
      return;
    }

    let recipientUids = memberRows
      .filter((row) => row.membershipStatus === 'active' && typeof row.userId === 'string')
      .map((row) => String(row.userId))
      .filter((uid) => uid !== caller.uid);

    if (convDoc.type === 'direct' && recipientUids.length === 1) {
      const peerUid = recipientUids[0];
      const [b1, b2] = await Promise.all([
        firestoreGetDoc(`blocks/${caller.uid}_${peerUid}`, caller.idToken).catch(() => null),
        firestoreGetDoc(`blocks/${peerUid}_${caller.uid}`, caller.idToken).catch(() => null),
      ]);
      if (b1 || b2) {
        recipientUids = [];
      }
    }

    const displayName = String(callerDoc.displayName ?? 'Someone');
    setConversationTyping(
      conversationId,
      caller.uid,
      displayName,
      isTyping,
      recipientUids,
      activity ?? 'typing'
    );
    res.status(200).json({ ok: true });
  } catch (err) {
    console.error('realtimeTypingHandler error:', err);
    res.status(500).json({ error: 'Failed to broadcast typing status.' });
  }
}

function isValidReactionEmoji(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 16) return false;
  if (PRESET_REACTION_EMOJIS.has(trimmed)) return true;
  if (/[a-zA-Z0-9<>{}[\]\\/]/.test(trimmed)) return false;
  return EMOJI_PICTOGRAPHIC_REGEX.test(trimmed);
}

async function filterOutBlockedRecipients(
  callerUid: string,
  candidateUids: string[],
  idToken: string
): Promise<string[]> {
  const unique = Array.from(new Set(candidateUids.filter(Boolean)));
  if (unique.length === 0) return [];
  const checks = await Promise.all(
    unique.map(async (uid) => {
      if (uid === callerUid) return uid;
      const [b1, b2] = await Promise.all([
        firestoreGetDoc(`blocks/${callerUid}_${uid}`, idToken).catch(() => null),
        firestoreGetDoc(`blocks/${uid}_${callerUid}`, idToken).catch(() => null),
      ]);
      return b1 || b2 ? null : uid;
    })
  );
  return checks.filter((id): id is string => Boolean(id));
}

async function resolveLiveRoomJoinedParticipants(
  roomId: string,
  idToken: string
): Promise<string[]> {
  const rows = await firestoreRunQuery(
    {
      from: [{ collectionId: 'participants' }],
      where: {
        fieldFilter: {
          field: { fieldPath: 'status' },
          op: 'EQUAL',
          value: { stringValue: 'joined' },
        },
      },
      limit: 200,
    },
    idToken,
    `liveRooms/${roomId}`
  ).catch(() => []);
  return rows
    .map((r) => (typeof r.uid === 'string' ? r.uid : ''))
    .filter(Boolean);
}

export async function realtimeReactionHandler(
  req: AuthenticatedRequest,
  res: Response
): Promise<void> {
  const caller = req.caller;
  if (!caller) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }

  const parsed = liveReactionSchema.safeParse(req.body);
  if (!parsed.success || !isValidReactionEmoji(parsed.data.emoji)) {
    res.status(400).json({ error: 'Please choose a valid reaction emoji.' });
    return;
  }

  const { scope, targetId } = parsed.data;
  const emoji = parsed.data.emoji.trim();

  try {
    const callerDoc = await ensureCallerActiveDoc(caller.uid, caller.idToken);
    if (!callerDoc) {
      res.status(403).json({ error: 'An active account is required to send reactions.' });
      return;
    }

    let recipientUids: string[] = [];
    let cooldownMs = 0;

    if (scope === 'conversation') {
      const [convDoc, membership, memberRows] = await Promise.all([
        firestoreGetDoc(`conversations/${targetId}`, caller.idToken).catch(() => null),
        firestoreGetDoc(`conversations/${targetId}/members/${caller.uid}`, caller.idToken).catch(() => null),
        firestoreRunQuery(
          {
            from: [{ collectionId: 'members' }],
            where: {
              fieldFilter: {
                field: { fieldPath: 'membershipStatus' },
                op: 'EQUAL',
                value: { stringValue: 'active' },
              },
            },
            limit: 100,
          },
          caller.idToken,
          `conversations/${targetId}`
        ).catch(() => []),
      ]);

      if (!convDoc || convDoc.status !== 'active' || !membership || membership.membershipStatus !== 'active') {
        res.status(403).json({ error: 'Join this conversation to send reactions.' });
        return;
      }

      const rawMembers = memberRows
        .map((row) => (typeof row.userId === 'string' ? row.userId : ''))
        .filter(Boolean);
      recipientUids = await filterOutBlockedRecipients(caller.uid, rawMembers, caller.idToken);
    } else if (scope === 'call') {
      const callDoc = await firestoreGetDoc(`calls/${targetId}`, caller.idToken).catch(() => null);
      if (!callDoc) {
        res.status(404).json({ error: 'Call not found.' });
        return;
      }
      const participants = Array.isArray(callDoc.participantUids)
        ? callDoc.participantUids.map((x) => String(x)).filter(Boolean)
        : [];
      if (!participants.includes(caller.uid)) {
        res.status(403).json({ error: 'You are not a participant in this call.' });
        return;
      }
      recipientUids = await filterOutBlockedRecipients(caller.uid, participants, caller.idToken);
    } else {
      const [roomDoc, myParticipant] = await Promise.all([
        firestoreGetDoc(`liveRooms/${targetId}`, caller.idToken).catch(() => null),
        firestoreGetDoc(`liveRooms/${targetId}/participants/${caller.uid}`, caller.idToken).catch(() => null),
      ]);

      if (!roomDoc || roomDoc.status !== 'live') {
        res.status(404).json({ error: 'This live room is no longer active.' });
        return;
      }
      if (!myParticipant || myParticipant.status !== 'joined') {
        res.status(403).json({ error: 'Join the live room to send reactions.' });
        return;
      }

      const settings = getRoomReactionControls(targetId);
      if (!settings.enabled) {
        res.status(403).json({ error: 'Reactions are currently turned off for this room.' });
        return;
      }
      cooldownMs = settings.cooldownMs;

      const joinedUids = await resolveLiveRoomJoinedParticipants(targetId, caller.idToken);
      recipientUids = await filterOutBlockedRecipients(caller.uid, joinedUids, caller.idToken);
    }

    const rateCheck = checkReactionRateLimit(caller.uid, scope, targetId, cooldownMs);
    if (!rateCheck.allowed) {
      res.status(429).json({
        error: rateCheck.reason ?? 'Please slow down before reacting again.',
        retryAfterMs: rateCheck.retryAfterMs ?? 1500,
      });
      return;
    }

    if (!recipientUids.includes(caller.uid)) {
      recipientUids.push(caller.uid);
    }

    const reaction = {
      id: `rx_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
      scope,
      targetId,
      uid: caller.uid,
      displayName: String(callerDoc.displayName ?? 'Member').slice(0, 48),
      emoji,
      sentAt: new Date().toISOString(),
    };

    emitLiveReactionToUsers(recipientUids, reaction);
    res.status(200).json({ ok: true, reaction });
  } catch (err) {
    console.error('realtimeReactionHandler error:', err);
    res.status(500).json({ error: 'Could not send reaction right now.' });
  }
}

export async function realtimeReactionSettingsGetHandler(
  req: AuthenticatedRequest,
  res: Response
): Promise<void> {
  const caller = req.caller;
  if (!caller) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }

  const roomId = typeof req.query.roomId === 'string' ? req.query.roomId.trim() : '';
  if (!roomId || !ID_REGEX.test(roomId)) {
    res.status(400).json({ error: 'Valid room ID required.' });
    return;
  }

  const [roomDoc, myParticipant] = await Promise.all([
    firestoreGetDoc(`liveRooms/${roomId}`, caller.idToken).catch(() => null),
    firestoreGetDoc(`liveRooms/${roomId}/participants/${caller.uid}`, caller.idToken).catch(() => null),
  ]);

  if (!roomDoc) {
    res.status(404).json({ error: 'Live room not found.' });
    return;
  }
  const isHost = roomDoc.hostUid === caller.uid;
  const isJoined = myParticipant?.status === 'joined';
  if (!isHost && !isJoined && roomDoc.visibility === 'private') {
    res.status(403).json({ error: 'Access denied.' });
    return;
  }

  res.status(200).json({ settings: getRoomReactionControls(roomId) });
}

export async function realtimeReactionSettingsUpdateHandler(
  req: AuthenticatedRequest,
  res: Response
): Promise<void> {
  const caller = req.caller;
  if (!caller) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }

  const parsed = reactionSettingsUpdateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid reaction settings.' });
    return;
  }

  const { roomId, enabled, cooldownMs } = parsed.data;
  const [roomDoc, myParticipant] = await Promise.all([
    firestoreGetDoc(`liveRooms/${roomId}`, caller.idToken).catch(() => null),
    firestoreGetDoc(`liveRooms/${roomId}/participants/${caller.uid}`, caller.idToken).catch(() => null),
  ]);

  if (!roomDoc) {
    res.status(404).json({ error: 'Live room not found.' });
    return;
  }

  const role = String(myParticipant?.role ?? '');
  const canModerate =
    roomDoc.hostUid === caller.uid || role === 'host' || role === 'co_host' || role === 'moderator';
  if (!canModerate) {
    res.status(403).json({ error: 'Only hosts and moderators can change room reaction settings.' });
    return;
  }

  const updated = setRoomReactionControls(roomId, { enabled, cooldownMs }, caller.uid);
  const joinedUids = await resolveLiveRoomJoinedParticipants(roomId, caller.idToken);
  if (!joinedUids.includes(caller.uid)) joinedUids.push(caller.uid);
  emitLiveReactionSettingsUpdate(joinedUids, roomId, updated);

  res.status(200).json({ settings: updated });
}

export const messagingLeaveBeaconRouter = Router();
messagingLeaveBeaconRouter.post('/presence/leave', realtimePresenceLeaveHandler);
