export type UserPresencePreference = 'online' | 'away' | 'dnd' | 'invisible';
export type EffectivePresenceStatus = 'online' | 'away' | 'dnd' | 'offline';

interface DeviceSession {
  deviceId: string;
  preference: UserPresencePreference;
  isIdle: boolean;
  lastSeenMs: number;
  updatedAt: string;
}

export type ActivityKind = 'typing' | 'recording_voice' | 'uploading' | 'preparing';
export type ReactionScope = 'conversation' | 'call' | 'live_room';

export interface LiveReactionPayload {
  id: string;
  scope: ReactionScope;
  targetId: string;
  uid: string;
  displayName: string;
  emoji: string;
  sentAt: string;
}

export interface RoomReactionSettings {
  enabled: boolean;
  cooldownMs: number;
  updatedBy?: string;
  updatedAt?: string;
}

interface TypingEntry {
  uid: string;
  displayName: string;
  activity: ActivityKind;
  expiresAtMs: number;
}

export interface RealtimePushEvent {
  type: 'connected' | 'presence' | 'typing' | 'call_event' | 'live_room_event' | 'live_reaction';
  payload: Record<string, unknown>;
}

type SseListener = (event: RealtimePushEvent) => void;

const DEVICE_STALE_MS = 95_000;
const TYPING_TTL_MS = 4_500;
const REACTION_BURST_WINDOW_MS = 6_000;
const REACTION_BURST_MAX = 5;
const DEFAULT_ROOM_REACTION_SETTINGS: RoomReactionSettings = {
  enabled: true,
  cooldownMs: 1_500,
};

const deviceSessions = new Map<string, Map<string, DeviceSession>>();
const userPreferences = new Map<string, UserPresencePreference>();
const userVisibilityMap = new Map<string, 'everyone' | 'communities' | 'nobody'>();
const userActivityVisibilityMap = new Map<string, boolean>();
const typingByConversation = new Map<string, Map<string, TypingEntry>>();
const sseSubscribers = new Map<string, Set<SseListener>>();
const watchedPeersByUser = new Map<string, Set<string>>();
const roomReactionControls = new Map<string, RoomReactionSettings>();
const reactionBuckets = new Map<string, number[]>();

function pruneExpiredDevices(uid: string): Map<string, DeviceSession> {
  const now = Date.now();
  const map = deviceSessions.get(uid);
  if (!map) return new Map();
  for (const [deviceId, session] of map.entries()) {
    if (now - session.lastSeenMs > DEVICE_STALE_MS) {
      map.delete(deviceId);
    }
  }
  if (map.size === 0) {
    deviceSessions.delete(uid);
  }
  return map;
}

export function setPresenceHeartbeat(
  uid: string,
  deviceId: string,
  preference: UserPresencePreference,
  onlineVisibility: 'everyone' | 'communities' | 'nobody' = 'everyone',
  options?: { isIdle?: boolean; activityVisibility?: boolean }
): EffectivePresenceStatus {
  const prevVisibility = userVisibilityMap.get(uid);
  userVisibilityMap.set(uid, onlineVisibility);
  if (typeof options?.activityVisibility === 'boolean') {
    userActivityVisibilityMap.set(uid, options.activityVisibility);
  }

  const now = Date.now();
  const safeDeviceId = deviceId.slice(0, 64) || 'default';
  userPreferences.set(uid, preference);

  let map = deviceSessions.get(uid);
  if (!map) {
    map = new Map();
    deviceSessions.set(uid, map);
  }
  map.set(safeDeviceId, {
    deviceId: safeDeviceId,
    preference,
    isIdle: Boolean(options?.isIdle),
    lastSeenMs: now,
    updatedAt: new Date(now).toISOString(),
  });

  const effective = getRawEffectivePresence(uid);
  broadcastPresenceChange(uid, effective.status);

  // If visibility tightened from 'everyone' to 'communities' or 'nobody', drop stale watchers after
  // sending the status transition so viewers clear cached dots and must re-authorize via /presence/query.
  if (prevVisibility && prevVisibility !== onlineVisibility && onlineVisibility !== 'everyone') {
    for (const watched of watchedPeersByUser.values()) {
      watched.delete(uid);
    }
  }

  return effective.status;
}

export function removePresenceDevice(uid: string, deviceId: string): EffectivePresenceStatus {
  const safeDeviceId = deviceId.slice(0, 64) || 'default';
  const map = deviceSessions.get(uid);
  if (map) {
    map.delete(safeDeviceId);
    if (map.size === 0) {
      deviceSessions.delete(uid);
    }
  }
  const effective = getRawEffectivePresence(uid);
  broadcastPresenceChange(uid, effective.status);
  return effective.status;
}

export function getRawEffectivePresence(uid: string): {
  status: EffectivePresenceStatus;
  rawPreference: UserPresencePreference;
  deviceCount: number;
  lastSeenAt: string | null;
} {
  const map = pruneExpiredDevices(uid);
  const rawPreference = userPreferences.get(uid) ?? 'online';
  const onlineVisibility = userVisibilityMap.get(uid) ?? 'everyone';
  const activityVisible = userActivityVisibilityMap.get(uid) !== false;

  if (map.size === 0) {
    return { status: 'offline', rawPreference, deviceCount: 0, lastSeenAt: null };
  }

  let latestMs = 0;
  let hasActiveOnline = false;
  let hasIdleOnline = false;
  let hasAway = false;
  let hasDnd = false;
  let allInvisible = true;

  for (const session of map.values()) {
    if (session.lastSeenMs > latestMs) latestMs = session.lastSeenMs;
    if (session.preference !== 'invisible') {
      allInvisible = false;
    }
    if (session.preference === 'dnd') hasDnd = true;
    else if (session.preference === 'online') {
      if (session.isIdle) hasIdleOnline = true;
      else hasActiveOnline = true;
    } else if (session.preference === 'away') {
      hasAway = true;
    }
  }

  const lastSeenAt =
    activityVisible && latestMs > 0 ? new Date(latestMs).toISOString() : null;

  if (onlineVisibility === 'nobody' || rawPreference === 'invisible' || allInvisible) {
    return { status: 'offline', rawPreference: 'invisible', deviceCount: map.size, lastSeenAt: null };
  }
  if (rawPreference === 'dnd' || (hasDnd && !hasActiveOnline)) {
    return { status: 'dnd', rawPreference, deviceCount: map.size, lastSeenAt };
  }
  if (hasActiveOnline) {
    return { status: 'online', rawPreference, deviceCount: map.size, lastSeenAt };
  }
  if (hasAway || hasIdleOnline) {
    return { status: 'away', rawPreference, deviceCount: map.size, lastSeenAt };
  }
  return { status: 'offline', rawPreference, deviceCount: map.size, lastSeenAt };
}

export function setConversationTyping(
  conversationId: string,
  uid: string,
  displayName: string,
  isTyping: boolean,
  recipientUids: string[],
  activity: ActivityKind = 'typing'
): void {
  const now = Date.now();
  let map = typingByConversation.get(conversationId);
  if (!map) {
    map = new Map();
    typingByConversation.set(conversationId, map);
  }

  if (isTyping) {
    map.set(uid, {
      uid,
      displayName: displayName.slice(0, 48),
      activity,
      expiresAtMs: now + TYPING_TTL_MS,
    });
  } else {
    map.delete(uid);
  }

  for (const [entryUid, entry] of map.entries()) {
    if (entry.expiresAtMs <= now) {
      map.delete(entryUid);
    }
  }

  const activeTypers = Array.from(map.values()).map((entry) => ({
    uid: entry.uid,
    displayName: entry.displayName,
    activity: entry.activity,
    expiresAtMs: entry.expiresAtMs,
  }));

  for (const targetUid of recipientUids) {
    if (targetUid === uid) continue;
    emitToUser(targetUid, {
      type: 'typing',
      payload: {
        conversationId,
        uid,
        displayName,
        isTyping,
        activity,
        activeTypers,
      },
    });
  }
}

export function clearUserTypingAll(uid: string): void {
  for (const [conversationId, map] of typingByConversation.entries()) {
    if (map.has(uid)) {
      map.delete(uid);
      emitBroadcastTypingClear(conversationId, uid);
    }
  }
}

function emitBroadcastTypingClear(conversationId: string, uid: string): void {
  for (const [subUid, listeners] of sseSubscribers.entries()) {
    if (subUid === uid) continue;
    for (const listener of listeners) {
      listener({
        type: 'typing',
        payload: {
          conversationId,
          uid,
          isTyping: false,
          activeTypers: [],
        },
      });
    }
  }
}

export function setWatchedPeers(viewerUid: string, peerUids: string[]): void {
  watchedPeersByUser.set(viewerUid, new Set(peerUids.slice(0, 80)));
}

export function registerSseSubscriber(uid: string, listener: SseListener): () => void {
  let set = sseSubscribers.get(uid);
  if (!set) {
    set = new Set();
    sseSubscribers.set(uid, set);
  }
  set.add(listener);

  return () => {
    const current = sseSubscribers.get(uid);
    if (!current) return;
    current.delete(listener);
    if (current.size === 0) {
      sseSubscribers.delete(uid);
      watchedPeersByUser.delete(uid);
      clearUserTypingAll(uid);
    }
  };
}

export function emitToUser(uid: string, event: RealtimePushEvent): void {
  const listeners = sseSubscribers.get(uid);
  if (!listeners) return;
  for (const listener of listeners) {
    listener(event);
  }
}

export function emitCallEventToUsers(
  uids: string[],
  payload: Record<string, unknown>
): void {
  const seen = new Set<string>();
  for (const uid of uids) {
    if (!uid || seen.has(uid)) continue;
    seen.add(uid);
    emitToUser(uid, {
      type: 'call_event',
      payload,
    });
  }
}

export function emitLiveRoomEventToUsers(
  uids: string[],
  payload: Record<string, unknown>
): void {
  const seen = new Set<string>();
  for (const uid of uids) {
    if (!uid || seen.has(uid)) continue;
    seen.add(uid);
    emitToUser(uid, {
      type: 'live_room_event',
      payload,
    });
  }
}

export function getRoomReactionControls(roomId: string): RoomReactionSettings {
  return roomReactionControls.get(roomId) ?? { ...DEFAULT_ROOM_REACTION_SETTINGS };
}

export function setRoomReactionControls(
  roomId: string,
  patch: Partial<Pick<RoomReactionSettings, 'enabled' | 'cooldownMs'>>,
  updatedBy: string
): RoomReactionSettings {
  const prev = getRoomReactionControls(roomId);
  const next: RoomReactionSettings = {
    enabled: typeof patch.enabled === 'boolean' ? patch.enabled : prev.enabled,
    cooldownMs:
      typeof patch.cooldownMs === 'number' && Number.isFinite(patch.cooldownMs)
        ? Math.min(15_000, Math.max(1_000, Math.round(patch.cooldownMs)))
        : prev.cooldownMs,
    updatedBy,
    updatedAt: new Date().toISOString(),
  };
  roomReactionControls.set(roomId, next);
  return next;
}

export function checkReactionRateLimit(
  uid: string,
  scope: ReactionScope,
  targetId: string,
  cooldownMs = 0
): { allowed: boolean; retryAfterMs?: number; reason?: string } {
  const now = Date.now();
  const key = `${uid}:${scope}:${targetId}`;
  const prev = (reactionBuckets.get(key) ?? []).filter(
    (ts) => now - ts < REACTION_BURST_WINDOW_MS
  );

  const lastTs = prev[prev.length - 1] ?? 0;
  if (cooldownMs > 0 && lastTs > 0 && now - lastTs < cooldownMs) {
    reactionBuckets.set(key, prev);
    return {
      allowed: false,
      retryAfterMs: cooldownMs - (now - lastTs),
      reason: 'Please wait a moment before sending another reaction.',
    };
  }

  if (prev.length >= REACTION_BURST_MAX) {
    reactionBuckets.set(key, prev);
    return {
      allowed: false,
      retryAfterMs: Math.max(500, REACTION_BURST_WINDOW_MS - (now - prev[0])),
      reason: 'You are reacting too fast. Pause briefly and try again.',
    };
  }

  prev.push(now);
  reactionBuckets.set(key, prev);

  // Opportunistic cleanup so bucket map stays bounded
  if (reactionBuckets.size > 4000) {
    for (const [k, list] of reactionBuckets.entries()) {
      const alive = list.filter((ts) => now - ts < REACTION_BURST_WINDOW_MS);
      if (alive.length === 0) reactionBuckets.delete(k);
      else reactionBuckets.set(k, alive);
    }
  }

  return { allowed: true };
}

export function emitLiveReactionToUsers(
  uids: string[],
  reaction: LiveReactionPayload
): void {
  const seen = new Set<string>();
  for (const uid of uids) {
    if (!uid || seen.has(uid)) continue;
    seen.add(uid);
    emitToUser(uid, {
      type: 'live_reaction',
      payload: reaction as unknown as Record<string, unknown>,
    });
  }
}

export function emitLiveReactionSettingsUpdate(
  uids: string[],
  roomId: string,
  settings: RoomReactionSettings
): void {
  emitLiveRoomEventToUsers(uids, {
    eventType: 'reaction_settings_updated',
    roomId,
    reactionSettings: settings,
  });
}

function broadcastPresenceChange(targetUid: string, status: EffectivePresenceStatus): void {
  for (const [viewerUid, watched] of watchedPeersByUser.entries()) {
    if (viewerUid === targetUid || !watched.has(targetUid)) continue;
    emitToUser(viewerUid, {
      type: 'presence',
      payload: {
        uid: targetUid,
        status,
        updatedAt: new Date().toISOString(),
      },
    });
  }
}
