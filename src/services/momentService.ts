import { collection, getDocs, limit, query, where } from 'firebase/firestore';
import { apiRequest } from '../lib/api/client';
import { db } from '../lib/firebase/client';
import type {
  MomentAudienceType,
  MomentAuthorStack,
  MomentCleanupStatusEntry,
  MomentContentType,
  MomentFeedItem,
  MomentMediaStorageMode,
  MomentTextThemeId,
  MomentViewerEntry,
  PublicUser,
} from '../types/domain';
import { preflightDirectMessage, sendFirstMessageRequest } from './discoveryService';
import {
  fetchConversationById,
  openOrCreateDirectConversation,
  sendConversationMessage,
} from './messagingService';

export interface MomentsFeedResponse {
  stacks: MomentAuthorStack[];
  cleanupSummary: { purgedCount: number };
  serverNowMs: number;
}

export interface CreateMomentInput {
  momentId: string;
  contentType: MomentContentType;
  textContent: string;
  textTheme: MomentTextThemeId;
  caption: string;
  mediaStorageMode: MomentMediaStorageMode;
  mediaPath: string;
  thumbnailPath: string;
  mediaMimeType: string;
  mediaSizeBytes: number;
  mediaWidth?: number;
  mediaHeight?: number;
  mediaDurationMs?: number;
  hasAudio?: boolean;
  audioTitle?: string;
  audioMimeType?: string;
  audioDurationMs?: number;
  chunkCount: number;
  audienceType: MomentAudienceType;
  audienceCommunityIds: string[];
  audienceUserIds: string[];
  notifyAudience?: boolean;
}

interface CachedMomentMedia {
  url: string;
  audioUrl: string;
  isBlobUrl: boolean;
  audioIsBlobUrl: boolean;
  expiresAtMs: number;
  mimeType: string;
}

const momentMediaCache = new Map<string, CachedMomentMedia>();

function dataUrlToBlobUrl(dataUrl: string, fallbackMime: string): string {
  const commaIdx = dataUrl.indexOf(',');
  if (commaIdx < 0) return dataUrl;
  const header = dataUrl.slice(0, commaIdx);
  const base64 = dataUrl.slice(commaIdx + 1);
  const mimeMatch = /^data:([^;]+)/.exec(header);
  const mime = mimeMatch?.[1] || fallbackMime;
  const binary = atob(base64);
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  const blob = new Blob([bytes], { type: mime });
  return URL.createObjectURL(blob);
}

export function revokeMomentCachedMedia(momentId: string): void {
  const cached = momentMediaCache.get(momentId);
  if (!cached) return;
  if (cached.isBlobUrl && cached.url.startsWith('blob:')) {
    URL.revokeObjectURL(cached.url);
  }
  if (cached.audioIsBlobUrl && cached.audioUrl.startsWith('blob:')) {
    URL.revokeObjectURL(cached.audioUrl);
  }
  momentMediaCache.delete(momentId);
}

export function fetchMomentsFeed(): Promise<MomentsFeedResponse> {
  return apiRequest<MomentsFeedResponse>('/api/moments/feed');
}

export function publishMoment(
  payload: CreateMomentInput
): Promise<{ id: string; publishedAtMs: number; expiresAtMs: number; lifetimeMs: number }> {
  return apiRequest('/api/moments', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function loadMomentMediaUrl(momentId: string): Promise<{
  url: string;
  audioUrl: string;
  mimeType: string;
  expiresAtMs: number;
}> {
  const existing = momentMediaCache.get(momentId);
  if (existing) {
    if (Date.now() < existing.expiresAtMs) {
      return {
        url: existing.url,
        audioUrl: existing.audioUrl,
        mimeType: existing.mimeType,
        expiresAtMs: existing.expiresAtMs,
      };
    }
    revokeMomentCachedMedia(momentId);
  }

  const res = await apiRequest<{
    momentId: string;
    mediaStorageMode: MomentMediaStorageMode;
    mimeType: string;
    sizeBytes: number;
    dataUrl: string;
    audioDataUrl?: string;
    storageDownloadUrl: string;
    thumbnailDataUrl: string;
    expiresAtMs: number;
  }>(`/api/moments/${encodeURIComponent(momentId)}/media`);

  if (Date.now() >= res.expiresAtMs) {
    throw new Error('This Moment has expired after 24 hours.');
  }

  const audioUrl = res.audioDataUrl
    ? dataUrlToBlobUrl(res.audioDataUrl, 'audio/webm')
    : '';
  const audioIsBlobUrl = Boolean(audioUrl && audioUrl.startsWith('blob:'));

  if (res.storageDownloadUrl) {
    momentMediaCache.set(momentId, {
      url: res.storageDownloadUrl,
      audioUrl,
      isBlobUrl: false,
      audioIsBlobUrl,
      expiresAtMs: res.expiresAtMs,
      mimeType: res.mimeType,
    });
    return {
      url: res.storageDownloadUrl,
      audioUrl,
      mimeType: res.mimeType,
      expiresAtMs: res.expiresAtMs,
    };
  }

  if (!res.dataUrl && !audioUrl) {
    throw new Error('Temporary Moment media is unavailable.');
  }

  const blobUrl = res.dataUrl
    ? dataUrlToBlobUrl(res.dataUrl, res.mimeType || 'application/octet-stream')
    : '';
  momentMediaCache.set(momentId, {
    url: blobUrl,
    audioUrl,
    isBlobUrl: Boolean(blobUrl && blobUrl.startsWith('blob:')),
    audioIsBlobUrl,
    expiresAtMs: res.expiresAtMs,
    mimeType: res.mimeType,
  });

  return {
    url: blobUrl,
    audioUrl,
    mimeType: res.mimeType,
    expiresAtMs: res.expiresAtMs,
  };
}

export function verifyMomentAvailability(momentId: string): Promise<{
  id: string;
  ownerUid: string;
  status: string;
  publishedAtMs: number;
  expiresAtMs: number;
}> {
  return apiRequest(`/api/moments/${encodeURIComponent(momentId)}`);
}

export function markMomentViewed(
  momentId: string
): Promise<{ recorded: boolean; alreadyViewed: boolean; viewerCount?: number | null }> {
  return apiRequest(`/api/moments/${encodeURIComponent(momentId)}/view`, {
    method: 'POST',
  });
}

export function fetchMomentViewers(momentId: string): Promise<{
  momentId: string;
  viewerCount: number;
  viewers: MomentViewerEntry[];
  expiresAtMs: number;
}> {
  return apiRequest(`/api/moments/${encodeURIComponent(momentId)}/viewers`);
}

export function reactToMoment(
  momentId: string,
  emoji: string | null
): Promise<{ emoji: string | null; reactionCount: number }> {
  return apiRequest(`/api/moments/${encodeURIComponent(momentId)}/react`, {
    method: 'POST',
    body: JSON.stringify({ emoji }),
  });
}

export async function deleteMoment(momentId: string): Promise<void> {
  await apiRequest(`/api/moments/${encodeURIComponent(momentId)}`, {
    method: 'DELETE',
  });
  revokeMomentCachedMedia(momentId);
}

export function triggerMomentCleanup(): Promise<{
  results: Array<{ momentId: string; status: string }>;
  jobs: MomentCleanupStatusEntry[];
}> {
  return apiRequest('/api/moments/cleanup', { method: 'POST' });
}

export function fetchMomentCleanupStatus(): Promise<{
  jobs: MomentCleanupStatusEntry[];
}> {
  return apiRequest('/api/moments/cleanup-status');
}

export async function listMomentAudiencePeopleCandidates(
  callerUid: string,
  searchTerm: string
): Promise<
  Array<{
    uid: string;
    username: string;
    displayName: string;
    avatarUrl: string;
    publicId: string;
  }>
> {
  const clean = searchTerm.trim();
  if (clean.length >= 1) {
    const res = await apiRequest<{
      people: Array<{
        uid: string;
        username: string;
        displayName: string;
        avatarUrl: string;
        publicId: string;
      }>;
    }>('/api/discovery/search', {
      method: 'POST',
      body: JSON.stringify({ query: clean, filter: 'people' }),
    });
    return res.people.filter((p) => p.uid !== callerUid);
  }

  // Fallback suggestions when query is empty
  const res = await apiRequest<{
    suggestions: Array<{
      uid: string;
      username: string;
      displayName: string;
      avatarUrl: string;
      publicId: string;
    }>;
  }>('/api/discovery/suggestions').catch(() => ({ suggestions: [] }));

  if (res.suggestions.length > 0) {
    return res.suggestions.filter((p) => p.uid !== callerUid);
  }

  // Also include recent non-blocked direct conversation peers if any exist
  const pairSnap = await getDocs(
    query(collection(db, 'userInboxStates'), where('userId', '==', callerUid), limit(15))
  ).catch(() => null);
  if (!pairSnap || pairSnap.empty) return [];
  return [];
}

export async function replyToMomentViaMessaging(params: {
  callerProfile: PublicUser;
  moment: MomentFeedItem;
  replyText: string;
  readReceiptsEnabled: boolean;
}): Promise<{ route: 'direct' | 'request'; conversationId?: string }> {
  const { callerProfile, moment, replyText, readReceiptsEnabled } = params;
  const trimmed = replyText.trim();
  if (!trimmed) {
    throw new Error('Enter a reply before sending.');
  }

  const preflight = await preflightDirectMessage(moment.ownerUid);
  if (!preflight.allowed) {
    throw new Error(preflight.reason || 'Replies are disabled for this user.');
  }

  const contextSnippet =
    moment.contentType === 'text'
      ? moment.textContent.slice(0, 72)
      : moment.caption
        ? `${moment.contentType === 'photo' ? 'Photo' : 'Video'} Moment: "${moment.caption.slice(0, 60)}"`
        : `${moment.contentType === 'photo' ? 'Photo' : 'Video'} Moment`;

  const formattedMessage = `Replied to your Moment (${contextSnippet}): ${trimmed}`;

  if (preflight.route === 'request' && !preflight.existingConversationId) {
    await sendFirstMessageRequest(callerProfile.uid, moment.ownerUid, formattedMessage);
    return { route: 'request' };
  }

  const conversationId =
    preflight.existingConversationId ||
    (await openOrCreateDirectConversation(callerProfile.uid, moment.ownerUid));
  const conversation = await fetchConversationById(conversationId);
  if (!conversation) {
    throw new Error('Could not open direct conversation for this reply.');
  }

  await sendConversationMessage({
    conversation,
    senderUid: callerProfile.uid,
    senderName: callerProfile.displayName,
    type: 'text',
    text: formattedMessage,
    readReceiptsEnabled,
    activeMemberUids: [callerProfile.uid, moment.ownerUid],
  });

  return { route: 'direct', conversationId };
}

export function formatMomentTimeRemaining(expiresAtMs: number, nowMs = Date.now()): string {
  const diff = Math.max(0, expiresAtMs - nowMs);
  if (diff === 0) return 'Expired';
  const totalMinutes = Math.ceil(diff / 60_000);
  const hours = Math.floor(totalMinutes / 60);
  const mins = totalMinutes % 60;
  if (hours > 0) {
    return mins > 0 ? `${hours}h ${mins}m left` : `${hours}h left`;
  }
  return `${Math.max(1, mins)}m left`;
}

export function formatMomentRelativeTime(publishedAtMs: number, nowMs = Date.now()): string {
  const diff = Math.max(0, nowMs - publishedAtMs);
  const mins = Math.floor(diff / 60_000);
  if (mins < 1) return 'Just now';
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  return '24h ago';
}
