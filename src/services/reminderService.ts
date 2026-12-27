import {
  collection,
  deleteDoc,
  doc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import { db } from '../lib/firebase/client';
import { handleFirestoreError, OperationType } from '../lib/firebase/errorHandler';

export type ReminderStatus = 'pending' | 'fired' | 'dismissed';

export interface MessageReminder {
  id: string;
  ownerUid: string;
  conversationId: string;
  messageId: string;
  senderName: string;
  snippet: string;
  remindAtMs: number;
  status: ReminderStatus;
  createdAt?: unknown;
  updatedAt?: unknown;
}

function makeReminderId(): string {
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  return `rem_${Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')}`;
}

export async function createMessageReminder(params: {
  ownerUid: string;
  conversationId: string;
  messageId: string;
  senderName: string;
  snippet: string;
  remindAtMs: number;
}): Promise<MessageReminder> {
  const id = makeReminderId();
  const payload = {
    id,
    ownerUid: params.ownerUid,
    conversationId: params.conversationId,
    messageId: params.messageId,
    senderName: params.senderName.trim().slice(0, 80) || 'Member',
    snippet: params.snippet.trim().slice(0, 220) || 'Message reminder',
    remindAtMs: Math.round(params.remindAtMs),
    status: 'pending' as const,
  };
  try {
    await setDoc(doc(db, 'users', params.ownerUid, 'reminders', id), {
      ...payload,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `users/${params.ownerUid}/reminders/${id}`);
  }
  return payload;
}

export function subscribeActiveReminders(
  ownerUid: string,
  onUpdate: (items: MessageReminder[]) => void
): () => void {
  const q = query(
    collection(db, 'users', ownerUid, 'reminders'),
    where('status', 'in', ['pending', 'fired']),
    limit(50)
  );
  return onSnapshot(
    q,
    (snap) => {
      const rows = snap.docs
        .map((d) => d.data() as MessageReminder)
        .sort((a, b) => a.remindAtMs - b.remindAtMs);
      onUpdate(rows);
    },
    (err) => {
      handleFirestoreError(err, OperationType.LIST, `users/${ownerUid}/reminders`);
    }
  );
}

export async function markReminderFired(ownerUid: string, reminderId: string): Promise<void> {
  try {
    await updateDoc(doc(db, 'users', ownerUid, 'reminders', reminderId), {
      status: 'fired',
      updatedAt: serverTimestamp(),
    });
  } catch {
    // Non-blocking
  }
}

export async function snoozeMessageReminder(
  ownerUid: string,
  reminderId: string,
  nextRemindAtMs: number
): Promise<void> {
  try {
    await updateDoc(doc(db, 'users', ownerUid, 'reminders', reminderId), {
      status: 'pending',
      remindAtMs: Math.round(nextRemindAtMs),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `users/${ownerUid}/reminders/${reminderId}`);
  }
}

export async function dismissMessageReminder(ownerUid: string, reminderId: string): Promise<void> {
  try {
    await updateDoc(doc(db, 'users', ownerUid, 'reminders', reminderId), {
      status: 'dismissed',
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `users/${ownerUid}/reminders/${reminderId}`);
  }
}

export async function deleteMessageReminder(ownerUid: string, reminderId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'users', ownerUid, 'reminders', reminderId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `users/${ownerUid}/reminders/${reminderId}`);
  }
}

export function formatReminderTime(ms: number): string {
  const date = new Date(ms);
  const now = new Date();
  const isToday = date.toDateString() === now.toDateString();
  const tomorrow = new Date(now);
  tomorrow.setDate(now.getDate() + 1);
  const isTomorrow = date.toDateString() === tomorrow.toDateString();
  const timeStr = date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  if (isToday) return `Today at ${timeStr}`;
  if (isTomorrow) return `Tomorrow at ${timeStr}`;
  return `${date.toLocaleDateString([], { month: 'short', day: 'numeric' })} at ${timeStr}`;
}
