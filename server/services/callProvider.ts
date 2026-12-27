import { AccessToken } from 'livekit-server-sdk';
import type {
  CallCapabilities,
  CallIceServerConfig,
  LiveRoomCapabilities,
} from '../../src/types/domain.ts';

const DEFAULT_MAX_GROUP_PARTICIPANTS = 12;
const HARD_MAX_GROUP_PARTICIPANTS = 20;
const DEFAULT_LIVEKIT_ROOM_LIMIT = 50;
const HARD_LIVEKIT_ROOM_LIMIT = 100;
const WEBRTC_MESH_ROOM_LIMIT = 8;

const DEFAULT_STUN_URLS = [
  'stun:stun.l.google.com:19302',
  'stun:stun1.l.google.com:19302',
];

function parseUrlList(raw: string | undefined): string[] {
  if (!raw) return [];
  return raw
    .split(',')
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0 && entry.length <= 260);
}

function getLiveKitConfig(): {
  url: string;
  apiKey: string;
  apiSecret: string;
  configured: boolean;
} {
  const url = (process.env.LIVEKIT_URL ?? '').trim();
  const apiKey = (process.env.LIVEKIT_API_KEY ?? '').trim();
  const apiSecret = (process.env.LIVEKIT_API_SECRET ?? '').trim();
  const validUrl =
    url.startsWith('wss://') ||
    url.startsWith('ws://') ||
    url.startsWith('https://') ||
    url.startsWith('http://');

  return {
    url,
    apiKey,
    apiSecret,
    configured: Boolean(validUrl && apiKey.length >= 6 && apiSecret.length >= 12),
  };
}

export function getMaxGroupParticipants(): number {
  const raw = Number.parseInt(process.env.CALL_MAX_GROUP_PARTICIPANTS ?? '', 10);
  if (Number.isFinite(raw) && raw >= 3 && raw <= HARD_MAX_GROUP_PARTICIPANTS) {
    return raw;
  }
  return DEFAULT_MAX_GROUP_PARTICIPANTS;
}

export function getMaxLiveRoomParticipants(): number {
  const lk = getLiveKitConfig();
  if (!lk.configured) return WEBRTC_MESH_ROOM_LIMIT;
  const raw = Number.parseInt(process.env.LIVEKIT_MAX_ROOM_PARTICIPANTS ?? '', 10);
  if (Number.isFinite(raw) && raw >= 4 && raw <= HARD_LIVEKIT_ROOM_LIMIT) {
    return raw;
  }
  return DEFAULT_LIVEKIT_ROOM_LIMIT;
}

export function getCallCapabilities(): CallCapabilities {
  const lk = getLiveKitConfig();
  const turnUrls = parseUrlList(process.env.TURN_SERVER_URLS);
  const turnUsername = (process.env.TURN_USERNAME ?? '').trim();
  const turnCredential = (process.env.TURN_CREDENTIAL ?? '').trim();
  const turnConfigured = turnUrls.length > 0 && turnUsername.length > 0 && turnCredential.length > 0;

  return {
    oneToOneVoiceSupported: true,
    oneToOneVideoSupported: true,
    groupVoiceSupported: lk.configured,
    groupVideoSupported: lk.configured,
    sfuConfigured: lk.configured,
    sfuProvider: lk.configured ? 'livekit' : 'none',
    turnConfigured,
    maxGroupParticipants: getMaxGroupParticipants(),
    groupUnavailableReason: lk.configured
      ? ''
      : 'Group voice and video calls are not available right now. You can still start a 1-on-1 call.',
  };
}

export function getLiveRoomCapabilities(): LiveRoomCapabilities {
  const lk = getLiveKitConfig();
  const turnUrls = parseUrlList(process.env.TURN_SERVER_URLS);
  const turnUsername = (process.env.TURN_USERNAME ?? '').trim();
  const turnCredential = (process.env.TURN_CREDENTIAL ?? '').trim();
  const turnConfigured = turnUrls.length > 0 && turnUsername.length > 0 && turnCredential.length > 0;
  const maxParticipants = getMaxLiveRoomParticipants();

  return {
    audioSupported: true,
    sfuConfigured: lk.configured,
    provider: lk.configured ? 'livekit' : 'webrtc_p2p',
    turnConfigured,
    maxParticipants,
    defaultParticipantLimit: lk.configured ? Math.min(25, maxParticipants) : WEBRTC_MESH_ROOM_LIMIT,
    providerNotice: lk.configured
      ? `Audio-only rooms support up to ${maxParticipants} participants.`
      : `Audio-only rooms support up to ${WEBRTC_MESH_ROOM_LIMIT} participants.`,
  };
}

export function getWebRtcIceServers(): CallIceServerConfig[] {
  const configuredStun = parseUrlList(process.env.STUN_SERVER_URLS);
  const stunUrls = configuredStun.length > 0 ? configuredStun : DEFAULT_STUN_URLS;
  const servers: CallIceServerConfig[] = [{ urls: stunUrls }];

  const turnUrls = parseUrlList(process.env.TURN_SERVER_URLS);
  const turnUsername = (process.env.TURN_USERNAME ?? '').trim();
  const turnCredential = (process.env.TURN_CREDENTIAL ?? '').trim();

  if (turnUrls.length > 0 && turnUsername && turnCredential) {
    servers.push({
      urls: turnUrls,
      username: turnUsername,
      credential: turnCredential,
    });
  }

  return servers;
}

export async function mintLiveKitParticipantToken(params: {
  roomName: string;
  participantUid: string;
  participantName: string;
  isHost: boolean;
}): Promise<{ livekitUrl: string; token: string; expiresAtIso: string }> {
  const lk = getLiveKitConfig();
  if (!lk.configured) {
    throw new Error('SFU_UNCONFIGURED');
  }

  const ttlSeconds = 30 * 60;
  const at = new AccessToken(lk.apiKey, lk.apiSecret, {
    identity: params.participantUid,
    name: params.participantName.slice(0, 60) || 'Member',
    ttl: ttlSeconds,
  });

  at.addGrant({
    roomJoin: true,
    room: params.roomName,
    canPublish: true,
    canSubscribe: true,
    canPublishData: true,
    roomAdmin: false,
  });

  const token = await at.toJwt();
  return {
    livekitUrl: lk.url,
    token,
    expiresAtIso: new Date(Date.now() + ttlSeconds * 1000).toISOString(),
  };
}

export async function mintLiveKitLiveRoomToken(params: {
  roomName: string;
  participantUid: string;
  participantName: string;
  canPublish: boolean;
}): Promise<{ livekitUrl: string; token: string; expiresAtIso: string }> {
  const lk = getLiveKitConfig();
  if (!lk.configured) {
    throw new Error('SFU_UNCONFIGURED');
  }

  const ttlSeconds = 30 * 60;
  const at = new AccessToken(lk.apiKey, lk.apiSecret, {
    identity: params.participantUid,
    name: params.participantName.slice(0, 60) || 'Member',
    ttl: ttlSeconds,
  });

  at.addGrant({
    roomJoin: true,
    room: params.roomName,
    canPublish: params.canPublish,
    canSubscribe: true,
    canPublishData: false,
    roomAdmin: false,
  });

  const token = await at.toJwt();
  return {
    livekitUrl: lk.url,
    token,
    expiresAtIso: new Date(Date.now() + ttlSeconds * 1000).toISOString(),
  };
}
