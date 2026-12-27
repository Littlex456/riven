import { auth, firebaseApp } from '../lib/firebase/client';
import { apiRequest } from '../lib/api/client';
import { firebaseConfig } from '../lib/firebase/config';
import type { ActivityKind, EffectivePresenceStatus, UserPresencePreference } from '../types/domain';

export interface PeerPresenceInfo {
  status: EffectivePresenceStatus;
  lastSeenAt: string | null;
}

export interface TypingUserInfo {
  uid: string;
  displayName: string;
  activity: ActivityKind;
  expiresAtMs: number;
}

export interface LiveReactionEvent {
  id: string;
  scope: 'conversation' | 'call' | 'live_room';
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

type PresenceListener = (map: Record<string, PeerPresenceInfo>) => void;
type TypingListener = (conversationId: string, typers: TypingUserInfo[]) => void;
export type CallSseListener = (payload: Record<string, unknown>) => void;
export type LiveRoomSseListener = (payload: Record<string, unknown>) => void;
export type LiveReactionListener = (event: LiveReactionEvent) => void;

const DEVICE_STORAGE_KEY = 'riven.realtime.deviceId';
const IDLE_TIMEOUT_MS = 180_000;

function getOrCreateDeviceId(): string {
  if (typeof window === 'undefined') return 'server';
  try {
    const existing = window.sessionStorage.getItem(DEVICE_STORAGE_KEY);
    if (existing) return existing;
    const generated = `dev_${Math.random().toString(36).slice(2, 10)}`;
    window.sessionStorage.setItem(DEVICE_STORAGE_KEY, generated);
    return generated;
  } catch {
    return `dev_${Math.random().toString(36).slice(2, 10)}`;
  }
}

class RealtimeManager {
  private uid: string | null = null;
  private preference: UserPresencePreference = 'online';
  private onlineVisibility: 'everyone' | 'communities' | 'nobody' = 'everyone';
  private deviceId = getOrCreateDeviceId();
  private abortController: AbortController | null = null;
  private heartbeatTimer: number | null = null;
  private reconnectTimer: number | null = null;
  private reconnectAttempt = 0;
  private watchedUids = new Set<string>();
  private presenceCache: Record<string, PeerPresenceInfo> = {};
  private typingCache = new Map<string, Map<string, TypingUserInfo>>();
  private presenceListeners = new Set<PresenceListener>();
  private typingListeners = new Set<TypingListener>();
  private callEventListeners = new Set<CallSseListener>();
  private liveRoomEventListeners = new Set<LiveRoomSseListener>();
  private liveReactionListeners = new Set<LiveReactionListener>();
  private lastTypingSentAt = new Map<string, number>();
  private typingStopTimers = new Map<string, number>();
  private rtdbCleanup: (() => void) | null = null;
  private visibilityCleanup: (() => void) | null = null;
  private isIdle = false;
  private idleTimer: number | null = null;
  private lastActivitySentMs = 0;

  start(
    uid: string,
    initialPreference: UserPresencePreference = 'online',
    onlineVisibility: 'everyone' | 'communities' | 'nobody' = 'everyone'
  ): void {
    if (this.uid === uid && (this.abortController || this.rtdbCleanup)) {
      if (this.preference !== initialPreference || this.onlineVisibility !== onlineVisibility) {
        void this.setPresencePreference(initialPreference, onlineVisibility);
      }
      return;
    }

    this.stop();
    this.uid = uid;
    this.preference = initialPreference;
    this.onlineVisibility = onlineVisibility;
    this.reconnectAttempt = 0;

    if (firebaseConfig.databaseURL) {
      void this.startRtdbSession(uid);
    } else {
      void this.connectSseStream();
    }

    this.setupLifecycleListeners();
  }

  stop(): void {
    const activeUid = this.uid;
    this.uid = null;

    if (this.abortController) {
      this.abortController.abort();
      this.abortController = null;
    }
    if (this.heartbeatTimer !== null) {
      window.clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.rtdbCleanup) {
      this.rtdbCleanup();
      this.rtdbCleanup = null;
    }
    if (this.visibilityCleanup) {
      this.visibilityCleanup();
      this.visibilityCleanup = null;
    }
    if (this.idleTimer !== null) {
      window.clearTimeout(this.idleTimer);
      this.idleTimer = null;
    }
    this.isIdle = false;
    for (const timer of this.typingStopTimers.values()) {
      window.clearTimeout(timer);
    }
    this.typingStopTimers.clear();
    this.lastTypingSentAt.clear();

    if (activeUid && !firebaseConfig.databaseURL) {
      void this.sendLeaveBeacon();
    }
  }

  async setPresencePreference(
    pref: UserPresencePreference,
    onlineVisibility: 'everyone' | 'communities' | 'nobody' = this.onlineVisibility
  ): Promise<void> {
    this.preference = pref;
    this.onlineVisibility = onlineVisibility;
    if (!this.uid) return;
    if (firebaseConfig.databaseURL) {
      try {
        const rtdb = await import('firebase/database');
        const database = rtdb.getDatabase(firebaseApp);
        await rtdb.set(rtdb.ref(database, `presencePrivate/${this.uid}`), {
          preferredStatus: pref,
          updatedAt: rtdb.serverTimestamp(),
        });
        await rtdb.update(rtdb.ref(database, `presence/${this.uid}`), {
          state: pref === 'invisible' || onlineVisibility === 'nobody' ? 'offline' : pref,
          lastChanged: rtdb.serverTimestamp(),
          visibility: onlineVisibility,
        });
      } catch {
        // Fallback silently
      }
      return;
    }

    await apiRequest('/api/realtime/presence', {
      method: 'POST',
      body: JSON.stringify({
        deviceId: this.deviceId,
        preference: pref,
        isIdle: this.isIdle,
      }),
    }).catch(() => undefined);
  }

  watchPeers(uids: string[]): void {
    const filtered = Array.from(new Set(uids.filter((id) => Boolean(id) && id !== this.uid))).slice(0, 50);
    let changed = filtered.length !== this.watchedUids.size;
    if (!changed) {
      for (const id of filtered) {
        if (!this.watchedUids.has(id)) {
          changed = true;
          break;
        }
      }
    }
    this.watchedUids = new Set(filtered);
    if (!this.uid || filtered.length === 0 || !changed) return;

    if (!firebaseConfig.databaseURL) {
      void this.refreshWatchedPeers();
    }
  }

  subscribePresence(listener: PresenceListener): () => void {
    this.presenceListeners.add(listener);
    listener({ ...this.presenceCache });
    return () => {
      this.presenceListeners.delete(listener);
    };
  }

  subscribeTyping(listener: TypingListener): () => void {
    this.typingListeners.add(listener);
    return () => {
      this.typingListeners.delete(listener);
    };
  }

  subscribeCallEvents(listener: CallSseListener): () => void {
    this.callEventListeners.add(listener);
    return () => {
      this.callEventListeners.delete(listener);
    };
  }

  subscribeLiveRoomEvents(listener: LiveRoomSseListener): () => void {
    this.liveRoomEventListeners.add(listener);
    return () => {
      this.liveRoomEventListeners.delete(listener);
    };
  }

  subscribeLiveReactions(listener: LiveReactionListener): () => void {
    this.liveReactionListeners.add(listener);
    return () => {
      this.liveReactionListeners.delete(listener);
    };
  }

  async sendLiveReaction(
    scope: 'conversation' | 'call' | 'live_room',
    targetId: string,
    emoji: string
  ): Promise<{ ok: boolean; reaction?: LiveReactionEvent; error?: string }> {
    return apiRequest<{ ok: boolean; reaction?: LiveReactionEvent; error?: string }>(
      '/api/realtime/reaction',
      {
        method: 'POST',
        body: JSON.stringify({ scope, targetId, emoji }),
      }
    );
  }

  async getRoomReactionSettings(roomId: string): Promise<RoomReactionSettings> {
    const res = await apiRequest<{ settings: RoomReactionSettings }>(
      `/api/realtime/reaction-settings?roomId=${encodeURIComponent(roomId)}`
    );
    return res.settings;
  }

  async updateRoomReactionSettings(
    roomId: string,
    patch: { enabled?: boolean; cooldownMs?: number }
  ): Promise<RoomReactionSettings> {
    const res = await apiRequest<{ settings: RoomReactionSettings }>(
      '/api/realtime/reaction-settings',
      {
        method: 'POST',
        body: JSON.stringify({ roomId, ...patch }),
      }
    );
    return res.settings;
  }

  getTypers(conversationId: string): TypingUserInfo[] {
    const now = Date.now();
    const map = this.typingCache.get(conversationId);
    if (!map) return [];
    const active: TypingUserInfo[] = [];
    for (const [uid, entry] of map.entries()) {
      if (entry.expiresAtMs > now) {
        active.push(entry);
      } else {
        map.delete(uid);
      }
    }
    return active;
  }

  notifyTyping(conversationId: string, isTyping: boolean): void {
    this.notifyActivity(conversationId, isTyping ? 'typing' : null);
  }

  notifyActivity(conversationId: string, activity: ActivityKind | null): void {
    if (!this.uid || !conversationId) return;

    const existingStop = this.typingStopTimers.get(conversationId);
    if (existingStop !== undefined) {
      window.clearTimeout(existingStop);
      this.typingStopTimers.delete(conversationId);
    }

    if (!activity) {
      this.lastTypingSentAt.delete(conversationId);
      void apiRequest('/api/realtime/typing', {
        method: 'POST',
        body: JSON.stringify({ conversationId, isTyping: false }),
      }).catch(() => undefined);
      return;
    }

    const now = Date.now();
    const lastSent = this.lastTypingSentAt.get(conversationId) ?? 0;
    if (now - lastSent >= 1400) {
      this.lastTypingSentAt.set(conversationId, now);
      void apiRequest('/api/realtime/typing', {
        method: 'POST',
        body: JSON.stringify({ conversationId, isTyping: true, activity }),
      }).catch(() => undefined);
    }

    const stopTimer = window.setTimeout(() => {
      this.typingStopTimers.delete(conversationId);
      this.lastTypingSentAt.delete(conversationId);
      void apiRequest('/api/realtime/typing', {
        method: 'POST',
        body: JSON.stringify({ conversationId, isTyping: false }),
      }).catch(() => undefined);
    }, 3800);

    this.typingStopTimers.set(conversationId, stopTimer);
  }

  private async refreshWatchedPeers(): Promise<void> {
    if (!this.uid || this.watchedUids.size === 0) return;
    try {
      const res = await apiRequest<{ statuses: Record<string, PeerPresenceInfo> }>(
        '/api/realtime/presence/query',
        {
          method: 'POST',
          body: JSON.stringify({ uids: Array.from(this.watchedUids) }),
        }
      );
      this.presenceCache = { ...this.presenceCache, ...res.statuses };
      this.emitPresence();
    } catch {
      // Non-blocking
    }
  }

  private async connectSseStream(): Promise<void> {
    if (!this.uid || !auth.currentUser) return;

    const controller = new AbortController();
    this.abortController = controller;

    try {
      const token = await auth.currentUser.getIdToken();
      const params = new URLSearchParams({
        deviceId: this.deviceId,
        preference: this.preference,
        idle: this.isIdle ? '1' : '0',
      });
      const response = await fetch(`/api/realtime/stream?${params.toString()}`, {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: 'text/event-stream',
        },
        signal: controller.signal,
      });

      if (!response.ok || !response.body) {
        throw new Error('SSE stream unavailable');
      }

      this.reconnectAttempt = 0;

      if (this.heartbeatTimer !== null) {
        window.clearInterval(this.heartbeatTimer);
      }
      this.heartbeatTimer = window.setInterval(() => {
        if (!this.uid) return;
        const hiddenIdle =
          typeof document !== 'undefined' && document.visibilityState === 'hidden';
        void apiRequest('/api/realtime/presence', {
          method: 'POST',
          body: JSON.stringify({
            deviceId: this.deviceId,
            preference: this.preference,
            isIdle: this.isIdle || hiddenIdle,
          }),
        }).catch(() => undefined);
      }, 40_000);

      if (this.watchedUids.size > 0) {
        void this.refreshWatchedPeers();
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';

      while (!controller.signal.aborted) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const chunks = buffer.split('\n\n');
        buffer = chunks.pop() ?? '';

        for (const chunk of chunks) {
          this.processSseChunk(chunk);
        }
      }
    } catch {
      // Reconnect below if still active
    }

    if (this.uid && !controller.signal.aborted) {
      const delays = [3500, 10_000, 25_000];
      const delayMs = delays[Math.min(this.reconnectAttempt, delays.length - 1)];
      this.reconnectAttempt += 1;
      this.reconnectTimer = window.setTimeout(() => {
        if (this.uid) void this.connectSseStream();
      }, delayMs);
    }
  }

  private processSseChunk(chunk: string): void {
    const lines = chunk.split('\n');
    let eventName = 'message';
    const dataLines: string[] = [];

    for (const line of lines) {
      if (line.startsWith(':')) continue;
      if (line.startsWith('event:')) {
        eventName = line.slice(6).trim();
      } else if (line.startsWith('data:')) {
        dataLines.push(line.slice(5).trim());
      }
    }

    if (dataLines.length === 0) return;
    try {
      const payload = JSON.parse(dataLines.join('\n')) as Record<string, unknown>;
      if (eventName === 'presence') {
        const targetUid = typeof payload.uid === 'string' ? payload.uid : '';
        const status = payload.status as EffectivePresenceStatus;
        if (targetUid && status) {
          this.presenceCache[targetUid] = {
            status,
            lastSeenAt: typeof payload.updatedAt === 'string' ? payload.updatedAt : null,
          };
          this.emitPresence();
        }
      } else if (eventName === 'typing') {
        const convId = typeof payload.conversationId === 'string' ? payload.conversationId : '';
        const typerUid = typeof payload.uid === 'string' ? payload.uid : '';
        const isTyping = payload.isTyping === true;
        if (!convId || !typerUid) return;

        let map = this.typingCache.get(convId);
        if (!map) {
          map = new Map();
          this.typingCache.set(convId, map);
        }

        if (isTyping) {
          const rawActivity = payload.activity;
          const activity: ActivityKind =
            rawActivity === 'recording_voice' ||
            rawActivity === 'uploading' ||
            rawActivity === 'preparing'
              ? rawActivity
              : 'typing';
          map.set(typerUid, {
            uid: typerUid,
            displayName: typeof payload.displayName === 'string' ? payload.displayName : 'Someone',
            activity,
            expiresAtMs: Date.now() + 4500,
          });
          window.setTimeout(() => {
            this.emitTyping(convId);
          }, 4600);
        } else {
          map.delete(typerUid);
        }
        this.emitTyping(convId);
      } else if (eventName === 'call_event') {
        for (const listener of this.callEventListeners) {
          listener(payload);
        }
      } else if (eventName === 'live_room_event') {
        for (const listener of this.liveRoomEventListeners) {
          listener(payload);
        }
      } else if (eventName === 'live_reaction') {
        const event = payload as unknown as LiveReactionEvent;
        if (event && event.targetId && event.emoji && event.scope) {
          for (const listener of this.liveReactionListeners) {
            listener(event);
          }
        }
      }
    } catch {
      // Ignore malformed chunk
    }
  }

  private async startRtdbSession(uid: string): Promise<void> {
    try {
      const rtdb = await import('firebase/database');
      const database = rtdb.getDatabase(firebaseApp);

      const connectedRef = rtdb.ref(database, '.info/connected');
      const deviceRef = rtdb.ref(database, `presence/${uid}/connections/${this.deviceId}`);
      const presenceRef = rtdb.ref(database, `presence/${uid}`);
      const effectiveState =
        this.preference === 'invisible' || this.onlineVisibility === 'nobody'
          ? 'offline'
          : this.preference;

      const unsub = rtdb.onValue(connectedRef, (snap) => {
        if (!snap.val()) return;
        void rtdb.onDisconnect(deviceRef).remove();
        void rtdb.onDisconnect(presenceRef).update({
          state: 'offline',
          lastChanged: rtdb.serverTimestamp(),
        });
        void rtdb.set(deviceRef, {
          connectedAt: rtdb.serverTimestamp(),
          status: effectiveState === 'offline' ? 'online' : effectiveState,
        });
        void rtdb.update(presenceRef, {
          state: effectiveState,
          lastChanged: rtdb.serverTimestamp(),
          visibility: this.onlineVisibility,
        });
      });

      this.rtdbCleanup = () => {
        unsub();
        void rtdb.remove(deviceRef);
      };
    } catch {
      void this.connectSseStream();
    }
  }

  private setupLifecycleListeners(): void {
    if (typeof window === 'undefined' || typeof document === 'undefined') return;

    const pushPresenceNow = () => {
      if (!this.uid || firebaseConfig.databaseURL) return;
      void apiRequest('/api/realtime/presence', {
        method: 'POST',
        body: JSON.stringify({
          deviceId: this.deviceId,
          preference: this.preference,
          isIdle: this.isIdle,
        }),
      }).catch(() => undefined);
    };

    const scheduleIdleTimer = () => {
      if (this.idleTimer !== null) {
        window.clearTimeout(this.idleTimer);
      }
      this.idleTimer = window.setTimeout(() => {
        if (!this.isIdle) {
          this.isIdle = true;
          if (this.preference === 'online') {
            pushPresenceNow();
          }
        }
      }, IDLE_TIMEOUT_MS);
    };

    const handleUserActivity = () => {
      if (document.visibilityState === 'hidden') return;
      const wasIdle = this.isIdle;
      this.isIdle = false;
      scheduleIdleTimer();

      const now = Date.now();
      if (wasIdle && this.preference === 'online' && now - this.lastActivitySentMs > 5_000) {
        this.lastActivitySentMs = now;
        pushPresenceNow();
      }
    };

    const handleVisibility = () => {
      if (!this.uid || firebaseConfig.databaseURL) return;
      if (document.visibilityState === 'hidden') {
        this.isIdle = true;
        if (this.idleTimer !== null) {
          window.clearTimeout(this.idleTimer);
          this.idleTimer = null;
        }
        if (this.preference === 'online') {
          pushPresenceNow();
        }
      } else {
        this.isIdle = false;
        scheduleIdleTimer();
        if (this.preference === 'online') {
          pushPresenceNow();
        }
      }
    };

    const handlePageHide = () => {
      void this.sendLeaveBeacon();
    };

    scheduleIdleTimer();
    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('pointerdown', handleUserActivity, { passive: true });
    window.addEventListener('keydown', handleUserActivity, { passive: true });
    window.addEventListener('touchstart', handleUserActivity, { passive: true });
    window.addEventListener('scroll', handleUserActivity, { passive: true });
    window.addEventListener('pagehide', handlePageHide);

    this.visibilityCleanup = () => {
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('pointerdown', handleUserActivity);
      window.removeEventListener('keydown', handleUserActivity);
      window.removeEventListener('touchstart', handleUserActivity);
      window.removeEventListener('scroll', handleUserActivity);
      window.removeEventListener('pagehide', handlePageHide);
    };
  }

  private async sendLeaveBeacon(): Promise<void> {
    if (typeof navigator === 'undefined' || !auth.currentUser) return;
    try {
      const token = await auth.currentUser.getIdToken();
      const body = JSON.stringify({ token, deviceId: this.deviceId });
      if (navigator.sendBeacon) {
        const blob = new Blob([body], { type: 'application/json' });
        navigator.sendBeacon('/api/realtime/presence/leave', blob);
      }
    } catch {
      // Ignore unload cleanup errors
    }
  }

  private emitPresence(): void {
    const snapshot = { ...this.presenceCache };
    for (const listener of this.presenceListeners) {
      listener(snapshot);
    }
  }

  private emitTyping(conversationId: string): void {
    const active = this.getTypers(conversationId);
    for (const listener of this.typingListeners) {
      listener(conversationId, active);
    }
  }
}

export const realtimeManager = new RealtimeManager();
