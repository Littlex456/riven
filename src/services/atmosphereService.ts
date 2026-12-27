import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  onSnapshot,
  setDoc,
  type Unsubscribe,
} from 'firebase/firestore';
import {
  deleteObject,
  getDownloadURL,
  ref,
  uploadBytesResumable,
} from 'firebase/storage';
import {
  DEFAULT_ATMOSPHERE_CONFIG,
  sanitizeAtmosphereConfig,
} from '../constants/atmospheres';
import { apiRequest } from '../lib/api/client';
import { db, storage } from '../lib/firebase/client';
import type {
  AtmosphereStoreDoc,
  ChatAtmosphereConfig,
  SavedAtmospherePreset,
  SharedAtmosphereRecord,
  UploadedAtmosphereBg,
} from '../types/atmosphere';

const ALLOWED_BG_MIMES = new Set(['image/png', 'image/jpeg', 'image/webp']);
const MAX_BG_BYTES = 5 * 1024 * 1024; // 5 MB

export interface UserAtmosphereSnapshot {
  defaultConfig: ChatAtmosphereConfig;
  conversations: Record<string, ChatAtmosphereConfig>;
  savedPresets: SavedAtmospherePreset[];
  uploadedBackgrounds: UploadedAtmosphereBg[];
  globalPrefs: {
    reduceAnimations: boolean;
    muteAllSounds: boolean;
  };
}

export const EMPTY_ATMOSPHERE_SNAPSHOT: UserAtmosphereSnapshot = {
  defaultConfig: DEFAULT_ATMOSPHERE_CONFIG,
  conversations: {},
  savedPresets: [],
  uploadedBackgrounds: [],
  globalPrefs: {
    reduceAnimations: false,
    muteAllSounds: false,
  },
};

function cacheKey(uid: string): string {
  return `riven.atmospheres.v1.${uid}`;
}

export function readLocalAtmosphereCache(uid: string): UserAtmosphereSnapshot {
  if (typeof window === 'undefined' || !uid) return EMPTY_ATMOSPHERE_SNAPSHOT;
  try {
    const raw = window.localStorage.getItem(cacheKey(uid));
    if (!raw) return EMPTY_ATMOSPHERE_SNAPSHOT;
    const parsed = JSON.parse(raw) as Partial<UserAtmosphereSnapshot>;
    const conversations: Record<string, ChatAtmosphereConfig> = {};
    if (parsed.conversations && typeof parsed.conversations === 'object') {
      for (const [cid, cfg] of Object.entries(parsed.conversations)) {
        conversations[cid] = sanitizeAtmosphereConfig(cfg);
      }
    }
    return {
      defaultConfig: sanitizeAtmosphereConfig(parsed.defaultConfig),
      conversations,
      savedPresets: Array.isArray(parsed.savedPresets)
        ? parsed.savedPresets
            .filter((p) => p && typeof p.id === 'string' && typeof p.name === 'string')
            .map((p) => ({
              id: p.id,
              name: p.name.slice(0, 48),
              config: sanitizeAtmosphereConfig(p.config),
              createdAt: typeof p.createdAt === 'number' ? p.createdAt : Date.now(),
            }))
        : [],
      uploadedBackgrounds: Array.isArray(parsed.uploadedBackgrounds)
        ? parsed.uploadedBackgrounds.filter(
            (b) => b && typeof b.id === 'string' && typeof b.downloadUrl === 'string'
          )
        : [],
      globalPrefs: {
        reduceAnimations: Boolean(parsed.globalPrefs?.reduceAnimations),
        muteAllSounds: Boolean(parsed.globalPrefs?.muteAllSounds),
      },
    };
  } catch {
    return EMPTY_ATMOSPHERE_SNAPSHOT;
  }
}

function writeLocalAtmosphereCache(uid: string, snapshot: UserAtmosphereSnapshot): void {
  if (typeof window === 'undefined' || !uid) return;
  try {
    window.localStorage.setItem(cacheKey(uid), JSON.stringify(snapshot));
  } catch {
    // Ignore storage quota issues
  }
}

function itemsCol(uid: string) {
  return collection(db, 'userAtmospheres', uid, 'items');
}

function itemDoc(uid: string, id: string) {
  return doc(db, 'userAtmospheres', uid, 'items', id);
}

/**
 * Real-time cross-device sync for a single user's atmosphere settings.
 * Strictly keyed by `uid` so switching accounts never leaks settings or backgrounds.
 */
export function subscribeUserAtmospheres(
  uid: string,
  onUpdate: (snapshot: UserAtmosphereSnapshot) => void
): Unsubscribe {
  if (!uid) {
    onUpdate(EMPTY_ATMOSPHERE_SNAPSHOT);
    return () => undefined;
  }

  // Emit per-account offline cache immediately
  const cached = readLocalAtmosphereCache(uid);
  onUpdate(cached);

  return onSnapshot(
    itemsCol(uid),
    (snap) => {
      const next: UserAtmosphereSnapshot = {
        defaultConfig: DEFAULT_ATMOSPHERE_CONFIG,
        conversations: {},
        savedPresets: [],
        uploadedBackgrounds: [],
        globalPrefs: { reduceAnimations: false, muteAllSounds: false },
      };

      snap.forEach((docSnap) => {
        const data = docSnap.data() as AtmosphereStoreDoc;
        if (!data || typeof data !== 'object') return;
        if (data.kind === 'default' && data.config) {
          next.defaultConfig = sanitizeAtmosphereConfig(data.config);
        } else if (data.kind === 'conversation' && data.conversationId && data.config) {
          next.conversations[data.conversationId] = sanitizeAtmosphereConfig(data.config);
        } else if (data.kind === 'preset' && data.id && data.name && data.config) {
          next.savedPresets.push({
            id: data.id,
            name: data.name,
            config: sanitizeAtmosphereConfig(data.config),
            createdAt: data.updatedAt || Date.now(),
          });
        } else if (data.kind === 'background' && data.background) {
          next.uploadedBackgrounds.push(data.background);
        } else if (data.kind === 'prefs' && data.globalPrefs) {
          next.globalPrefs = {
            reduceAnimations: Boolean(data.globalPrefs.reduceAnimations),
            muteAllSounds: Boolean(data.globalPrefs.muteAllSounds),
          };
        }
      });

      next.savedPresets.sort((a, b) => b.createdAt - a.createdAt);
      next.uploadedBackgrounds.sort((a, b) => b.createdAt - a.createdAt);
      writeLocalAtmosphereCache(uid, next);
      onUpdate(next);
    },
    () => {
      // Offline or restricted — keep serving per-account cached snapshot gracefully
      onUpdate(readLocalAtmosphereCache(uid));
    }
  );
}

export async function saveDefaultAtmosphere(
  uid: string,
  config: ChatAtmosphereConfig
): Promise<void> {
  const clean = sanitizeAtmosphereConfig({ ...config, updatedAt: Date.now() });
  const local = readLocalAtmosphereCache(uid);
  writeLocalAtmosphereCache(uid, { ...local, defaultConfig: clean });

  await setDoc(itemDoc(uid, 'default'), {
    kind: 'default',
    id: 'default',
    config: clean,
    updatedAt: clean.updatedAt,
  } satisfies AtmosphereStoreDoc);
}

export async function saveConversationAtmosphere(
  uid: string,
  conversationId: string,
  config: ChatAtmosphereConfig
): Promise<void> {
  const clean = sanitizeAtmosphereConfig({ ...config, updatedAt: Date.now() });
  const local = readLocalAtmosphereCache(uid);
  writeLocalAtmosphereCache(uid, {
    ...local,
    conversations: { ...local.conversations, [conversationId]: clean },
  });

  await setDoc(itemDoc(uid, `conv_${conversationId}`), {
    kind: 'conversation',
    id: `conv_${conversationId}`,
    conversationId,
    config: clean,
    updatedAt: clean.updatedAt,
  } satisfies AtmosphereStoreDoc);
}

export async function resetConversationAtmosphere(
  uid: string,
  conversationId: string
): Promise<void> {
  const local = readLocalAtmosphereCache(uid);
  const nextConvs = { ...local.conversations };
  delete nextConvs[conversationId];
  writeLocalAtmosphereCache(uid, { ...local, conversations: nextConvs });

  await deleteDoc(itemDoc(uid, `conv_${conversationId}`)).catch(() => undefined);
}

export async function saveAtmosphereGlobalPrefs(
  uid: string,
  prefs: { reduceAnimations: boolean; muteAllSounds: boolean }
): Promise<void> {
  const local = readLocalAtmosphereCache(uid);
  writeLocalAtmosphereCache(uid, { ...local, globalPrefs: prefs });

  await setDoc(itemDoc(uid, 'prefs'), {
    kind: 'prefs',
    id: 'prefs',
    globalPrefs: prefs,
    updatedAt: Date.now(),
  } satisfies AtmosphereStoreDoc);
}

export async function saveCustomAtmospherePreset(
  uid: string,
  name: string,
  config: ChatAtmosphereConfig
): Promise<SavedAtmospherePreset> {
  const id = `preset_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  const cleanName = name.trim().slice(0, 48) || 'Custom Atmosphere';
  const clean = sanitizeAtmosphereConfig({ ...config, presetId: id, updatedAt: Date.now() });
  const preset: SavedAtmospherePreset = {
    id,
    name: cleanName,
    config: clean,
    createdAt: clean.updatedAt,
  };

  const local = readLocalAtmosphereCache(uid);
  writeLocalAtmosphereCache(uid, {
    ...local,
    savedPresets: [preset, ...local.savedPresets],
  });

  await setDoc(itemDoc(uid, id), {
    kind: 'preset',
    id,
    name: cleanName,
    config: clean,
    updatedAt: clean.updatedAt,
  } satisfies AtmosphereStoreDoc);

  return preset;
}

export async function deleteCustomAtmospherePreset(
  uid: string,
  presetId: string
): Promise<void> {
  const local = readLocalAtmosphereCache(uid);
  writeLocalAtmosphereCache(uid, {
    ...local,
    savedPresets: local.savedPresets.filter((p) => p.id !== presetId),
  });
  await deleteDoc(itemDoc(uid, presetId)).catch(() => undefined);
}

export function validateBackgroundFile(file: File): string | null {
  if (!ALLOWED_BG_MIMES.has(file.type)) {
    return 'Please select a PNG, JPG, or WebP image.';
  }
  if (file.size > MAX_BG_BYTES) {
    return 'Background images must be 5 MB or smaller.';
  }
  return null;
}

export async function uploadCustomBackground(
  uid: string,
  file: File,
  onProgress?: (percent: number) => void
): Promise<UploadedAtmosphereBg> {
  const validationError = validateBackgroundFile(file);
  if (validationError) throw new Error(validationError);

  const ext =
    file.type === 'image/png' ? 'png' : file.type === 'image/webp' ? 'webp' : 'jpg';
  const bgId = `bg_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  const storagePath = `chat-backgrounds/${uid}/${bgId}.${ext}`;
  const storageRef = ref(storage, storagePath);

  const task = uploadBytesResumable(storageRef, file, {
    contentType: file.type,
    customMetadata: {
      ownerUid: uid,
      purpose: 'chat-atmosphere-background',
    },
  });

  const downloadUrl = await new Promise<string>((resolve, reject) => {
    task.on(
      'state_changed',
      (snapshot) => {
        const pct = snapshot.totalBytes > 0
          ? Math.round((snapshot.bytesTransferred / snapshot.totalBytes) * 100)
          : 0;
        onProgress?.(pct);
      },
      (err) => reject(err),
      () => {
        getDownloadURL(task.snapshot.ref).then(resolve).catch(reject);
      }
    );
  });

  const record: UploadedAtmosphereBg = {
    id: bgId,
    fileName: file.name.slice(0, 80),
    storagePath,
    downloadUrl,
    sizeBytes: file.size,
    createdAt: Date.now(),
  };

  const local = readLocalAtmosphereCache(uid);
  writeLocalAtmosphereCache(uid, {
    ...local,
    uploadedBackgrounds: [record, ...local.uploadedBackgrounds],
  });

  await setDoc(itemDoc(uid, bgId), {
    kind: 'background',
    id: bgId,
    background: record,
    updatedAt: record.createdAt,
  } satisfies AtmosphereStoreDoc);

  return record;
}

export async function deleteUploadedBackground(
  uid: string,
  bg: UploadedAtmosphereBg
): Promise<void> {
  const local = readLocalAtmosphereCache(uid);
  writeLocalAtmosphereCache(uid, {
    ...local,
    uploadedBackgrounds: local.uploadedBackgrounds.filter((b) => b.id !== bg.id),
  });

  await Promise.allSettled([
    deleteObject(ref(storage, bg.storagePath)),
    deleteDoc(itemDoc(uid, bg.id)),
  ]);
}

/**
 * Generates a safe shareable atmosphere ID with NO private images, UIDs, or tokens.
 */
export async function createSharedAtmosphere(
  uid: string,
  name: string,
  config: ChatAtmosphereConfig
): Promise<SharedAtmosphereRecord> {
  const sanitized = sanitizeAtmosphereConfig(config, { stripPrivateMedia: true });
  const { backgroundImageUrl: _img, backgroundStoragePath: _path, ...publicConfig } = sanitized;
  void _img;
  void _path;

  const shareId = `ATM-${Math.random().toString(36).slice(2, 6).toUpperCase()}-${Date.now().toString(36).slice(-4).toUpperCase()}`;
  const cleanName = name.trim().slice(0, 48) || 'Shared Atmosphere';
  const createdAt = Date.now();

  await setDoc(doc(db, 'sharedAtmospheres', shareId), {
    shareId,
    ownerUid: uid,
    name: cleanName,
    config: publicConfig,
    createdAt,
  });

  return {
    shareId,
    name: cleanName,
    config: publicConfig,
    createdAt,
  };
}

export async function fetchSharedAtmosphere(
  rawShareId: string
): Promise<SharedAtmosphereRecord | null> {
  const shareId = rawShareId.trim().toUpperCase();
  if (!/^ATM-[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(shareId)) {
    throw new Error('Enter a valid share code (for example, ATM-4K8P-9R2T).');
  }
  const snap = await getDoc(doc(db, 'sharedAtmospheres', shareId));
  if (!snap.exists()) return null;
  const data = snap.data() as {
    shareId?: string;
    name?: string;
    config?: Partial<ChatAtmosphereConfig>;
    createdAt?: number;
  };
  const sanitized = sanitizeAtmosphereConfig(data.config, { stripPrivateMedia: true });
  const { backgroundImageUrl: _img, backgroundStoragePath: _path, ...publicConfig } = sanitized;
  void _img;
  void _path;

  return {
    shareId: data.shareId || shareId,
    name: typeof data.name === 'string' ? data.name.slice(0, 48) : 'Shared Atmosphere',
    config: publicConfig,
    createdAt: typeof data.createdAt === 'number' ? data.createdAt : Date.now(),
  };
}

export async function revokeSharedAtmosphere(shareId: string): Promise<void> {
  await deleteDoc(doc(db, 'sharedAtmospheres', shareId));
}

export async function fetchGroupSharedAtmosphere(
  conversationId: string
): Promise<ChatAtmosphereConfig | null> {
  try {
    const res = await apiRequest<{ config: Partial<ChatAtmosphereConfig> | null }>(
      `/api/atmospheres/group-default?conversationId=${encodeURIComponent(conversationId)}`
    );
    return res.config ? sanitizeAtmosphereConfig(res.config, { stripPrivateMedia: true }) : null;
  } catch {
    return null;
  }
}

export async function saveGroupSharedAtmosphere(
  conversationId: string,
  config: ChatAtmosphereConfig | null
): Promise<ChatAtmosphereConfig | null> {
  const payload = config
    ? sanitizeAtmosphereConfig(config, { stripPrivateMedia: true })
    : null;
  const res = await apiRequest<{ config: Partial<ChatAtmosphereConfig> | null }>(
    '/api/atmospheres/group-default',
    {
      method: 'POST',
      body: JSON.stringify({ conversationId, config: payload }),
    }
  );
  return res.config ? sanitizeAtmosphereConfig(res.config, { stripPrivateMedia: true }) : null;
}

export function resolveEffectiveAtmosphere(
  snapshot: UserAtmosphereSnapshot,
  conversationId: string,
  groupSharedConfig?: ChatAtmosphereConfig | null
): ChatAtmosphereConfig {
  // Priority: Personal conversation override -> Group admin shared default -> User global default -> RIVEN classic
  if (snapshot.conversations[conversationId]) {
    return snapshot.conversations[conversationId];
  }
  if (groupSharedConfig) {
    return groupSharedConfig;
  }
  return snapshot.defaultConfig ?? DEFAULT_ATMOSPHERE_CONFIG;
}
