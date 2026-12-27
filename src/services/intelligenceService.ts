import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { apiRequest } from '../lib/api/client';
import { auth, db } from '../lib/firebase/client';
import { handleFirestoreError, OperationType } from '../lib/firebase/errorHandler';
import type {
  ActionClassification,
  AiAssistantMessage,
  AiConversationRecord,
  AiInsightsRecord,
  AiMessageFeedback,
  AiSourceKind,
  AiSourceReference,
  AiUsageSummary,
  SmartSearchContentType,
  SmartSearchResponse,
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

export function subscribeAiConversations(
  uid: string,
  onChange: (threads: AiConversationRecord[]) => void
): () => void {
  const q = query(
    collection(db, 'aiConversations'),
    where('ownerUid', '==', uid),
    limit(50)
  );
  return onSnapshot(
    q,
    (snap) => {
      const threads = snap.docs
        .map((d) => ({ ...(d.data() as AiConversationRecord), id: d.id }))
        .sort((a, b) => toMillis(b.updatedAt || b.createdAt) - toMillis(a.updatedAt || a.createdAt));
      onChange(threads);
    },
    (err) => {
      handleFirestoreError(err, OperationType.LIST, 'aiConversations');
    }
  );
}

export function subscribeAiMessages(
  aiConversationId: string,
  uid: string,
  onChange: (messages: AiAssistantMessage[]) => void
): () => void {
  const q = query(
    collection(db, 'aiConversations', aiConversationId, 'messages'),
    where('ownerUid', '==', uid),
    limit(120)
  );
  return onSnapshot(
    q,
    (snap) => {
      const messages = snap.docs
        .map((d) => ({ ...(d.data() as AiAssistantMessage), id: d.id }))
        .sort((a, b) => toMillis(a.createdAt) - toMillis(b.createdAt));
      onChange(messages);
    },
    (err) => {
      handleFirestoreError(err, OperationType.LIST, `aiConversations/${aiConversationId}/messages`);
    }
  );
}

export async function renameAiConversation(
  aiConversationId: string,
  title: string
): Promise<void> {
  const clean = title.trim().slice(0, 90);
  if (!clean) return;
  try {
    await updateDoc(doc(db, 'aiConversations', aiConversationId), {
      title: clean,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `aiConversations/${aiConversationId}`);
  }
}

export async function deleteAiConversation(aiConversationId: string, uid: string): Promise<void> {
  try {
    const msgsSnap = await getDocs(
      query(
        collection(db, 'aiConversations', aiConversationId, 'messages'),
        where('ownerUid', '==', uid),
        limit(200)
      )
    );
    const batch = writeBatch(db);
    for (const m of msgsSnap.docs) {
      batch.delete(m.ref);
    }
    batch.delete(doc(db, 'aiConversations', aiConversationId));
    await batch.commit();
  } catch {
    try {
      await deleteDoc(doc(db, 'aiConversations', aiConversationId));
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `aiConversations/${aiConversationId}`);
    }
  }
}

export async function setAiMessageFeedback(
  aiConversationId: string,
  messageId: string,
  feedback: AiMessageFeedback
): Promise<void> {
  try {
    await updateDoc(doc(db, 'aiConversations', aiConversationId, 'messages', messageId), {
      feedback,
    });
  } catch (err) {
    handleFirestoreError(
      err,
      OperationType.UPDATE,
      `aiConversations/${aiConversationId}/messages/${messageId}`
    );
  }
}

export function subscribeAiInsights(
  uid: string,
  onChange: (insights: AiInsightsRecord | null) => void
): () => void {
  return onSnapshot(
    doc(db, 'aiInsights', uid),
    (snap) => {
      onChange(snap.exists() ? (snap.data() as AiInsightsRecord) : null);
    },
    (err) => {
      handleFirestoreError(err, OperationType.GET, `aiInsights/${uid}`);
    }
  );
}

export interface StreamAssistantMeta {
  aiConversationId: string;
  title: string;
  userMessageId: string;
  assistantMessageId: string;
  sourceReferences: AiSourceReference[];
  sourceKindsUsed: AiSourceKind[];
}

export async function streamAiAssistant(
  payload: {
    aiConversationId?: string;
    prompt: string;
    useMemories: boolean;
    useConversations: boolean;
    conversationId?: string;
    scope: 'all' | 'personal' | 'shared';
    skipUserMessageSave?: boolean;
  },
  handlers: {
    signal?: AbortSignal;
    onMeta?: (meta: StreamAssistantMeta) => void;
    onDelta?: (text: string) => void;
    onDone?: (done: { model: string; estimatedTokens: number; fullText: string }) => void;
  }
): Promise<void> {
  const user = auth.currentUser;
  if (!user) throw new Error('You must be signed in to use RIVEN Intelligence.');
  const token = await user.getIdToken();

  const res = await fetch('/api/ai/assistant/stream', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'text/event-stream',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(payload),
    signal: handlers.signal,
  });

  if (!res.ok || !res.body) {
    const errBody = (await res.json().catch(() => null)) as { error?: string } | null;
    throw new Error(errBody?.error || `Assistant request failed (${res.status}).`);
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  const dispatchBlock = (rawBlock: string) => {
    const lines = rawBlock.split('\n');
    let eventName = 'message';
    const dataLines: string[] = [];
    for (const line of lines) {
      if (line.startsWith('event:')) {
        eventName = line.slice(6).trim();
      } else if (line.startsWith('data:')) {
        dataLines.push(line.slice(5).trim());
      }
    }
    if (dataLines.length === 0) return;
    const rawJson = dataLines.join('\n');
    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(rawJson) as Record<string, unknown>;
    } catch {
      return;
    }

    if (eventName === 'meta') {
      handlers.onMeta?.(parsed as unknown as StreamAssistantMeta);
    } else if (eventName === 'delta' && typeof parsed.text === 'string') {
      handlers.onDelta?.(parsed.text);
    } else if (eventName === 'done') {
      handlers.onDone?.(
        parsed as { model: string; estimatedTokens: number; fullText: string }
      );
    } else if (eventName === 'error') {
      throw new Error(typeof parsed.error === 'string' ? parsed.error : 'Streaming failed.');
    }
  };

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let sepIdx = buffer.indexOf('\n\n');
    while (sepIdx !== -1) {
      const block = buffer.slice(0, sepIdx).trim();
      buffer = buffer.slice(sepIdx + 2);
      if (block) dispatchBlock(block);
      sepIdx = buffer.indexOf('\n\n');
    }
  }
  if (buffer.trim()) {
    dispatchBlock(buffer.trim());
  }
}

export function runSmartSearch(payload: {
  query: string;
  mode: 'keyword' | 'semantic' | 'hybrid' | 'natural';
  conversationId?: string;
  communityId?: string;
  senderUid?: string;
  dateFrom?: string;
  dateTo?: string;
  contentType?: SmartSearchContentType;
  limit?: number;
}): Promise<SmartSearchResponse> {
  return apiRequest<SmartSearchResponse>('/api/ai/search', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function extractConversationActionsApi(payload: {
  conversationId: string;
  scope: 'personal' | 'shared';
}): Promise<{
  createdCount: number;
  items: Array<{ id: string; title: string; classification: ActionClassification }>;
}> {
  return apiRequest('/api/ai/actions/extract', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function refreshAiInsightsApi(payload: {
  forceRefresh?: boolean;
  dismissKey?: string;
}): Promise<{ insights: AiInsightsRecord }> {
  return apiRequest('/api/ai/insights', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function fetchAiUsageSummary(): Promise<{ usage: AiUsageSummary }> {
  return apiRequest('/api/ai/usage', { method: 'GET' });
}
