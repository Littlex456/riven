import { doc, getDoc } from 'firebase/firestore';
import { auth, db } from '../lib/firebase/client';
import {
  clearOfflineMediaForAccount,
  deleteOutboxRecord,
  getOutboxRecord,
  listOutboxRecords,
  putOutboxRecord,
  type OfflineOutboxRecord,
} from '../lib/offline/offlineDb';
import {
  fetchConversationById,
  sendConversationMessage,
} from './messagingService';
import { preflightDirectMessage } from './discoveryService';
import type { ConversationMember, MessageReplyPreview } from '../types/domain';

type OutboxListener = (items: OfflineOutboxRecord[]) => void;

const listenersByUser = new Map<string, Set<OutboxListener>>();
const syncInFlightByUser = new Map<string, Promise<void>>();
const itemLocks = new Set<string>();
const MAX_AUTO_ATTEMPTS = 6;

async function emitOutboxForUser(ownerUid: string): Promise<void> {
  const listeners = listenersByUser.get(ownerUid);
  if (!listeners || listeners.size === 0) return;
  const rows = await listOutboxRecords(ownerUid);
  for (const listener of listeners) {
    listener(rows);
  }
}

export function subscribeOutbox(ownerUid: string, listener: OutboxListener): () => void {
  if (!ownerUid) {
    listener([]);
    return () => undefined;
  }

  let set = listenersByUser.get(ownerUid);
  if (!set) {
    set = new Set();
    listenersByUser.set(ownerUid, set);
  }
  set.add(listener);

  void listOutboxRecords(ownerUid).then((rows) => {
    if (listenersByUser.get(ownerUid)?.has(listener)) {
      listener(rows);
    }
  });

  return () => {
    const current = listenersByUser.get(ownerUid);
    if (!current) return;
    current.delete(listener);
    if (current.size === 0) {
      listenersByUser.delete(ownerUid);
    }
  };
}

export async function queueOfflineMessage(params: {
  ownerUid: string;
  conversationId: string;
  clientMessageId: string;
  text: string;
  replyTo?: MessageReplyPreview;
  skipLinkPreview?: boolean;
  initialStatus?: 'queued' | 'failed';
  initialError?: string;
}): Promise<OfflineOutboxRecord> {
  const cleanText = params.text.trim();
  if (!cleanText) {
    throw new Error('Cannot queue an empty message.');
  }

  const now = Date.now();
  const record: OfflineOutboxRecord = {
    clientMessageId: params.clientMessageId,
    ownerUid: params.ownerUid,
    conversationId: params.conversationId,
    type: 'text',
    text: cleanText,
    ...(params.replyTo ? { replyTo: params.replyTo } : {}),
    ...(params.skipLinkPreview ? { skipLinkPreview: true } : {}),
    status: params.initialStatus ?? 'queued',
    createdAtLocal: now,
    updatedAt: now,
    attempts: 0,
    nextRetryAt: now,
    ...(params.initialError ? { lastError: params.initialError } : {}),
  };

  await putOutboxRecord(record);
  await emitOutboxForUser(params.ownerUid);
  return record;
}

export async function removeOutboxItem(ownerUid: string, clientMessageId: string): Promise<void> {
  await deleteOutboxRecord(ownerUid, clientMessageId);
  await emitOutboxForUser(ownerUid);
}

export async function retryOutboxItem(params: {
  ownerUid: string;
  clientMessageId: string;
  senderName: string;
  readReceiptsEnabled: boolean;
}): Promise<void> {
  const existing = await getOutboxRecord(params.ownerUid, params.clientMessageId);
  if (!existing) return;

  await putOutboxRecord({
    ...existing,
    status: 'queued',
    nextRetryAt: Date.now(),
    lastError: undefined,
    updatedAt: Date.now(),
  });
  await emitOutboxForUser(params.ownerUid);

  if (typeof navigator !== 'undefined' && navigator.onLine) {
    await syncOutboxForUser({
      ownerUid: params.ownerUid,
      senderName: params.senderName,
      readReceiptsEnabled: params.readReceiptsEnabled,
      force: true,
    });
  }
}

function isPermanentSyncError(message: string): boolean {
  const lower = message.toLowerCase();
  return (
    lower.includes('permission') ||
    lower.includes('insufficient') ||
    lower.includes('deleted') ||
    lower.includes('removed') ||
    lower.includes('blocked') ||
    lower.includes('not a member') ||
    lower.includes('no longer available') ||
    lower.includes('cannot message') ||
    lower.includes('only group owners') ||
    lower.includes('characters or fewer') ||
    lower.includes('empty message')
  );
}

export async function syncOutboxForUser(params: {
  ownerUid: string;
  senderName: string;
  readReceiptsEnabled: boolean;
  force?: boolean;
}): Promise<void> {
  if (!params.ownerUid) return;
  if (typeof navigator !== 'undefined' && !navigator.onLine) return;
  if (!auth.currentUser || auth.currentUser.uid !== params.ownerUid) return;

  const existingPromise = syncInFlightByUser.get(params.ownerUid);
  if (existingPromise) {
    await existingPromise;
    return;
  }

  const run = (async () => {
    const items = await listOutboxRecords(params.ownerUid);
    const now = Date.now();

    for (const item of items) {
      if (item.ownerUid !== params.ownerUid) continue;
      if (item.status === 'failed' && !params.force) continue;
      if (!params.force && item.nextRetryAt > now) continue;
      if (itemLocks.has(item.clientMessageId)) continue;
      if (typeof navigator !== 'undefined' && !navigator.onLine) break;
      if (!auth.currentUser || auth.currentUser.uid !== params.ownerUid) break;

      itemLocks.add(item.clientMessageId);
      try {
        await putOutboxRecord({
          ...item,
          status: 'sending',
          updatedAt: Date.now(),
        });
        await emitOutboxForUser(params.ownerUid);

        // 1. Idempotency check: if message already exists on server, never duplicate it.
        const msgSnap = await getDoc(
          doc(db, 'conversations', item.conversationId, 'messages', item.clientMessageId)
        );
        if (msgSnap.exists()) {
          await deleteOutboxRecord(params.ownerUid, item.clientMessageId);
          await emitOutboxForUser(params.ownerUid);
          continue;
        }

        // 2. Re-verify conversation still exists and is accessible.
        const conversation = await fetchConversationById(item.conversationId);
        if (!conversation) {
          throw new Error('This conversation was deleted or is no longer available.');
        }

        // 3. Re-verify permissions / membership / block status before sending.
        if (conversation.type === 'direct') {
          const peerUid =
            conversation.participantA === params.ownerUid
              ? conversation.participantB
              : conversation.participantA;
          if (peerUid) {
            const preflight = await preflightDirectMessage(peerUid);
            if (!preflight.allowed) {
              throw new Error(preflight.reason || 'You can no longer message this person.');
            }
          }
        } else {
          const memberSnap = await getDoc(
            doc(db, 'conversationMembers', `${conversation.id}_${params.ownerUid}`)
          );
          if (!memberSnap.exists()) {
            throw new Error('You are no longer a member of this group.');
          }
          const memberData = memberSnap.data() as ConversationMember;
          if (memberData.membershipStatus !== 'active') {
            throw new Error('Your membership in this group is no longer active.');
          }
          if (
            conversation.onlyAdminsCanPost &&
            memberData.role !== 'owner' &&
            memberData.role !== 'admin'
          ) {
            throw new Error('Only group owners and administrators can post in this group.');
          }
        }

        // 4. Send via existing RIVEN messaging engine using clientMessageId as doc ID.
        await sendConversationMessage({
          messageId: item.clientMessageId,
          conversation,
          senderUid: params.ownerUid,
          senderName: params.senderName,
          type: 'text',
          text: item.text,
          replyTo: item.replyTo,
          skipLinkPreview: item.skipLinkPreview,
          readReceiptsEnabled: params.readReceiptsEnabled,
        });

        // 5. Remove from outbox only after confirmed server write.
        await deleteOutboxRecord(params.ownerUid, item.clientMessageId);
        await emitOutboxForUser(params.ownerUid);
      } catch (err) {
        const errMessage =
          err instanceof Error && err.message
            ? err.message
            : 'Unable to sync message. Will retry when connected.';
        const nextAttempts = item.attempts + 1;
        const permanent = isPermanentSyncError(errMessage) || nextAttempts >= MAX_AUTO_ATTEMPTS;
        const backoffMs = Math.min(60_000, 3_000 * Math.pow(2, Math.max(0, nextAttempts - 1)));

        await putOutboxRecord({
          ...item,
          status: permanent ? 'failed' : 'queued',
          attempts: nextAttempts,
          nextRetryAt: permanent ? Date.now() : Date.now() + backoffMs,
          lastError: errMessage,
          updatedAt: Date.now(),
        });
        await emitOutboxForUser(params.ownerUid);
      } finally {
        itemLocks.delete(item.clientMessageId);
      }
    }
  })();

  syncInFlightByUser.set(params.ownerUid, run);
  try {
    await run;
  } finally {
    syncInFlightByUser.delete(params.ownerUid);
  }
}

export async function clearRuntimeCachesAndOfflineMedia(ownerUid?: string): Promise<void> {
  if (ownerUid) {
    await clearOfflineMediaForAccount(ownerUid);
  }
  if (typeof navigator !== 'undefined' && navigator.serviceWorker?.controller) {
    navigator.serviceWorker.controller.postMessage({ type: 'CLEAR_RUNTIME_CACHES' });
  }
}
