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
  writeBatch,
} from 'firebase/firestore';
import { db } from '../lib/firebase/client';
import { handleFirestoreError, OperationType } from '../lib/firebase/errorHandler';
import type {
  ChatFolderRecord,
  ChatLabelRecord,
  ConversationOrgAssignment,
  LabelColorId,
} from '../types/domain';
import type { InboxConversationItem } from './messagingService';

function makeOrgId(prefix: string): string {
  const bytes = new Uint8Array(6);
  crypto.getRandomValues(bytes);
  return `${prefix}_${Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')}`;
}

export function subscribeUserFolders(
  uid: string,
  onUpdate: (folders: ChatFolderRecord[]) => void
): () => void {
  const q = query(collection(db, 'userFolders', uid, 'folders'), limit(30));
  return onSnapshot(
    q,
    (snap) => {
      const rows = snap.docs
        .map((d) => d.data() as ChatFolderRecord)
        .sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
      onUpdate(rows);
    },
    (err) => {
      handleFirestoreError(err, OperationType.LIST, `userFolders/${uid}/folders`);
    }
  );
}

export function subscribeUserLabels(
  uid: string,
  onUpdate: (labels: ChatLabelRecord[]) => void
): () => void {
  const q = query(collection(db, 'userFolders', uid, 'labels'), limit(30));
  return onSnapshot(
    q,
    (snap) => {
      const rows = snap.docs
        .map((d) => d.data() as ChatLabelRecord)
        .sort((a, b) => a.name.localeCompare(b.name));
      onUpdate(rows);
    },
    (err) => {
      handleFirestoreError(err, OperationType.LIST, `userFolders/${uid}/labels`);
    }
  );
}

export function subscribeUserAssignments(
  uid: string,
  onUpdate: (assignments: Record<string, ConversationOrgAssignment>) => void
): () => void {
  const q = query(collection(db, 'userFolders', uid, 'assignments'), limit(200));
  return onSnapshot(
    q,
    (snap) => {
      const map: Record<string, ConversationOrgAssignment> = {};
      snap.forEach((docSnap) => {
        const data = docSnap.data() as ConversationOrgAssignment;
        if (data?.conversationId) {
          map[data.conversationId] = {
            conversationId: data.conversationId,
            folderIds: Array.isArray(data.folderIds) ? data.folderIds : [],
            labelIds: Array.isArray(data.labelIds) ? data.labelIds : [],
            updatedAt: data.updatedAt,
          };
        }
      });
      onUpdate(map);
    },
    (err) => {
      handleFirestoreError(err, OperationType.LIST, `userFolders/${uid}/assignments`);
    }
  );
}

export async function createCustomFolder(
  uid: string,
  nameRaw: string,
  order: number
): Promise<ChatFolderRecord> {
  const name = nameRaw.trim().slice(0, 40);
  if (!name) throw new Error('Enter a folder name.');
  const id = makeOrgId('fld');
  const record = {
    id,
    name,
    order: Math.floor(order),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  try {
    await setDoc(doc(db, 'userFolders', uid, 'folders', id), record);
    return { id, name, order: Math.floor(order) };
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `userFolders/${uid}/folders/${id}`);
    throw err;
  }
}

export async function renameCustomFolder(
  uid: string,
  folder: ChatFolderRecord,
  nameRaw: string
): Promise<void> {
  const name = nameRaw.trim().slice(0, 40);
  if (!name) throw new Error('Enter a folder name.');
  try {
    await updateDoc(doc(db, 'userFolders', uid, 'folders', folder.id), {
      name,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `userFolders/${uid}/folders/${folder.id}`);
    throw err;
  }
}

/**
 * Deletes a custom folder and strips its reference from conversation assignments.
 * Never deletes or modifies actual conversations or messages.
 */
export async function deleteCustomFolder(
  uid: string,
  folderId: string,
  assignments: Record<string, ConversationOrgAssignment>
): Promise<void> {
  try {
    const batch = writeBatch(db);
    batch.delete(doc(db, 'userFolders', uid, 'folders', folderId));
    for (const [conversationId, assignment] of Object.entries(assignments)) {
      if (assignment.folderIds.includes(folderId)) {
        const nextFolderIds = assignment.folderIds.filter((id) => id !== folderId);
        if (nextFolderIds.length === 0 && assignment.labelIds.length === 0) {
          batch.delete(doc(db, 'userFolders', uid, 'assignments', conversationId));
        } else {
          batch.set(doc(db, 'userFolders', uid, 'assignments', conversationId), {
            conversationId,
            folderIds: nextFolderIds.slice(0, 20),
            labelIds: assignment.labelIds.slice(0, 20),
            updatedAt: serverTimestamp(),
          });
        }
      }
    }
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `userFolders/${uid}/folders/${folderId}`);
    throw err;
  }
}

export async function createCustomLabel(
  uid: string,
  nameRaw: string,
  color: LabelColorId
): Promise<ChatLabelRecord> {
  const name = nameRaw.trim().slice(0, 32);
  if (!name) throw new Error('Enter a label name.');
  const id = makeOrgId('lbl');
  const record = {
    id,
    name,
    color,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  try {
    await setDoc(doc(db, 'userFolders', uid, 'labels', id), record);
    return { id, name, color };
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `userFolders/${uid}/labels/${id}`);
    throw err;
  }
}

export async function deleteCustomLabel(
  uid: string,
  labelId: string,
  assignments: Record<string, ConversationOrgAssignment>
): Promise<void> {
  try {
    const batch = writeBatch(db);
    batch.delete(doc(db, 'userFolders', uid, 'labels', labelId));
    for (const [conversationId, assignment] of Object.entries(assignments)) {
      if (assignment.labelIds.includes(labelId)) {
        const nextLabelIds = assignment.labelIds.filter((id) => id !== labelId);
        if (assignment.folderIds.length === 0 && nextLabelIds.length === 0) {
          batch.delete(doc(db, 'userFolders', uid, 'assignments', conversationId));
        } else {
          batch.set(doc(db, 'userFolders', uid, 'assignments', conversationId), {
            conversationId,
            folderIds: assignment.folderIds.slice(0, 20),
            labelIds: nextLabelIds.slice(0, 20),
            updatedAt: serverTimestamp(),
          });
        }
      }
    }
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `userFolders/${uid}/labels/${labelId}`);
    throw err;
  }
}

export async function saveConversationOrgAssignment(params: {
  uid: string;
  conversationId: string;
  folderIds: string[];
  labelIds: string[];
}): Promise<void> {
  const { uid, conversationId } = params;
  const folderIds = Array.from(new Set(params.folderIds)).slice(0, 20);
  const labelIds = Array.from(new Set(params.labelIds)).slice(0, 20);
  const ref = doc(db, 'userFolders', uid, 'assignments', conversationId);
  try {
    if (folderIds.length === 0 && labelIds.length === 0) {
      await deleteDoc(ref).catch(() => undefined);
      return;
    }
    await setDoc(ref, {
      conversationId,
      folderIds,
      labelIds,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `userFolders/${uid}/assignments/${conversationId}`);
    throw err;
  }
}

export function matchesFolder(
  item: InboxConversationItem,
  folderId: string,
  assignment?: ConversationOrgAssignment
): boolean {
  const isArchived = item.inboxState?.archived === true;
  if (folderId === 'archived') return isArchived;
  if (isArchived) return false;

  if (folderId === 'all') return true;
  if (folderId === 'groups') return item.conversation.type === 'group';
  if (folderId === 'unread') return item.unread === true;
  if (folderId === 'personal') {
    return item.conversation.type === 'direct' || Boolean(assignment?.folderIds.includes('personal'));
  }
  if (folderId === 'work') {
    return Boolean(assignment?.folderIds.includes('work'));
  }
  return Boolean(assignment?.folderIds.includes(folderId));
}
