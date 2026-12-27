import {
  collection,
  doc,
  getDocs,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  Timestamp,
  where,
  writeBatch,
} from 'firebase/firestore';
import { apiRequest } from '../lib/api/client';
import { db } from '../lib/firebase/client';
import { handleFirestoreError, OperationType } from '../lib/firebase/errorHandler';
import type {
  AskMemoryResponse,
  CommitmentStatus,
  MemoryAuditLogRecord,
  MemoryCategory,
  MemoryJobRecord,
  MemoryRecapRecord,
  MemoryRecord,
  MemoryScope,
  MemorySourceRecord,
  RecapPeriodType,
  UserSettings,
} from '../types/domain';

function toMillis(val: unknown): number {
  if (!val) return 0;
  if (val instanceof Timestamp) return val.toMillis();
  if (typeof val === 'object' && val !== null && 'toMillis' in val) {
    try {
      return (val as { toMillis: () => number }).toMillis();
    } catch {
      return 0;
    }
  }
  if (typeof val === 'string') {
    const parsed = Date.parse(val);
    return Number.isNaN(parsed) ? 0 : parsed;
  }
  return 0;
}

function makeClientId(prefix: string): string {
  const rand =
    typeof crypto !== 'undefined' && 'randomUUID' in crypto
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 14)
      : Math.random().toString(36).slice(2, 14);
  return `${prefix}_${Date.now().toString(36)}_${rand}`;
}

export function subscribePersonalMemories(
  uid: string,
  onChange: (items: MemoryRecord[]) => void,
  onError?: (err: Error) => void
): () => void {
  const q = query(
    collection(db, 'memories'),
    where('scope', '==', 'personal'),
    where('ownerId', '==', uid),
    limit(150)
  );
  return onSnapshot(
    q,
    (snap) => {
      const items = snap.docs
        .map((d) => ({ ...(d.data() as MemoryRecord), id: d.id }))
        .filter((m) => m.status !== 'deleted')
        .sort((a, b) => toMillis(b.updatedAt || b.createdAt) - toMillis(a.updatedAt || a.createdAt));
      onChange(items);
    },
    (err) => {
      if (onError) onError(err);
      handleFirestoreError(err, OperationType.LIST, 'memories');
    }
  );
}

export function subscribeSharedMemoriesForConversations(
  conversationIds: string[],
  onChange: (items: MemoryRecord[]) => void
): () => void {
  const targetIds = Array.from(new Set(conversationIds.filter(Boolean))).slice(0, 10);
  if (targetIds.length === 0) {
    onChange([]);
    return () => undefined;
  }

  const perConvMap = new Map<string, MemoryRecord[]>();
  const emitMerged = () => {
    const merged = new Map<string, MemoryRecord>();
    for (const list of perConvMap.values()) {
      for (const m of list) {
        if (m.status !== 'deleted') merged.set(m.id, m);
      }
    }
    const sorted = Array.from(merged.values()).sort(
      (a, b) => toMillis(b.updatedAt || b.createdAt) - toMillis(a.updatedAt || a.createdAt)
    );
    onChange(sorted);
  };

  const unsubs = targetIds.map((convId) => {
    const q = query(
      collection(db, 'memories'),
      where('scope', '==', 'shared'),
      where('conversationId', '==', convId),
      limit(60)
    );
    return onSnapshot(
      q,
      (snap) => {
        perConvMap.set(
          convId,
          snap.docs.map((d) => ({ ...(d.data() as MemoryRecord), id: d.id }))
        );
        emitMerged();
      },
      () => {
        perConvMap.set(convId, []);
        emitMerged();
      }
    );
  });

  return () => {
    for (const unsub of unsubs) unsub();
  };
}

export function subscribeMemoryJobs(
  uid: string,
  onChange: (jobs: MemoryJobRecord[]) => void
): () => void {
  const q = query(collection(db, 'memoryJobs'), where('ownerId', '==', uid), limit(40));
  return onSnapshot(
    q,
    (snap) => {
      const jobs = snap.docs
        .map((d) => ({ ...(d.data() as MemoryJobRecord), id: d.id }))
        .sort((a, b) => toMillis(b.updatedAt || b.createdAt) - toMillis(a.updatedAt || a.createdAt));
      onChange(jobs);
    },
    (err) => {
      handleFirestoreError(err, OperationType.LIST, 'memoryJobs');
    }
  );
}

export function subscribeMemoryRecaps(
  uid: string,
  sharedConversationIds: string[],
  onChange: (recaps: MemoryRecapRecord[]) => void
): () => void {
  const ownRecaps = new Map<string, MemoryRecapRecord>();
  const sharedByConv = new Map<string, MemoryRecapRecord[]>();

  const emit = () => {
    const merged = new Map<string, MemoryRecapRecord>();
    for (const r of ownRecaps.values()) merged.set(r.id, r);
    for (const list of sharedByConv.values()) {
      for (const r of list) merged.set(r.id, r);
    }
    const sorted = Array.from(merged.values()).sort(
      (a, b) => toMillis(b.updatedAt || b.createdAt) - toMillis(a.updatedAt || a.createdAt)
    );
    onChange(sorted);
  };

  const unsubOwn = onSnapshot(
    query(
      collection(db, 'memoryRecaps'),
      where('scope', '==', 'personal'),
      where('ownerId', '==', uid),
      limit(40)
    ),
    (snap) => {
      ownRecaps.clear();
      for (const d of snap.docs) {
        ownRecaps.set(d.id, { ...(d.data() as MemoryRecapRecord), id: d.id });
      }
      emit();
    },
    (err) => handleFirestoreError(err, OperationType.LIST, 'memoryRecaps')
  );

  const sharedUnsubs = Array.from(new Set(sharedConversationIds.filter(Boolean)))
    .slice(0, 8)
    .map((convId) =>
      onSnapshot(
        query(
          collection(db, 'memoryRecaps'),
          where('scope', '==', 'shared'),
          where('conversationId', '==', convId),
          limit(15)
        ),
        (snap) => {
          sharedByConv.set(
            convId,
            snap.docs.map((d) => ({ ...(d.data() as MemoryRecapRecord), id: d.id }))
          );
          emit();
        },
        () => {
          sharedByConv.set(convId, []);
          emit();
        }
      )
    );

  return () => {
    unsubOwn();
    for (const unsub of sharedUnsubs) unsub();
  };
}

export function subscribeMemoryAuditLogs(
  uid: string,
  onChange: (logs: MemoryAuditLogRecord[]) => void
): () => void {
  const q = query(collection(db, 'memoryAuditLogs'), where('ownerId', '==', uid), limit(40));
  return onSnapshot(
    q,
    (snap) => {
      const logs = snap.docs
        .map((d) => ({ ...(d.data() as MemoryAuditLogRecord), id: d.id }))
        .sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt));
      onChange(logs);
    },
    (err) => handleFirestoreError(err, OperationType.LIST, 'memoryAuditLogs')
  );
}

export async function fetchSourcesForMemory(memory: MemoryRecord): Promise<MemorySourceRecord[]> {
  try {
    const q =
      memory.scope === 'shared'
        ? query(
            collection(db, 'memorySources'),
            where('scope', '==', 'shared'),
            where('conversationId', '==', memory.conversationId),
            limit(100)
          )
        : query(
            collection(db, 'memorySources'),
            where('scope', '==', 'personal'),
            where('ownerId', '==', memory.ownerId),
            limit(150)
          );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => ({ ...(d.data() as MemorySourceRecord), id: d.id }))
      .filter((s) => s.memoryId === memory.id && !s.invalidated);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'memorySources');
  }
}

export async function reviewMemoryRecord(
  memory: MemoryRecord,
  actorUid: string,
  decision: 'approved' | 'rejected'
): Promise<void> {
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'memories', memory.id), {
      status: decision,
      reviewStatus: decision,
      updatedAt: serverTimestamp(),
    });
    const auditId = makeClientId('maud');
    batch.set(doc(db, 'memoryAuditLogs', auditId), {
      id: auditId,
      ownerId: actorUid,
      action: decision === 'approved' ? 'approve' : 'reject',
      conversationId: memory.conversationId,
      targetId: memory.id,
      detail: `${decision === 'approved' ? 'Approved' : 'Rejected'} memory "${memory.title.slice(0, 80)}".`,
      createdAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `memories/${memory.id}`);
  }
}

export async function editMemoryRecord(
  memory: MemoryRecord,
  actorUid: string,
  patch: {
    title: string;
    content: string;
    dueDateText?: string;
    eventDateText?: string;
  }
): Promise<void> {
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'memories', memory.id), {
      title: patch.title.trim().slice(0, 140),
      content: patch.content.trim().slice(0, 1500),
      dueDateText: (patch.dueDateText ?? '').trim().slice(0, 80),
      eventDateText: (patch.eventDateText ?? '').trim().slice(0, 80),
      status: 'approved',
      reviewStatus: 'approved',
      updatedAt: serverTimestamp(),
    });
    const auditId = makeClientId('maud');
    batch.set(doc(db, 'memoryAuditLogs', auditId), {
      id: auditId,
      ownerId: actorUid,
      action: 'edit',
      conversationId: memory.conversationId,
      targetId: memory.id,
      detail: `Edited memory "${patch.title.trim().slice(0, 80)}".`,
      createdAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `memories/${memory.id}`);
  }
}

export async function archiveMemoryRecord(
  memory: MemoryRecord,
  actorUid: string,
  archive: boolean
): Promise<void> {
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'memories', memory.id), {
      status: archive ? 'archived' : 'approved',
      reviewStatus: 'approved',
      updatedAt: serverTimestamp(),
    });
    const auditId = makeClientId('maud');
    batch.set(doc(db, 'memoryAuditLogs', auditId), {
      id: auditId,
      ownerId: actorUid,
      action: 'archive',
      conversationId: memory.conversationId,
      targetId: memory.id,
      detail: `${archive ? 'Archived' : 'Restored'} memory "${memory.title.slice(0, 80)}".`,
      createdAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `memories/${memory.id}`);
  }
}

export async function updateCommitmentStatus(
  memory: MemoryRecord,
  actorUid: string,
  commitmentStatus: CommitmentStatus
): Promise<void> {
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'memories', memory.id), {
      commitmentStatus,
      updatedAt: serverTimestamp(),
    });
    const auditId = makeClientId('maud');
    batch.set(doc(db, 'memoryAuditLogs', auditId), {
      id: auditId,
      ownerId: actorUid,
      action: 'edit',
      conversationId: memory.conversationId,
      targetId: memory.id,
      detail: `Marked commitment "${memory.title.slice(0, 60)}" as ${commitmentStatus}.`,
      createdAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `memories/${memory.id}`);
  }
}

export async function deleteMemoryRecord(memory: MemoryRecord, actorUid: string): Promise<void> {
  try {
    const sources = await fetchSourcesForMemory(memory).catch(() => []);
    const batch = writeBatch(db);
    batch.delete(doc(db, 'memories', memory.id));
    for (const s of sources) {
      batch.delete(doc(db, 'memorySources', s.id));
    }
    const auditId = makeClientId('maud');
    batch.set(doc(db, 'memoryAuditLogs', auditId), {
      id: auditId,
      ownerId: actorUid,
      action: 'delete',
      conversationId: memory.conversationId,
      targetId: memory.id,
      detail: `Deleted memory "${memory.title.slice(0, 80)}".`,
      createdAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `memories/${memory.id}`);
  }
}

export async function updateMemoryPreferences(
  uid: string,
  currentSettings: UserSettings,
  patch: Partial<
    Pick<
      UserSettings,
      'memory_enabled' | 'memory_shared_enabled' | 'memory_auto_approve_high_confidence'
    >
  >
): Promise<void> {
  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'userSettings', uid), {
      ...currentSettings,
      ...patch,
      uid,
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `userSettings/${uid}`);
  }
}

export function enqueueMemoryExtraction(
  conversationId: string,
  scope: MemoryScope = 'personal',
  triggerBackground = true
): Promise<{ jobId: string; status: string; deduplicated: boolean }> {
  return apiRequest('/api/memory/enqueue', {
    method: 'POST',
    body: JSON.stringify({ conversationId, scope, triggerBackground }),
  });
}

export function processPendingMemoryJobs(
  jobId?: string
): Promise<{ processed: Array<{ jobId: string; status: string; extractedCount: number; errorMessage: string }> }> {
  return apiRequest('/api/memory/process-pending', {
    method: 'POST',
    body: JSON.stringify(jobId ? { jobId } : {}),
  });
}

export function askConversationsMemory(payload: {
  question: string;
  scope: 'all' | 'personal' | 'shared';
  conversationId?: string;
  category?: 'all' | MemoryCategory;
  dateFrom?: string;
  dateTo?: string;
}): Promise<AskMemoryResponse> {
  return apiRequest<AskMemoryResponse>('/api/memory/ask', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function generateMemoryRecap(payload: {
  periodType: RecapPeriodType;
  conversationId?: string;
  communityId?: string;
  topicFilter?: string;
  dateFrom?: string;
  dateTo?: string;
  scope: MemoryScope;
  forceRefresh?: boolean;
}): Promise<{ recap: MemoryRecapRecord; cached: boolean }> {
  return apiRequest('/api/memory/recap', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function reconcileDeletedMessageMemory(payload: {
  conversationId: string;
  messageIds: string[];
  editedMessageIds?: string[];
  conversationDeleted?: boolean;
}): Promise<{
  removedMemories: number;
  reevaluatedMemories: number;
  invalidatedSources: number;
  invalidatedRecaps: number;
}> {
  return apiRequest('/api/memory/reconcile-deleted', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function clearPersonalMemories(): Promise<{
  deletedMemories: number;
  deletedSources: number;
  deletedRecaps: number;
  deletedJobs: number;
}> {
  return apiRequest('/api/memory/clear', {
    method: 'POST',
    body: JSON.stringify({}),
  });
}

export interface MemoryStatusResponse {
  aiConfigured: boolean;
  memoryEnabled: boolean;
  memorySharedEnabled: boolean;
  autoApproveHighConfidence: boolean;
  authorizedConversations: Array<{ id: string; title: string; type: 'direct' | 'group' }>;
  queuedCount: number;
  failedCount: number;
}

export function fetchMemoryStatus(): Promise<MemoryStatusResponse> {
  return apiRequest<MemoryStatusResponse>('/api/memory/status', { method: 'GET' });
}

export async function saveManualMemoryFromMessage(params: {
  actorUid: string;
  conversationId: string;
  conversationTitle: string;
  messageId: string;
  senderId: string;
  senderName: string;
  messageText: string;
  messageTimestampIso: string;
  category: MemoryCategory;
  scope: 'personal' | 'shared';
  title?: string;
}): Promise<string> {
  const memoryId = makeClientId('mem');
  const sourceId = `${memoryId}_${params.messageId}`;
  const content = params.messageText.trim().slice(0, 1500);
  if (!content) {
    throw new Error('This message has no text to save to Memory.');
  }
  const title = (params.title?.trim() || content.slice(0, 72)).slice(0, 140);
  const evidenceMap: Record<MemoryCategory, 'explicit_fact' | 'confirmed_decision' | 'stated_commitment' | 'summary'> = {
    fact: 'explicit_fact',
    decision: 'confirmed_decision',
    commitment: 'stated_commitment',
    task: 'stated_commitment',
    date: 'explicit_fact',
    reference: 'explicit_fact',
    summary: 'summary',
    faq: 'explicit_fact',
  };
  const evidenceType = evidenceMap[params.category];
  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'memories', memoryId), {
      id: memoryId,
      ownerId: params.actorUid,
      scope: params.scope,
      conversationId: params.conversationId,
      conversationTitle: params.conversationTitle.slice(0, 120),
      category: params.category,
      evidenceType,
      title,
      content,
      aiReasoning: 'Saved directly from a message for your review.',
      confidence: 1,
      status: 'suggested',
      reviewStatus: 'needs_review',
      responsibleUid: '',
      responsibleName: '',
      commitmentStatus: 'open',
      dueDateText: '',
      eventDateText: '',
      tags: ['gesture-saved'],
      sourceMessageIds: [params.messageId],
      sourceFingerprint: `${params.conversationId}:${params.messageId}:${params.category}`.slice(0, 128),
      sourceDeletedCount: 0,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'memorySources', sourceId), {
      id: sourceId,
      memoryId,
      ownerId: params.actorUid,
      scope: params.scope,
      conversationId: params.conversationId,
      messageId: params.messageId,
      senderId: params.senderId,
      senderName: params.senderName.slice(0, 80),
      snippet: content.slice(0, 240),
      sourceTimestamp: params.messageTimestampIso.slice(0, 64),
      evidenceType,
      invalidated: false,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    const auditId = makeClientId('maud');
    batch.set(doc(db, 'memoryAuditLogs', auditId), {
      id: auditId,
      ownerId: params.actorUid,
      action: 'edit',
      conversationId: params.conversationId,
      targetId: memoryId,
      detail: `Queued "${title.slice(0, 60)}" for Memory review (${params.category}).`,
      createdAt: serverTimestamp(),
    });
    await batch.commit();
    return memoryId;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `memories/${memoryId}`);
    throw err;
  }
}
