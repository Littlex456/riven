import { deleteObject, getDownloadURL, ref, uploadBytesResumable } from 'firebase/storage';
import { storage } from '../lib/firebase/client';

export type ProfileMediaKind = 'avatar' | 'cover';

export interface ProfileMediaUploadResult {
  url: string;
  storagePath: string;
  mode: 'firebase_storage' | 'inline_fallback';
}

const USE_CLOUD_STORAGE = import.meta.env.VITE_ENABLE_FIREBASE_STORAGE === 'true';
const MAX_AVATAR_BYTES = 5 * 1024 * 1024;
const MAX_COVER_BYTES = 8 * 1024 * 1024;
const MAX_INLINE_DATA_URL_LENGTH = 33_500;

const ALLOWED_IMAGE_MIME = new Set([
  'image/png',
  'image/jpeg',
  'image/jpg',
  'image/webp',
  'image/gif',
]);

export function isFirebaseStorageEnabled(): boolean {
  return USE_CLOUD_STORAGE;
}

function makeAbortError(): Error {
  const err = new Error('Upload cancelled.');
  err.name = 'AbortError';
  return err;
}

function checkAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw makeAbortError();
  }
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

async function verifyImageMagicBytes(file: File): Promise<void> {
  const b = await readMagicHeader(file);
  if (b.length === 0) {
    throw new Error('Cannot upload an empty image file.');
  }
  if (
    (b[0] === 0x4d && b[1] === 0x5a) ||
    (b[0] === 0x7f && b[1] === 0x45 && b[2] === 0x4c && b[3] === 0x46)
  ) {
    throw new Error('Executable files are not allowed.');
  }
  const isPng = b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47;
  const isJpeg = b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff;
  const isGif = matchesAscii(b, 0, 'GIF87a') || matchesAscii(b, 0, 'GIF89a');
  const isWebp = matchesAscii(b, 0, 'RIFF') && matchesAscii(b, 8, 'WEBP');
  if (!isPng && !isJpeg && !isGif && !isWebp) {
    throw new Error('File contents do not match a valid PNG, JPEG, WebP, or GIF image.');
  }
}

function loadImageFromFile(file: File): Promise<HTMLImageElement> {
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

function renderResizedDataUrl(
  img: HTMLImageElement,
  targetMaxW: number,
  targetMaxH: number,
  mimeType: 'image/webp' | 'image/jpeg',
  quality: number
): string {
  const natW = img.naturalWidth || img.width;
  const natH = img.naturalHeight || img.height;
  if (!natW || !natH) {
    throw new Error('Selected image has invalid dimensions.');
  }

  const scale = Math.min(1, targetMaxW / natW, targetMaxH / natH);
  const width = Math.max(1, Math.round(natW * scale));
  const height = Math.max(1, Math.round(natH * scale));

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Browser canvas is unavailable.');
  }

  if (mimeType === 'image/jpeg') {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, width, height);
  }
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, 0, 0, width, height);

  return canvas.toDataURL(mimeType, quality);
}

function makeMediaFilename(file: File): string {
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  const extMatch = /\.([a-zA-Z0-9]+)$/.exec(file.name);
  const ext = extMatch ? extMatch[1].toLowerCase().slice(0, 8) : 'webp';
  return `${hex}.${ext}`;
}

export async function uploadProfileMediaFile(params: {
  uid: string;
  kind: ProfileMediaKind;
  file: File;
  onProgress?: (percent: number) => void;
  signal?: AbortSignal;
}): Promise<ProfileMediaUploadResult> {
  const { uid, kind, file, onProgress, signal } = params;
  checkAborted(signal);

  const normalizedMime = file.type.toLowerCase();
  if (!normalizedMime || !ALLOWED_IMAGE_MIME.has(normalizedMime)) {
    throw new Error('Select a PNG, JPEG, WebP, or GIF image file.');
  }

  const maxBytes = kind === 'avatar' ? MAX_AVATAR_BYTES : MAX_COVER_BYTES;
  if (file.size > maxBytes) {
    throw new Error(
      kind === 'avatar'
        ? 'Profile photo must be 5 MB or smaller.'
        : 'Cover banner must be 8 MB or smaller.'
    );
  }

  onProgress?.(10);
  await verifyImageMagicBytes(file);
  checkAborted(signal);

  if (USE_CLOUD_STORAGE) {
    const folder = kind === 'avatar' ? 'avatars' : 'covers';
    const fileName = makeMediaFilename(file);
    const storagePath = `${folder}/${uid}/${fileName}`;
    const storageRef = ref(storage, storagePath);

    return await new Promise<ProfileMediaUploadResult>((resolve, reject) => {
      const task = uploadBytesResumable(storageRef, file, {
        contentType: normalizedMime === 'image/jpg' ? 'image/jpeg' : normalizedMime,
        cacheControl: 'public,max-age=86400',
      });

      const onAbort = () => {
        task.cancel();
        reject(makeAbortError());
      };

      if (signal) {
        if (signal.aborted) {
          task.cancel();
          reject(makeAbortError());
          return;
        }
        signal.addEventListener('abort', onAbort, { once: true });
      }

      task.on(
        'state_changed',
        (snapshot) => {
          const pct = snapshot.totalBytes
            ? Math.min(95, Math.max(15, Math.round((snapshot.bytesTransferred / snapshot.totalBytes) * 90)))
            : 40;
          onProgress?.(pct);
        },
        (err) => {
          signal?.removeEventListener('abort', onAbort);
          if ((err as { code?: string }).code === 'storage/canceled') {
            reject(makeAbortError());
          } else {
            reject(new Error('Cloud Storage upload failed. Check your connection and try again.'));
          }
        },
        () => {
          signal?.removeEventListener('abort', onAbort);
          void getDownloadURL(task.snapshot.ref)
            .then((url) => {
              onProgress?.(100);
              resolve({ url, storagePath, mode: 'firebase_storage' });
            })
            .catch(() => {
              reject(new Error('Upload finished, but retrieving the image URL failed.'));
            });
        }
      );
    });
  }

  // Starter Tier safe inline fallback (compressed bounded WebP/JPEG data URL)
  onProgress?.(30);
  const img = await loadImageFromFile(file);
  checkAborted(signal);
  onProgress?.(60);

  const attempts =
    kind === 'avatar'
      ? [
          { w: 192, h: 192, mimeType: 'image/webp' as const, quality: 0.82 },
          { w: 160, h: 160, mimeType: 'image/webp' as const, quality: 0.74 },
          { w: 128, h: 128, mimeType: 'image/webp' as const, quality: 0.66 },
          { w: 160, h: 160, mimeType: 'image/jpeg' as const, quality: 0.8 },
          { w: 128, h: 128, mimeType: 'image/jpeg' as const, quality: 0.72 },
          { w: 96, h: 96, mimeType: 'image/jpeg' as const, quality: 0.62 },
        ]
      : [
          { w: 680, h: 240, mimeType: 'image/webp' as const, quality: 0.78 },
          { w: 600, h: 210, mimeType: 'image/webp' as const, quality: 0.7 },
          { w: 520, h: 180, mimeType: 'image/webp' as const, quality: 0.62 },
          { w: 480, h: 170, mimeType: 'image/jpeg' as const, quality: 0.68 },
          { w: 400, h: 140, mimeType: 'image/jpeg' as const, quality: 0.58 },
        ];

  for (const attempt of attempts) {
    checkAborted(signal);
    const dataUrl = renderResizedDataUrl(img, attempt.w, attempt.h, attempt.mimeType, attempt.quality);
    if (
      /^data:image\/(webp|jpeg|png);base64,[A-Za-z0-9+/=]+$/.test(dataUrl) &&
      dataUrl.length <= MAX_INLINE_DATA_URL_LENGTH
    ) {
      onProgress?.(100);
      return {
        url: dataUrl,
        storagePath: '',
        mode: 'inline_fallback',
      };
    }
  }

  throw new Error('Unable to compress that image enough for your profile. Try a smaller photo.');
}

export async function deleteProfileMediaObject(storagePath: string | undefined): Promise<void> {
  if (!USE_CLOUD_STORAGE || !storagePath) return;
  if (!storagePath.startsWith('avatars/') && !storagePath.startsWith('covers/')) return;
  try {
    await deleteObject(ref(storage, storagePath));
  } catch {
    // Non-blocking cleanup if file already removed
  }
}
