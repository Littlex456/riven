import type { MessageReplyPreview } from '../../types/domain';

const DB_NAME = 'riven_offline_v1';
const DB_VERSION = 1;

export const OFFLINE_MEDIA_MAX_BYTES = 50 * 1024 * 1024; // 50 MB per account cap
export const OFFLINE_MEDIA_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days retention

export type OfflineMessageStatus =
  | 'draft'
  | 'queued'
  | 'sending'
  | 'sent'
  | 'delivered'
  | 'failed';

export interface OfflineDraftRecord {
  key: string; // `${ownerUid}:${conversationId}`
  ownerUid: string;
  conversationId: string;
  text: string;
  replyTo?: MessageReplyPreview | null;
  updatedAt: number;
}

export interface OfflineOutboxRecord {
  clientMessageId: string;
  ownerUid: string;
  conversationId: string;
  type: 'text';
  text: string;
  replyTo?: MessageReplyPreview;
  skipLinkPreview?: boolean;
  status: OfflineMessageStatus;
  createdAtLocal: number;
  updatedAt: number;
  attempts: number;
  nextRetryAt: number;
  lastError?: string;
}

export interface OfflineMediaRecord {
  key: string; // `${ownerUid}:${attachmentId}`
  ownerUid: string;
  attachmentId: string;
  conversationId: string;
  fileName: string;
  mimeType: string;
  byteSize: number;
  blob: Blob;
  savedAt: number;
  expiresAt: number;
}

export interface OfflineStorageSummary {
  draftCount: number;
  queuedCount: number;
  failedCount: number;
  offlineMediaCount: number;
  offlineMediaBytes: number;
  browserUsageBytes: number | null;
  browserQuotaBytes: number | null;
}

let dbPromise: Promise<IDBDatabase | null> | null = null;

function isIndexedDBAvailable(): boolean {
  return typeof window !== 'undefined' && typeof window.indexedDB !== 'undefined';
}

function openOfflineDb(): Promise<IDBDatabase | null> {
  if (!isIndexedDBAvailable()) return Promise.resolve(null);
  if (dbPromise) return dbPromise;

  dbPromise = new Promise<IDBDatabase | null>((resolve) => {
    try {
      const request = window.indexedDB.open(DB_NAME, DB_VERSION);

      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains('drafts')) {
          const drafts = db.createObjectStore('drafts', { keyPath: 'key' });
          drafts.createIndex('by_owner', 'ownerUid', { unique: false });
        }
        if (!db.objectStoreNames.contains('outbox')) {
          const outbox = db.createObjectStore('outbox', { keyPath: 'clientMessageId' });
          outbox.createIndex('by_owner', 'ownerUid', { unique: false });
          outbox.createIndex('by_owner_conversation', ['ownerUid', 'conversationId'], { unique: false });
        }
        if (!db.objectStoreNames.contains('offlineMedia')) {
          const media = db.createObjectStore('offlineMedia', { keyPath: 'key' });
          media.createIndex('by_owner', 'ownerUid', { unique: false });
        }
      };

      request.onsuccess = () => {
        const db = request.result;
        db.onversionchange = () => {
          db.close();
          dbPromise = null;
        };
        resolve(db);
      };

      request.onerror = () => {
        dbPromise = null;
        resolve(null);
      };
    } catch {
      dbPromise = null;
      resolve(null);
    }
  });

  return dbPromise;
}

function reqToPromise<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('IndexedDB request failed'));
  });
}

function draftKey(ownerUid: string, conversationId: string): string {
  return `${ownerUid}:${conversationId}`;
}

function mediaKey(ownerUid: string, attachmentId: string): string {
  return `${ownerUid}:${attachmentId}`;
}

// --- Drafts (strictly scoped by ownerUid) ---

export async function saveOfflineDraft(params: {
  ownerUid: string;
  conversationId: string;
  text: string;
  replyTo?: MessageReplyPreview | null;
}): Promise<void> {
  if (!params.ownerUid || !params.conversationId) return;
  const db = await openOfflineDb();
  if (!db) return;

  const key = draftKey(params.ownerUid, params.conversationId);
  const tx = db.transaction('drafts', 'readwrite');
  const store = tx.objectStore('drafts');

  if (!params.text.trim()) {
    await reqToPromise(store.delete(key)).catch(() => undefined);
    return;
  }

  const record: OfflineDraftRecord = {
    key,
    ownerUid: params.ownerUid,
    conversationId: params.conversationId,
    text: params.text,
    replyTo: params.replyTo ?? null,
    updatedAt: Date.now(),
  };
  await reqToPromise(store.put(record));
}

export async function getOfflineDraft(
  ownerUid: string,
  conversationId: string
): Promise<OfflineDraftRecord | null> {
  if (!ownerUid || !conversationId) return null;
  const db = await openOfflineDb();
  if (!db) return null;

  try {
    const tx = db.transaction('drafts', 'readonly');
    const row = (await reqToPromise(
      tx.objectStore('drafts').get(draftKey(ownerUid, conversationId))
    )) as OfflineDraftRecord | undefined;
    if (!row || row.ownerUid !== ownerUid) return null;
    return row;
  } catch {
    return null;
  }
}

export async function deleteOfflineDraft(
  ownerUid: string,
  conversationId: string
): Promise<void> {
  if (!ownerUid || !conversationId) return;
  const db = await openOfflineDb();
  if (!db) return;

  try {
    const tx = db.transaction('drafts', 'readwrite');
    await reqToPromise(tx.objectStore('drafts').delete(draftKey(ownerUid, conversationId)));
  } catch {
    // Non-fatal
  }
}

export async function listOfflineDrafts(ownerUid: string): Promise<OfflineDraftRecord[]> {
  if (!ownerUid) return [];
  const db = await openOfflineDb();
  if (!db) return [];

  try {
    const tx = db.transaction('drafts', 'readonly');
    const idx = tx.objectStore('drafts').index('by_owner');
    const rows = (await reqToPromise(idx.getAll(ownerUid))) as OfflineDraftRecord[];
    return rows.filter((r) => r.ownerUid === ownerUid);
  } catch {
    return [];
  }
}

// --- Outbox (strictly scoped by ownerUid) ---

export async function putOutboxRecord(record: OfflineOutboxRecord): Promise<void> {
  if (!record.ownerUid || !record.clientMessageId) return;
  const db = await openOfflineDb();
  if (!db) throw new Error('Offline storage is unavailable in this browser.');
  const tx = db.transaction('outbox', 'readwrite');
  await reqToPromise(tx.objectStore('outbox').put(record));
}

export async function getOutboxRecord(
  ownerUid: string,
  clientMessageId: string
): Promise<OfflineOutboxRecord | null> {
  if (!ownerUid || !clientMessageId) return null;
  const db = await openOfflineDb();
  if (!db) return null;
  try {
    const tx = db.transaction('outbox', 'readonly');
    const row = (await reqToPromise(
      tx.objectStore('outbox').get(clientMessageId)
    )) as OfflineOutboxRecord | undefined;
    if (!row || row.ownerUid !== ownerUid) return null;
    return row;
  } catch {
    return null;
  }
}

export async function listOutboxRecords(
  ownerUid: string,
  conversationId?: string
): Promise<OfflineOutboxRecord[]> {
  if (!ownerUid) return [];
  const db = await openOfflineDb();
  if (!db) return [];

  try {
    const tx = db.transaction('outbox', 'readonly');
    const store = tx.objectStore('outbox');
    const rows = conversationId
      ? ((await reqToPromise(
          store.index('by_owner_conversation').getAll([ownerUid, conversationId])
        )) as OfflineOutboxRecord[])
      : ((await reqToPromise(store.index('by_owner').getAll(ownerUid))) as OfflineOutboxRecord[]);

    return rows
      .filter((r) => r.ownerUid === ownerUid)
      .sort((a, b) => a.createdAtLocal - b.createdAtLocal);
  } catch {
    return [];
  }
}

export async function deleteOutboxRecord(
  ownerUid: string,
  clientMessageId: string
): Promise<void> {
  if (!ownerUid || !clientMessageId) return;
  const db = await openOfflineDb();
  if (!db) return;

  try {
    const existing = await getOutboxRecord(ownerUid, clientMessageId);
    if (!existing) return;
    const tx = db.transaction('outbox', 'readwrite');
    await reqToPromise(tx.objectStore('outbox').delete(clientMessageId));
  } catch {
    // Non-fatal
  }
}

// --- Explicit User-Initiated Offline Media Cache (strictly scoped by ownerUid) ---

export async function listOfflineMedia(ownerUid: string): Promise<OfflineMediaRecord[]> {
  if (!ownerUid) return [];
  const db = await openOfflineDb();
  if (!db) return [];
  try {
    const tx = db.transaction('offlineMedia', 'readonly');
    const rows = (await reqToPromise(
      tx.objectStore('offlineMedia').index('by_owner').getAll(ownerUid)
    )) as OfflineMediaRecord[];
    return rows.filter((r) => r.ownerUid === ownerUid);
  } catch {
    return [];
  }
}

export async function saveOfflineMedia(params: {
  ownerUid: string;
  attachmentId: string;
  conversationId: string;
  fileName: string;
  mimeType: string;
  blob: Blob;
}): Promise<OfflineMediaRecord> {
  const db = await openOfflineDb();
  if (!db) throw new Error('Offline storage is unavailable in this browser.');

  const existing = await listOfflineMedia(params.ownerUid);
  const currentBytes = existing
    .filter((item) => item.attachmentId !== params.attachmentId)
    .reduce((acc, item) => acc + item.byteSize, 0);

  if (currentBytes + params.blob.size > OFFLINE_MEDIA_MAX_BYTES) {
    throw new Error('Offline media limit (50 MB) reached. Clear saved offline files in Settings to make room.');
  }

  const now = Date.now();
  const record: OfflineMediaRecord = {
    key: mediaKey(params.ownerUid, params.attachmentId),
    ownerUid: params.ownerUid,
    attachmentId: params.attachmentId,
    conversationId: params.conversationId,
    fileName: params.fileName,
    mimeType: params.mimeType,
    byteSize: params.blob.size,
    blob: params.blob,
    savedAt: now,
    expiresAt: now + OFFLINE_MEDIA_TTL_MS,
  };

  const tx = db.transaction('offlineMedia', 'readwrite');
  await reqToPromise(tx.objectStore('offlineMedia').put(record));
  return record;
}

export async function getOfflineMedia(
  ownerUid: string,
  attachmentId: string
): Promise<OfflineMediaRecord | null> {
  if (!ownerUid || !attachmentId) return null;
  const db = await openOfflineDb();
  if (!db) return null;
  try {
    const tx = db.transaction('offlineMedia', 'readonly');
    const row = (await reqToPromise(
      tx.objectStore('offlineMedia').get(mediaKey(ownerUid, attachmentId))
    )) as OfflineMediaRecord | undefined;
    if (!row || row.ownerUid !== ownerUid) return null;
    if (row.expiresAt <= Date.now()) {
      void deleteOfflineMedia(ownerUid, attachmentId);
      return null;
    }
    return row;
  } catch {
    return null;
  }
}

export async function deleteOfflineMedia(
  ownerUid: string,
  attachmentId: string
): Promise<void> {
  if (!ownerUid || !attachmentId) return;
  const db = await openOfflineDb();
  if (!db) return;
  try {
    const tx = db.transaction('offlineMedia', 'readwrite');
    await reqToPromise(tx.objectStore('offlineMedia').delete(mediaKey(ownerUid, attachmentId)));
  } catch {
    // Non-fatal
  }
}

export async function pruneExpiredOfflineMedia(ownerUid: string): Promise<number> {
  const rows = await listOfflineMedia(ownerUid);
  const now = Date.now();
  let removed = 0;
  for (const row of rows) {
    if (row.expiresAt <= now) {
      await deleteOfflineMedia(ownerUid, row.attachmentId);
      removed += 1;
    }
  }
  return removed;
}

export async function clearOfflineMediaForAccount(ownerUid: string): Promise<void> {
  if (!ownerUid) return;
  const rows = await listOfflineMedia(ownerUid);
  for (const row of rows) {
    await deleteOfflineMedia(ownerUid, row.attachmentId);
  }
}

export async function clearAccountOfflineData(
  ownerUid: string,
  options?: { includeDrafts?: boolean; includeOutbox?: boolean; includeMedia?: boolean }
): Promise<void> {
  if (!ownerUid) return;
  const includeDrafts = options?.includeDrafts ?? false;
  const includeOutbox = options?.includeOutbox ?? false;
  const includeMedia = options?.includeMedia ?? true;

  if (includeMedia) {
    await clearOfflineMediaForAccount(ownerUid);
  }
  if (includeDrafts) {
    const drafts = await listOfflineDrafts(ownerUid);
    for (const d of drafts) {
      await deleteOfflineDraft(ownerUid, d.conversationId);
    }
  }
  if (includeOutbox) {
    const items = await listOutboxRecords(ownerUid);
    for (const item of items) {
      await deleteOutboxRecord(ownerUid, item.clientMessageId);
    }
  }
}

export async function getAccountStorageSummary(ownerUid: string): Promise<OfflineStorageSummary> {
  const [drafts, outbox, media] = await Promise.all([
    listOfflineDrafts(ownerUid),
    listOutboxRecords(ownerUid),
    listOfflineMedia(ownerUid),
  ]);

  const now = Date.now();
  const validMedia = media.filter((m) => m.expiresAt > now);

  let browserUsageBytes: number | null = null;
  let browserQuotaBytes: number | null = null;
  try {
    if (typeof navigator !== 'undefined' && navigator.storage?.estimate) {
      const est = await navigator.storage.estimate();
      browserUsageBytes = typeof est.usage === 'number' ? est.usage : null;
      browserQuotaBytes = typeof est.quota === 'number' ? est.quota : null;
    }
  } catch {
    // Unsupported
  }

  return {
    draftCount: drafts.length,
    queuedCount: outbox.filter((o) => o.status === 'queued' || o.status === 'sending').length,
    failedCount: outbox.filter((o) => o.status === 'failed').length,
    offlineMediaCount: validMedia.length,
    offlineMediaBytes: validMedia.reduce((acc, m) => acc + m.byteSize, 0),
    browserUsageBytes,
    browserQuotaBytes,
  };
}
