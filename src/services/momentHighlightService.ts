import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import { db } from '../lib/firebase/client';
import { handleFirestoreError, OperationType } from '../lib/firebase/errorHandler';
import type { MomentFeedItem, MomentHighlight } from '../types/domain';

export const MAX_HIGHLIGHT_TITLE_LEN = 48;
const MAX_HIGHLIGHT_THUMBNAIL_LEN = 48_000;
const MAX_HIGHLIGHT_MEDIA_LEN = 480_000;
const MAX_HIGHLIGHT_AUDIO_LEN = 360_000;
const MAX_COMBINED_HIGHLIGHT_INLINE_LEN = 820_000;

function makeHighlightId(): string {
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  return `mhl_${Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')}`;
}

async function blobUrlToDataUrl(url: string, maxLen: number): Promise<string> {
  if (!url) return '';
  if (url.startsWith('data:')) {
    return url.length <= maxLen ? url : '';
  }
  if (!url.startsWith('blob:')) return '';
  try {
    const res = await fetch(url);
    const blob = await res.blob();
    return await new Promise<string>((resolve) => {
      const reader = new FileReader();
      reader.onload = () => {
        const val = typeof reader.result === 'string' ? reader.result : '';
        resolve(val.length <= maxLen ? val : '');
      };
      reader.onerror = () => resolve('');
      reader.readAsDataURL(blob);
    });
  } catch {
    return '';
  }
}

export function normalizeHighlightTitle(raw: string, moment?: MomentFeedItem): string {
  const cleaned = raw.trim().slice(0, MAX_HIGHLIGHT_TITLE_LEN);
  if (cleaned) return cleaned;
  if (moment?.caption.trim()) {
    return moment.caption.trim().slice(0, 28);
  }
  if (moment?.contentType === 'text' && moment.textContent.trim()) {
    return moment.textContent.trim().slice(0, 24);
  }
  if (moment?.audioTitle?.trim()) {
    return moment.audioTitle.trim().slice(0, 28);
  }
  return 'Highlight';
}

export async function pinMomentToHighlights(params: {
  ownerUid: string;
  moment: MomentFeedItem;
  title: string;
  resolvedMediaUrl?: string;
  resolvedAudioUrl?: string;
}): Promise<MomentHighlight> {
  const { ownerUid, moment, title, resolvedMediaUrl, resolvedAudioUrl } = params;
  const highlightId = makeHighlightId();
  const safeTitle = normalizeHighlightTitle(title, moment);

  const thumbnailDataUrl = (moment.thumbnailDataUrl || '').slice(0, MAX_HIGHLIGHT_THUMBNAIL_LEN);
  let mediaDataUrl =
    moment.contentType === 'photo'
      ? await blobUrlToDataUrl(resolvedMediaUrl || '', MAX_HIGHLIGHT_MEDIA_LEN)
      : '';
  let audioDataUrl = moment.hasAudio
    ? await blobUrlToDataUrl(resolvedAudioUrl || '', MAX_HIGHLIGHT_AUDIO_LEN)
    : '';

  // Keep total inline payload comfortably under Firestore's 1 MB document cap
  if (thumbnailDataUrl.length + mediaDataUrl.length + audioDataUrl.length > MAX_COMBINED_HIGHLIGHT_INLINE_LEN) {
    if (audioDataUrl.length > MAX_HIGHLIGHT_AUDIO_LEN) {
      audioDataUrl = '';
    }
    if (thumbnailDataUrl.length + mediaDataUrl.length + audioDataUrl.length > MAX_COMBINED_HIGHLIGHT_INLINE_LEN) {
      mediaDataUrl = '';
    }
  }

  const payload = {
    id: highlightId,
    ownerUid,
    momentId: moment.id,
    title: safeTitle,
    contentType: moment.contentType,
    textContent: (moment.textContent || '').slice(0, 500),
    textTheme: (moment.textTheme || 'slate-ink').slice(0, 40),
    caption: (moment.caption || '').slice(0, 280),
    thumbnailDataUrl,
    mediaDataUrl,
    audioDataUrl,
    audioTitle: (moment.audioTitle || '').slice(0, 80),
    audioMimeType: (moment.audioMimeType || '').slice(0, 80),
    audioDurationMs: Math.min(60_000, Math.max(0, Math.round(moment.audioDurationMs || 0))),
    originalPublishedAtMs: Math.max(0, Math.round(moment.publishedAtMs || Date.now())),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    await setDoc(doc(db, 'momentHighlights', highlightId), payload);
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `momentHighlights/${highlightId}`);
  }

  return {
    ...payload,
    createdAt: Date.now(),
    updatedAt: Date.now(),
  };
}

export async function listMomentHighlights(ownerUid: string): Promise<MomentHighlight[]> {
  if (!ownerUid) return [];
  try {
    const q = query(
      collection(db, 'momentHighlights'),
      where('ownerUid', '==', ownerUid),
      limit(24)
    );
    const snap = await getDocs(q);
    const items = snap.docs.map((d) => {
      const data = d.data() as Record<string, unknown>;
      return {
        id: String(data.id ?? d.id),
        ownerUid: String(data.ownerUid ?? ownerUid),
        momentId: String(data.momentId ?? ''),
        title: String(data.title ?? 'Highlight'),
        contentType:
          data.contentType === 'photo' || data.contentType === 'video' ? data.contentType : 'text',
        textContent: String(data.textContent ?? ''),
        textTheme: String(data.textTheme ?? 'slate-ink'),
        caption: String(data.caption ?? ''),
        thumbnailDataUrl: String(data.thumbnailDataUrl ?? ''),
        mediaDataUrl: String(data.mediaDataUrl ?? ''),
        audioDataUrl: String(data.audioDataUrl ?? ''),
        audioTitle: String(data.audioTitle ?? ''),
        audioMimeType: String(data.audioMimeType ?? ''),
        audioDurationMs: typeof data.audioDurationMs === 'number' ? data.audioDurationMs : 0,
        originalPublishedAtMs:
          typeof data.originalPublishedAtMs === 'number' ? data.originalPublishedAtMs : 0,
        createdAt: data.createdAt,
        updatedAt: data.updatedAt,
      } satisfies MomentHighlight;
    });
    return items.sort((a, b) => b.originalPublishedAtMs - a.originalPublishedAtMs);
  } catch (err) {
    console.warn('listMomentHighlights failed:', err instanceof Error ? err.message : err);
    return [];
  }
}

export async function renameMomentHighlight(highlightId: string, title: string): Promise<string> {
  const safeTitle = title.trim().slice(0, MAX_HIGHLIGHT_TITLE_LEN) || 'Highlight';
  try {
    await updateDoc(doc(db, 'momentHighlights', highlightId), {
      title: safeTitle,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `momentHighlights/${highlightId}`);
  }
  return safeTitle;
}

export async function deleteMomentHighlight(highlightId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'momentHighlights', highlightId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `momentHighlights/${highlightId}`);
  }
}
