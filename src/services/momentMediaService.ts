import {
  deleteDoc,
  doc,
  serverTimestamp,
  setDoc,
  Timestamp,
  writeBatch,
} from 'firebase/firestore';
import { deleteObject, getDownloadURL, ref, uploadBytesResumable } from 'firebase/storage';
import { db, storage } from '../lib/firebase/client';
import { handleFirestoreError, OperationType } from '../lib/firebase/errorHandler';
import type { MomentMediaStorageMode } from '../types/domain';

const USE_CLOUD_STORAGE = import.meta.env.VITE_ENABLE_FIREBASE_STORAGE === 'true';

export const MAX_MOMENT_STORAGE_BYTES = 25 * 1024 * 1024; // 25 MB when Cloud Storage enabled
export const MAX_MOMENT_STARTER_VIDEO_BYTES = 3_000_000; // 3 MB chunked temporary store
export const MAX_MOMENT_STARTER_IMAGE_BYTES = 12 * 1024 * 1024; // Compressed before upload
const MAX_INLINE_IMAGE_DATA_URL_LEN = 740_000;
const MAX_THUMBNAIL_DATA_URL_LEN = 48_000;
const CHUNK_BASE64_SLICE_LEN = 520_000;
const MAX_CHUNKS = 10;

const ALLOWED_IMAGE_MIME = new Set([
  'image/png',
  'image/jpeg',
  'image/jpg',
  'image/webp',
  'image/gif',
]);

const ALLOWED_VIDEO_MIME = new Set([
  'video/mp4',
  'video/webm',
  'video/quicktime',
]);

export function isMomentCloudStorageEnabled(): boolean {
  return USE_CLOUD_STORAGE;
}

export function makeMomentId(): string {
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  return `mom_${Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')}`;
}

export function makeMomentAbortError(): Error {
  const err = new Error('Upload cancelled.');
  err.name = 'AbortError';
  return err;
}

function checkAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw makeMomentAbortError();
  }
}

async function readMagicHeader(file: File | Blob): Promise<Uint8Array> {
  const buffer = await file.slice(0, 24).arrayBuffer();
  return new Uint8Array(buffer);
}

function matchesAscii(bytes: Uint8Array, offset: number, ascii: string): boolean {
  if (bytes.length < offset + ascii.length) return false;
  for (let i = 0; i < ascii.length; i++) {
    if (bytes[offset + i] !== ascii.charCodeAt(i)) return false;
  }
  return true;
}

export async function verifyMomentImageMagicBytes(file: File | Blob): Promise<void> {
  const b = await readMagicHeader(file);
  if (b.length === 0) {
    throw new Error('Cannot upload an empty image file.');
  }
  if ((b[0] === 0x4d && b[1] === 0x5a) || (b[0] === 0x7f && b[1] === 0x45 && b[2] === 0x4c && b[3] === 0x46)) {
    throw new Error('Executable files are not allowed.');
  }
  const isPng = b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47;
  const isJpeg = b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff;
  const isGif = matchesAscii(b, 0, 'GIF87a') || matchesAscii(b, 0, 'GIF89a');
  const isWebp = matchesAscii(b, 0, 'RIFF') && matchesAscii(b, 8, 'WEBP');
  if (!isPng && !isJpeg && !isGif && !isWebp) {
    throw new Error('File signature does not match a valid PNG, JPEG, WebP, or GIF photo.');
  }
}

export async function verifyMomentVideoMagicBytes(file: File | Blob): Promise<void> {
  const b = await readMagicHeader(file);
  if (b.length === 0) {
    throw new Error('Cannot upload an empty video file.');
  }
  if ((b[0] === 0x4d && b[1] === 0x5a) || (b[0] === 0x7f && b[1] === 0x45 && b[2] === 0x4c && b[3] === 0x46)) {
    throw new Error('Executable files are not allowed.');
  }
  const isMp4OrMov = matchesAscii(b, 4, 'ftyp');
  const isWebm = b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3;
  if (!isMp4OrMov && !isWebm) {
    throw new Error('Video contents could not be verified as MP4, WebM, or MOV.');
  }
}

export function loadMomentImageElement(file: File | Blob): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error('Could not decode that image file. Try another PNG, JPEG, or WebP photo.'));
    };
    img.src = objectUrl;
  });
}

export type MomentPhotoAspect = 'original' | '9:16' | '4:5' | '1:1';

function computeCropBox(
  natW: number,
  natH: number,
  aspect: MomentPhotoAspect,
  zoom: number,
  offsetX: number,
  offsetY: number
): { sx: number; sy: number; sw: number; sh: number; outW: number; outH: number } {
  const targetRatio =
    aspect === '9:16'
      ? 9 / 16
      : aspect === '4:5'
        ? 4 / 5
        : aspect === '1:1'
          ? 1
          : natW / natH;

  let baseSw = natW;
  let baseSh = natH;
  if (natW / natH > targetRatio) {
    baseSh = natH;
    baseSw = Math.min(natW, natH * targetRatio);
  } else {
    baseSw = natW;
    baseSh = Math.min(natH, natW / targetRatio);
  }

  const clampedZoom = Math.min(3, Math.max(1, zoom));
  const sw = Math.max(1, baseSw / clampedZoom);
  const sh = Math.max(1, baseSh / clampedZoom);

  const maxShiftX = Math.max(0, natW - sw);
  const maxShiftY = Math.max(0, natH - sh);
  const normX = Math.min(1, Math.max(-1, offsetX));
  const normY = Math.min(1, Math.max(-1, offsetY));

  const sx = Math.min(maxShiftX, Math.max(0, maxShiftX / 2 + (normX * maxShiftX) / 2));
  const sy = Math.min(maxShiftY, Math.max(0, maxShiftY / 2 + (normY * maxShiftY) / 2));

  const maxDim = 1080;
  const scale = Math.min(1, maxDim / Math.max(sw, sh));
  const outW = Math.max(1, Math.round(sw * scale));
  const outH = Math.max(1, Math.round(sh * scale));

  return { sx, sy, sw, sh, outW, outH };
}

function canvasToBlob(canvas: HTMLCanvasElement, mimeType: string, quality: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) resolve(blob);
        else reject(new Error('Browser failed to export cropped photo.'));
      },
      mimeType,
      quality
    );
  });
}

export async function renderCroppedMomentPhoto(params: {
  file: File;
  aspect: MomentPhotoAspect;
  zoom: number;
  offsetX: number;
  offsetY: number;
}): Promise<{
  blob: Blob;
  previewDataUrl: string;
  thumbnailDataUrl: string;
  width: number;
  height: number;
  mimeType: 'image/webp' | 'image/jpeg';
}> {
  const normalizedMime = params.file.type.toLowerCase();
  if (!ALLOWED_IMAGE_MIME.has(normalizedMime)) {
    throw new Error('Select a PNG, JPEG, WebP, or GIF image file.');
  }
  if (params.file.size > MAX_MOMENT_STARTER_IMAGE_BYTES && !USE_CLOUD_STORAGE) {
    throw new Error('Photo files must be 12 MB or smaller.');
  }
  await verifyMomentImageMagicBytes(params.file);

  const img = await loadMomentImageElement(params.file);
  const natW = img.naturalWidth || img.width;
  const natH = img.naturalHeight || img.height;
  const box = computeCropBox(natW, natH, params.aspect, params.zoom, params.offsetX, params.offsetY);

  const canvas = document.createElement('canvas');
  canvas.width = box.outW;
  canvas.height = box.outH;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Browser canvas is unavailable.');

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, box.sx, box.sy, box.sw, box.sh, 0, 0, box.outW, box.outH);

  // Generate bounded thumbnail (<= 48 KB)
  const thumbScale = Math.min(1, 240 / Math.max(box.outW, box.outH));
  const thumbCanvas = document.createElement('canvas');
  thumbCanvas.width = Math.max(1, Math.round(box.outW * thumbScale));
  thumbCanvas.height = Math.max(1, Math.round(box.outH * thumbScale));
  const tctx = thumbCanvas.getContext('2d');
  let thumbnailDataUrl = '';
  if (tctx) {
    tctx.drawImage(canvas, 0, 0, thumbCanvas.width, thumbCanvas.height);
    const candidateThumb = thumbCanvas.toDataURL('image/webp', 0.65);
    thumbnailDataUrl =
      candidateThumb.length <= MAX_THUMBNAIL_DATA_URL_LEN
        ? candidateThumb
        : thumbCanvas.toDataURL('image/jpeg', 0.52).slice(0, MAX_THUMBNAIL_DATA_URL_LEN);
  }

  // Export compressed preview/upload blob respecting Starter Tier or Storage limits
  const mimeOut: 'image/webp' | 'image/jpeg' = 'image/webp';
  if (USE_CLOUD_STORAGE) {
    const previewDataUrl = canvas.toDataURL(mimeOut, 0.85);
    const blob = await canvasToBlob(canvas, mimeOut, 0.88);
    return {
      blob,
      previewDataUrl,
      thumbnailDataUrl,
      width: box.outW,
      height: box.outH,
      mimeType: mimeOut,
    };
  }

  const qualities = [0.82, 0.72, 0.62, 0.52];
  for (const q of qualities) {
    const previewDataUrl = canvas.toDataURL(mimeOut, q);
    if (previewDataUrl.length <= MAX_INLINE_IMAGE_DATA_URL_LEN) {
      const blob = await canvasToBlob(canvas, mimeOut, q);
      return {
        blob,
        previewDataUrl,
        thumbnailDataUrl,
        width: box.outW,
        height: box.outH,
        mimeType: mimeOut,
      };
    }
  }

  // Fallback tighter resize
  const compactCanvas = document.createElement('canvas');
  const compactScale = Math.min(1, 720 / Math.max(box.outW, box.outH));
  compactCanvas.width = Math.max(1, Math.round(box.outW * compactScale));
  compactCanvas.height = Math.max(1, Math.round(box.outH * compactScale));
  const cctx = compactCanvas.getContext('2d');
  if (cctx) {
    cctx.drawImage(canvas, 0, 0, compactCanvas.width, compactCanvas.height);
    const previewDataUrl = compactCanvas.toDataURL('image/jpeg', 0.64);
    if (previewDataUrl.length <= MAX_INLINE_IMAGE_DATA_URL_LEN) {
      const blob = await canvasToBlob(compactCanvas, 'image/jpeg', 0.64);
      return {
        blob,
        previewDataUrl,
        thumbnailDataUrl,
        width: compactCanvas.width,
        height: compactCanvas.height,
        mimeType: 'image/jpeg',
      };
    }
  }

  throw new Error('Could not compress that photo to fit. Try a slightly smaller image.');
}

export async function extractMomentVideoMeta(file: File): Promise<{
  durationMs: number;
  width: number;
  height: number;
  thumbnailDataUrl: string;
}> {
  const mime = file.type.split(';')[0].trim().toLowerCase();
  if (!ALLOWED_VIDEO_MIME.has(mime)) {
    throw new Error('Select an MP4, WebM, or MOV video file.');
  }
  if (USE_CLOUD_STORAGE) {
    if (file.size > MAX_MOMENT_STORAGE_BYTES) {
      throw new Error('Video Moments must be 25 MB or smaller.');
    }
  } else if (file.size > MAX_MOMENT_STARTER_VIDEO_BYTES) {
    throw new Error(
      'Video Moments can be up to 3.0 MB. Please choose a shorter or smaller clip.'
    );
  }
  await verifyMomentVideoMagicBytes(file);

  return await new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const video = document.createElement('video');
    video.preload = 'metadata';
    video.muted = true;
    video.playsInline = true;

    const cleanup = () => {
      URL.revokeObjectURL(objectUrl);
    };

    const fail = () => {
      cleanup();
      reject(new Error('Could not decode that video file. Try MP4 (H.264) or WebM.'));
    };

    video.onerror = fail;
    video.onloadedmetadata = () => {
      const durationMs = Math.max(0, Math.round((video.duration || 0) * 1000));
      const width = video.videoWidth || 720;
      const height = video.videoHeight || 1280;
      if (durationMs > 120_000) {
        cleanup();
        reject(new Error('Video Moments must be 2 minutes (120 seconds) or shorter.'));
        return;
      }

      const seekTarget = video.duration > 0.5 ? Math.min(0.4, video.duration / 3) : 0;
      const captureFrame = () => {
        try {
          const scale = Math.min(1, 280 / Math.max(width, height));
          const canvas = document.createElement('canvas');
          canvas.width = Math.max(1, Math.round(width * scale));
          canvas.height = Math.max(1, Math.round(height * scale));
          const ctx = canvas.getContext('2d');
          let thumbnailDataUrl = '';
          if (ctx) {
            ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
            const webp = canvas.toDataURL('image/webp', 0.62);
            thumbnailDataUrl =
              webp.length <= MAX_THUMBNAIL_DATA_URL_LEN
                ? webp
                : canvas.toDataURL('image/jpeg', 0.52).slice(0, MAX_THUMBNAIL_DATA_URL_LEN);
          }
          cleanup();
          resolve({ durationMs, width, height, thumbnailDataUrl });
        } catch {
          cleanup();
          resolve({ durationMs, width, height, thumbnailDataUrl: '' });
        }
      };

      video.onseeked = captureFrame;
      try {
        video.currentTime = seekTarget;
      } catch {
        captureFrame();
      }
    };

    video.src = objectUrl;
  });
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') resolve(reader.result);
      else reject(new Error('Failed to encode temporary Moment media.'));
    };
    reader.onerror = () => reject(new Error('Failed to read media file.'));
    reader.readAsDataURL(blob);
  });
}

function cleanFileExtension(mimeType: string): string {
  if (mimeType.includes('webp')) return 'webp';
  if (mimeType.includes('png')) return 'png';
  if (mimeType.includes('gif')) return 'gif';
  if (mimeType.includes('webm')) return 'webm';
  if (mimeType.includes('quicktime')) return 'mov';
  if (mimeType.includes('mp4')) return 'mp4';
  return 'jpg';
}

export interface UploadedMomentMediaResult {
  mediaStorageMode: MomentMediaStorageMode;
  mediaPath: string;
  thumbnailPath: string;
  mediaMimeType: string;
  mediaSizeBytes: number;
  chunkCount: number;
}

export async function rollbackTemporaryMomentMedia(params: {
  momentId: string;
  mediaStorageMode: MomentMediaStorageMode;
  mediaPath: string;
  chunkCount: number;
}): Promise<void> {
  const { momentId, mediaStorageMode, mediaPath, chunkCount } = params;
  if (mediaStorageMode === 'firebase_storage' && mediaPath.startsWith('moment-media/')) {
    await deleteObject(ref(storage, mediaPath)).catch(() => null);
  }
  if (mediaStorageMode !== 'none') {
    const batch = writeBatch(db);
    for (let i = 0; i < chunkCount; i++) {
      batch.delete(doc(db, 'momentMedia', momentId, 'chunks', `chunk_${i}`));
    }
    batch.delete(doc(db, 'momentMedia', momentId));
    await batch.commit().catch(() => null);
    // Fallback individual delete in case partial write had no parent doc
    await deleteDoc(doc(db, 'momentMedia', momentId)).catch(() => null);
  }
}

export const MAX_MOMENT_AUDIO_DATA_URL_LEN = 420_000;
const MAX_COMBINED_MEDIA_AND_AUDIO_LEN = 880_000;

export async function uploadTemporaryMomentAudioOnly(params: {
  momentId: string;
  ownerUid: string;
  audioDataUrl: string;
  audioMimeType: string;
  audioSizeBytes: number;
  signal?: AbortSignal;
}): Promise<UploadedMomentMediaResult> {
  const { momentId, ownerUid, audioDataUrl, audioMimeType, audioSizeBytes, signal } = params;
  checkAborted(signal);
  if (audioDataUrl.length > MAX_MOMENT_AUDIO_DATA_URL_LEN) {
    throw new Error('Audio clip is too large. Please keep it under 300 KB (about 30 seconds).');
  }
  const normalizedMime = audioMimeType.split(';')[0].trim().toLowerCase() || 'audio/webm';
  const expiresAtDate = new Date(Date.now() + 24 * 60 * 60 * 1000);
  const expiresTimestamp = Timestamp.fromDate(expiresAtDate);

  try {
    await setDoc(doc(db, 'momentMedia', momentId), {
      id: momentId,
      momentId,
      ownerUid,
      mediaStorageMode: 'temp_firestore',
      mediaPath: `momentMedia/${momentId}`,
      thumbnailPath: '',
      thumbnailDataUrl: '',
      audioDataUrl,
      mimeType: normalizedMime,
      sizeBytes: audioSizeBytes,
      chunkCount: 0,
      expiresAt: expiresTimestamp,
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `momentMedia/${momentId}`);
  }

  return {
    mediaStorageMode: 'temp_firestore',
    mediaPath: `momentMedia/${momentId}`,
    thumbnailPath: '',
    mediaMimeType: normalizedMime,
    mediaSizeBytes: audioSizeBytes,
    chunkCount: 0,
  };
}

export async function uploadTemporaryMomentMedia(params: {
  momentId: string;
  ownerUid: string;
  kind: 'photo' | 'video';
  file: File | Blob;
  mimeType: string;
  thumbnailDataUrl: string;
  audioDataUrl?: string;
  onProgress?: (percent: number) => void;
  signal?: AbortSignal;
}): Promise<UploadedMomentMediaResult> {
  const { momentId, ownerUid, kind, file, mimeType, thumbnailDataUrl, audioDataUrl, onProgress, signal } = params;
  checkAborted(signal);
  onProgress?.(8);

  const normalizedMime = mimeType.split(';')[0].trim().toLowerCase();
  const ext = cleanFileExtension(normalizedMime);
  const expiresAtDate = new Date(Date.now() + 24 * 60 * 60 * 1000);
  const expiresTimestamp = Timestamp.fromDate(expiresAtDate);
  const safeAudioDataUrl =
    audioDataUrl && audioDataUrl.length <= MAX_MOMENT_AUDIO_DATA_URL_LEN ? audioDataUrl : '';

  if (audioDataUrl && !safeAudioDataUrl) {
    throw new Error('Audio clip is too large. Please keep it under 300 KB (about 30 seconds).');
  }

  if (USE_CLOUD_STORAGE) {
    if (file.size > MAX_MOMENT_STORAGE_BYTES) {
      throw new Error('Moment media must be 25 MB or smaller.');
    }

    const storagePath = `moment-media/${ownerUid}/${momentId}/media.${ext}`;
    const storageRef = ref(storage, storagePath);
    const task = uploadBytesResumable(storageRef, file, {
      contentType: normalizedMime,
      cacheControl: 'private,max-age=3600',
    });

    const downloadUrl = await new Promise<string>((resolve, reject) => {
      const onAbort = () => {
        task.cancel();
        reject(makeMomentAbortError());
      };
      if (signal) {
        if (signal.aborted) {
          task.cancel();
          reject(makeMomentAbortError());
          return;
        }
        signal.addEventListener('abort', onAbort, { once: true });
      }

      task.on(
        'state_changed',
        (snap) => {
          const pct = snap.totalBytes
            ? Math.min(90, Math.max(12, Math.round((snap.bytesTransferred / snap.totalBytes) * 85)))
            : 35;
          onProgress?.(pct);
        },
        (err) => {
          signal?.removeEventListener('abort', onAbort);
          if ((err as { code?: string }).code === 'storage/canceled') {
            reject(makeMomentAbortError());
          } else {
            reject(new Error('Moment media upload failed. Check your connection and try again.'));
          }
        },
        () => {
          signal?.removeEventListener('abort', onAbort);
          void getDownloadURL(task.snapshot.ref).then(resolve, () =>
            reject(new Error('Upload finished, but retrieving the Moment URL failed.'))
          );
        }
      );
    });

    checkAborted(signal);
    try {
      const payload: Record<string, unknown> = {
        id: momentId,
        momentId,
        ownerUid,
        mediaStorageMode: 'firebase_storage',
        mediaPath: storagePath,
        thumbnailPath: '',
        storageDownloadUrl: downloadUrl,
        thumbnailDataUrl: thumbnailDataUrl.slice(0, MAX_THUMBNAIL_DATA_URL_LEN),
        mimeType: normalizedMime,
        sizeBytes: file.size,
        chunkCount: 0,
        expiresAt: expiresTimestamp,
        createdAt: serverTimestamp(),
      };
      if (safeAudioDataUrl) {
        payload.audioDataUrl = safeAudioDataUrl;
      }
      await setDoc(doc(db, 'momentMedia', momentId), payload);
    } catch (err) {
      await deleteObject(storageRef).catch(() => null);
      handleFirestoreError(err, OperationType.CREATE, `momentMedia/${momentId}`);
    }

    onProgress?.(100);
    return {
      mediaStorageMode: 'firebase_storage',
      mediaPath: storagePath,
      thumbnailPath: '',
      mediaMimeType: normalizedMime,
      mediaSizeBytes: file.size,
      chunkCount: 0,
    };
  }

  // Starter Tier isolated temporary Firestore storage (momentMedia + chunks)
  const dataUrl = await blobToDataUrl(file);
  checkAborted(signal);

  if (kind === 'photo' && dataUrl.length <= MAX_INLINE_IMAGE_DATA_URL_LEN) {
    if (safeAudioDataUrl && dataUrl.length + safeAudioDataUrl.length > MAX_COMBINED_MEDIA_AND_AUDIO_LEN) {
      throw new Error(
        'This photo and audio clip together are too large. Try a shorter voice clip or tighter crop.'
      );
    }
    onProgress?.(60);
    try {
      const payload: Record<string, unknown> = {
        id: momentId,
        momentId,
        ownerUid,
        mediaStorageMode: 'temp_firestore',
        mediaPath: `momentMedia/${momentId}`,
        thumbnailPath: '',
        thumbnailDataUrl: thumbnailDataUrl.slice(0, MAX_THUMBNAIL_DATA_URL_LEN),
        inlineMediaDataUrl: dataUrl,
        mimeType: normalizedMime,
        sizeBytes: file.size,
        chunkCount: 0,
        expiresAt: expiresTimestamp,
        createdAt: serverTimestamp(),
      };
      if (safeAudioDataUrl) {
        payload.audioDataUrl = safeAudioDataUrl;
      }
      await setDoc(doc(db, 'momentMedia', momentId), payload);
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `momentMedia/${momentId}`);
    }
    onProgress?.(100);
    return {
      mediaStorageMode: 'temp_firestore',
      mediaPath: `momentMedia/${momentId}`,
      thumbnailPath: '',
      mediaMimeType: normalizedMime,
      mediaSizeBytes: file.size,
      chunkCount: 0,
    };
  }

  // Chunked temporary binary storage for videos (up to 3 MB -> <= 8 chunks of 520k base64 chars)
  const commaIdx = dataUrl.indexOf(',');
  const base64Body = commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : '';
  if (!base64Body) {
    throw new Error('Failed to encode temporary Moment video.');
  }

  const slices: string[] = [];
  for (let offset = 0; offset < base64Body.length; offset += CHUNK_BASE64_SLICE_LEN) {
    slices.push(base64Body.slice(offset, offset + CHUNK_BASE64_SLICE_LEN));
  }
  if (slices.length === 0 || slices.length > MAX_CHUNKS) {
    throw new Error('This video is too large to upload (maximum 3 MB).');
  }

  onProgress?.(24);
  try {
    await setDoc(doc(db, 'momentMedia', momentId), {
      id: momentId,
      momentId,
      ownerUid,
      mediaStorageMode: 'temp_firestore',
      mediaPath: `momentMedia/${momentId}`,
      thumbnailPath: '',
      thumbnailDataUrl: thumbnailDataUrl.slice(0, MAX_THUMBNAIL_DATA_URL_LEN),
      mimeType: normalizedMime,
      sizeBytes: file.size,
      chunkCount: slices.length,
      expiresAt: expiresTimestamp,
      createdAt: serverTimestamp(),
    });

    for (let i = 0; i < slices.length; i++) {
      if (signal?.aborted) {
        await rollbackTemporaryMomentMedia({
          momentId,
          mediaStorageMode: 'temp_firestore',
          mediaPath: `momentMedia/${momentId}`,
          chunkCount: i,
        });
        throw makeMomentAbortError();
      }

      const chunkId = `chunk_${i}`;
      await setDoc(doc(db, 'momentMedia', momentId, 'chunks', chunkId), {
        id: chunkId,
        momentId,
        ownerUid,
        index: i,
        dataBase64: slices[i],
        expiresAt: expiresTimestamp,
      });

      const pct = Math.min(96, Math.round(28 + ((i + 1) / slices.length) * 68));
      onProgress?.(pct);
    }
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') throw err;
    await rollbackTemporaryMomentMedia({
      momentId,
      mediaStorageMode: 'temp_firestore',
      mediaPath: `momentMedia/${momentId}`,
      chunkCount: slices.length,
    });
    handleFirestoreError(err, OperationType.CREATE, `momentMedia/${momentId}`);
  }

  onProgress?.(100);
  return {
    mediaStorageMode: 'temp_firestore',
    mediaPath: `momentMedia/${momentId}`,
    thumbnailPath: '',
    mediaMimeType: normalizedMime,
    mediaSizeBytes: file.size,
    chunkCount: slices.length,
  };
}
