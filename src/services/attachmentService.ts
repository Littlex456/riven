import { deleteDoc, doc, getDoc, serverTimestamp, setDoc } from 'firebase/firestore';
import { getDownloadURL, ref, uploadBytesResumable } from 'firebase/storage';
import { db, storage } from '../lib/firebase/client';
import { handleFirestoreError, OperationType } from '../lib/firebase/errorHandler';
import type { AttachmentKind, ConversationAttachment, MessageAttachmentRef } from '../types/domain';

const MAX_STARTER_TIER_BINARY_BYTES = 540_000;
const MAX_STARTER_TIER_DATA_URL_LENGTH = 760_000;
const MAX_STORAGE_BYTES = 15 * 1024 * 1024;
const USE_CLOUD_STORAGE = import.meta.env.VITE_ENABLE_FIREBASE_STORAGE === 'true';

const ALLOWED_IMAGE_MIME = new Set(['image/png', 'image/jpeg', 'image/jpg', 'image/webp', 'image/gif']);
const ALLOWED_VIDEO_MIME = new Set(['video/mp4', 'video/webm', 'video/quicktime']);
const ALLOWED_AUDIO_MIME = new Set([
  'audio/webm',
  'audio/ogg',
  'audio/mp4',
  'audio/mpeg',
  'audio/wav',
  'audio/x-wav',
  'audio/flac',
  'audio/aac',
  'audio/x-m4a',
  'audio/m4a',
  'audio/3gpp',
]);
const ALLOWED_DOC_MIME = new Set([
  'application/pdf',
  'text/plain',
  'text/csv',
  'text/markdown',
  'application/json',
  'application/zip',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
]);

const attachmentDataCache = new Map<string, string>();

function makeAttachmentId(): string {
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  return `att_${Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')}`;
}

function normalizeMime(raw: string): string {
  return raw.split(';')[0].trim().toLowerCase();
}

async function readMagicHeader(file: File | Blob): Promise<Uint8Array> {
  const slice = file.slice(0, 16);
  const buffer = await slice.arrayBuffer();
  return new Uint8Array(buffer);
}

function matchesAscii(bytes: Uint8Array, offset: number, ascii: string): boolean {
  if (bytes.length < offset + ascii.length) return false;
  for (let i = 0; i < ascii.length; i++) {
    if (bytes[offset + i] !== ascii.charCodeAt(i)) return false;
  }
  return true;
}

async function verifyMagicBytes(
  file: File | Blob,
  kind: AttachmentKind,
  mime: string
): Promise<void> {
  const b = await readMagicHeader(file);
  if (b.length === 0) {
    throw new Error('Cannot upload an empty file.');
  }

  // Reject executable headers unconditionally (PE/MZ, ELF, Mach-O)
  if ((b[0] === 0x4d && b[1] === 0x5a) || (b[0] === 0x7f && b[1] === 0x45 && b[2] === 0x4c && b[3] === 0x46)) {
    throw new Error('Executable files are not permitted.');
  }

  if (kind === 'image') {
    const isPng = b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47;
    const isJpeg = b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff;
    const isGif = matchesAscii(b, 0, 'GIF87a') || matchesAscii(b, 0, 'GIF89a');
    const isWebp = matchesAscii(b, 0, 'RIFF') && matchesAscii(b, 8, 'WEBP');
    if (!isPng && !isJpeg && !isGif && !isWebp) {
      throw new Error('File contents do not match a valid PNG, JPEG, WebP, or GIF image.');
    }
    return;
  }

  if (kind === 'video') {
    const isWebm = b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3;
    const isMp4OrMov = matchesAscii(b, 4, 'ftyp');
    if (!isWebm && !isMp4OrMov) {
      throw new Error('File contents do not match a valid MP4, WebM, or QuickTime video.');
    }
    return;
  }

  if (kind === 'voice' || kind === 'audio') {
    const isWebm = b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3;
    const isOgg = matchesAscii(b, 0, 'OggS');
    const isWav = matchesAscii(b, 0, 'RIFF') && matchesAscii(b, 8, 'WAVE');
    const isMp4 = matchesAscii(b, 4, 'ftyp');
    const isFlac = matchesAscii(b, 0, 'fLaC');
    const isMp3OrAac = matchesAscii(b, 0, 'ID3') || (b[0] === 0xff && (b[1] & 0xe0) === 0xe0);
    if (!isWebm && !isOgg && !isWav && !isMp4 && !isFlac && !isMp3OrAac) {
      throw new Error('Audio file format could not be verified.');
    }
    return;
  }

  if (mime === 'application/pdf' && !matchesAscii(b, 0, '%PDF-')) {
    throw new Error('File contents do not match a valid PDF document.');
  }
  if (
    (mime === 'application/zip' ||
      mime.startsWith('application/vnd.openxmlformats-officedocument.')) &&
    !(b[0] === 0x50 && b[1] === 0x4b)
  ) {
    throw new Error('Document container signature does not match its declared file type.');
  }
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') resolve(reader.result);
      else reject(new Error('Failed to encode attachment.'));
    };
    reader.onerror = () => reject(new Error('Failed to read selected file.'));
    reader.readAsDataURL(blob);
  });
}

function loadImageDimensions(file: Blob): Promise<{ img: HTMLImageElement; width: number; height: number }> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve({
        img,
        width: img.naturalWidth || img.width,
        height: img.naturalHeight || img.height,
      });
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Unable to decode image file.'));
    };
    img.src = url;
  });
}

function compressImageCanvas(
  img: HTMLImageElement,
  maxDim: number,
  mimeType: 'image/webp' | 'image/jpeg',
  quality: number
): { dataUrl: string; width: number; height: number } {
  const natW = img.naturalWidth || img.width;
  const natH = img.naturalHeight || img.height;
  const scale = Math.min(1, maxDim / Math.max(natW, natH));
  const width = Math.max(1, Math.round(natW * scale));
  const height = Math.max(1, Math.round(natH * scale));

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Browser canvas unavailable.');

  if (mimeType === 'image/jpeg') {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, width, height);
  }
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, 0, 0, width, height);
  return { dataUrl: canvas.toDataURL(mimeType, quality), width, height };
}

export async function uploadConversationAttachment(params: {
  conversationId: string;
  uploaderUid: string;
  file: File | Blob;
  fileName: string;
  kind: AttachmentKind;
  durationMs?: number;
  waveform?: number[];
  signal?: AbortSignal;
  onProgress?: (percent: number) => void;
}): Promise<MessageAttachmentRef> {
  const { conversationId, uploaderUid, file, fileName, kind, durationMs, waveform, signal, onProgress } = params;
  const mime = normalizeMime(
    file.type || (kind === 'voice' ? 'audio/webm' : kind === 'video' ? 'video/mp4' : 'application/octet-stream')
  );
  const cleanName = (fileName || 'attachment').replace(/[^\w.\-() ]+/g, '_').slice(0, 180);
  const normalizedWaveform =
    Array.isArray(waveform) && waveform.length > 0
      ? waveform.slice(0, 48).map((v) => Math.max(0.08, Math.min(1, Number(v.toFixed(2)) || 0.08)))
      : undefined;

  if (signal?.aborted) throw new DOMException('Upload cancelled.', 'AbortError');

  if (kind === 'image' && !ALLOWED_IMAGE_MIME.has(mime)) {
    throw new Error('Select a PNG, JPEG, WebP, or GIF image.');
  }
  if (kind === 'video' && !ALLOWED_VIDEO_MIME.has(mime)) {
    throw new Error('Select an MP4, WebM, or QuickTime (MOV) video.');
  }
  if ((kind === 'voice' || kind === 'audio') && !ALLOWED_AUDIO_MIME.has(mime)) {
    throw new Error('Supported audio: WebM, OGG, MP4, MP3, WAV, FLAC, or AAC.');
  }
  if (kind === 'document' && !ALLOWED_DOC_MIME.has(mime)) {
    throw new Error('Supported documents: PDF, TXT, CSV, MD, JSON, DOCX, XLSX, PPTX, or ZIP.');
  }

  await verifyMagicBytes(file, kind, mime);
  onProgress?.(18);
  if (signal?.aborted) throw new DOMException('Upload cancelled.', 'AbortError');

  const attachmentId = makeAttachmentId();
  let width: number | undefined;
  let height: number | undefined;
  let thumbnailDataUrl: string | undefined;
  let finalDataUrl: string | undefined;
  let finalSizeBytes = file.size;

  if (kind === 'image') {
    const decoded = await loadImageDimensions(file);
    width = decoded.width;
    height = decoded.height;
    const thumb = compressImageCanvas(decoded.img, 240, 'image/webp', 0.65);
    if (thumb.dataUrl.length <= 45_000) {
      thumbnailDataUrl = thumb.dataUrl;
    }

    if (!USE_CLOUD_STORAGE) {
      const tiers = [
        { maxDim: 1280, quality: 0.82 },
        { maxDim: 960, quality: 0.75 },
        { maxDim: 720, quality: 0.68 },
        { maxDim: 560, quality: 0.6 },
      ];
      for (const tier of tiers) {
        const candidate = compressImageCanvas(decoded.img, tier.maxDim, 'image/webp', tier.quality);
        if (candidate.dataUrl.length <= MAX_STARTER_TIER_DATA_URL_LENGTH) {
          finalDataUrl = candidate.dataUrl;
          width = candidate.width;
          height = candidate.height;
          finalSizeBytes = Math.round((candidate.dataUrl.length * 3) / 4);
          break;
        }
      }
      if (!finalDataUrl) {
        throw new Error('Image is too large even after compression. Try a smaller photo.');
      }
    }
  } else {
    if (USE_CLOUD_STORAGE) {
      if (file.size > MAX_STORAGE_BYTES) {
        throw new Error('Files must be 15 MB or smaller.');
      }
    } else {
      if (file.size > MAX_STARTER_TIER_BINARY_BYTES) {
        throw new Error(
          'Files up to 520 KB are supported right now. Please choose a smaller file.'
        );
      }
      const blobForEncoding =
        (kind === 'voice' || kind === 'audio') && file.type !== mime
          ? file.slice(0, file.size, mime)
          : file;
      finalDataUrl = await blobToDataUrl(blobForEncoding);
      if (finalDataUrl.length > MAX_STARTER_TIER_DATA_URL_LENGTH) {
        throw new Error('This file is too large to send right now (maximum 520 KB).');
      }
    }
  }

  onProgress?.(45);
  if (signal?.aborted) throw new DOMException('Upload cancelled.', 'AbortError');

  if (USE_CLOUD_STORAGE) {
    const storagePath = `conversation-files/${conversationId}/${attachmentId}/${cleanName}`;
    const storageRef = ref(storage, storagePath);
    const task = uploadBytesResumable(storageRef, file, {
      contentType: mime,
      customMetadata: {
        ownerUid: uploaderUid,
        uploaderUid,
      },
    });

    const downloadUrl = await new Promise<string>((resolve, reject) => {
      const onAbort = () => {
        task.cancel();
        reject(new DOMException('Upload cancelled.', 'AbortError'));
      };
      signal?.addEventListener('abort', onAbort, { once: true });

      task.on(
        'state_changed',
        (snap) => {
          const pct = Math.min(92, Math.round(45 + (snap.bytesTransferred / Math.max(1, snap.totalBytes)) * 45));
          onProgress?.(pct);
        },
        (err) => {
          signal?.removeEventListener('abort', onAbort);
          reject(err);
        },
        () => {
          signal?.removeEventListener('abort', onAbort);
          void getDownloadURL(task.snapshot.ref).then(resolve, reject);
        }
      );
    });

    try {
      await setDoc(doc(db, 'conversations', conversationId, 'attachments', attachmentId), {
        id: attachmentId,
        conversationId,
        uploaderUid,
        fileName: cleanName,
        mimeType: mime,
        sizeBytes: finalSizeBytes,
        storagePath,
        downloadUrl,
        ...(width !== undefined ? { width } : {}),
        ...(height !== undefined ? { height } : {}),
        ...(durationMs !== undefined ? { durationMs: Math.max(0, Math.round(durationMs)) } : {}),
        createdAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `conversations/${conversationId}/attachments/${attachmentId}`);
    }

    onProgress?.(100);
    return {
      attachmentId,
      kind,
      fileName: cleanName,
      mimeType: mime,
      sizeBytes: finalSizeBytes,
      ...(thumbnailDataUrl ? { thumbnailDataUrl } : {}),
      downloadUrl,
      ...(width !== undefined ? { width } : {}),
      ...(height !== undefined ? { height } : {}),
      ...(durationMs !== undefined ? { durationMs: Math.max(0, Math.round(durationMs)) } : {}),
      ...(normalizedWaveform ? { waveform: normalizedWaveform } : {}),
    };
  }

  onProgress?.(75);
  try {
    await setDoc(doc(db, 'conversations', conversationId, 'attachments', attachmentId), {
      id: attachmentId,
      conversationId,
      uploaderUid,
      fileName: cleanName,
      mimeType: kind === 'image' ? 'image/webp' : mime,
      sizeBytes: finalSizeBytes,
      dataUrl: finalDataUrl,
      ...(width !== undefined ? { width } : {}),
      ...(height !== undefined ? { height } : {}),
      ...(durationMs !== undefined ? { durationMs: Math.max(0, Math.round(durationMs)) } : {}),
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `conversations/${conversationId}/attachments/${attachmentId}`);
  }

  if (finalDataUrl) {
    attachmentDataCache.set(`${conversationId}:${attachmentId}`, finalDataUrl);
  }
  onProgress?.(100);

  return {
    attachmentId,
    kind,
    fileName: cleanName,
    mimeType: kind === 'image' ? 'image/webp' : mime,
    sizeBytes: finalSizeBytes,
    ...(thumbnailDataUrl ? { thumbnailDataUrl } : {}),
    ...(width !== undefined ? { width } : {}),
    ...(height !== undefined ? { height } : {}),
    ...(durationMs !== undefined ? { durationMs: Math.max(0, Math.round(durationMs)) } : {}),
    ...(normalizedWaveform ? { waveform: normalizedWaveform } : {}),
  };
}

export async function loadAttachmentSourceUrl(
  conversationId: string,
  attachment: MessageAttachmentRef
): Promise<string> {
  if (attachment.downloadUrl) return attachment.downloadUrl;
  const cacheKey = `${conversationId}:${attachment.attachmentId}`;
  const cached = attachmentDataCache.get(cacheKey);
  if (cached) return cached;

  try {
    const snap = await getDoc(doc(db, 'conversations', conversationId, 'attachments', attachment.attachmentId));
    if (!snap.exists()) {
      throw new Error('Attachment is unavailable.');
    }
    const data = snap.data() as ConversationAttachment;
    const source = data.downloadUrl || data.dataUrl || '';
    if (!source) throw new Error('Attachment payload missing.');
    attachmentDataCache.set(cacheKey, source);
    return source;
  } catch (err) {
    handleFirestoreError(
      err,
      OperationType.GET,
      `conversations/${conversationId}/attachments/${attachment.attachmentId}`
    );
  }
}

export async function deleteAttachmentDocIfOwned(
  conversationId: string,
  attachmentId: string
): Promise<void> {
  if (!conversationId || !attachmentId) return;
  attachmentDataCache.delete(`${conversationId}:${attachmentId}`);
  try {
    await deleteDoc(doc(db, 'conversations', conversationId, 'attachments', attachmentId));
  } catch {
    // Non-blocking cleanup if payload was already removed or permission denied
  }
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
