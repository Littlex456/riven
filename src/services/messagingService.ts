import {
  arrayUnion,
  collection,
  deleteDoc,
  deleteField,
  doc,
  getDoc,
  getDocs,
  increment,
  limit,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  startAfter,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
  type QueryDocumentSnapshot,
  type Unsubscribe,
} from 'firebase/firestore';
import { apiRequest } from '../lib/api/client';
import { db } from '../lib/firebase/client';
import { handleFirestoreError, OperationType } from '../lib/firebase/errorHandler';
import {
  ALLOWED_DISAPPEARING_SECONDS,
  ALLOWED_REACTION_EMOJIS,
  extractFirstHttpUrl,
  MAX_MESSAGE_LENGTH,
  MESSAGE_PAGE_SIZE,
} from '../lib/validation/primitives';
import { deleteAttachmentDocIfOwned } from './attachmentService';
import { dispatchNotification } from './notificationService';
import type {
  Conversation,
  ConversationMember,
  ConversationReceipt,
  DirectPair,
  GroupRole,
  InboxNotificationPreference,
  LinkPreview,
  Message,
  MessageAttachmentRef,
  MessageBookmark,
  MessageEditHistoryItem,
  MessageForwardSource,
  MessageReaction,
  MessageReplyPreview,
  MessageRequest,
  MessageTranslationRecord,
  MessageType,
  PublicUser,
  ScheduledMessage,
  UserInboxState,
} from '../types/domain';

export interface InboxConversationItem {
  conversation: Conversation;
  membership: ConversationMember;
  inboxState: UserInboxState | null;
  peerUser: PublicUser | null;
  unread: boolean;
}

export interface PaginatedMessagesResult {
  messages: Message[];
  lastDoc: QueryDocumentSnapshot | null;
  hasMore: boolean;
}

const profileCache = new Map<string, PublicUser>();

export function clearMessagingProfileCache(): void {
  profileCache.clear();
}

function randomHexId(prefix: string): string {
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  return `${prefix}_${Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')}`;
}

export function createClientMessageId(): string {
  return randomHexId('msg');
}

export function buildPairKey(uidA: string, uidB: string): string {
  return uidA < uidB ? `${uidA}__${uidB}` : `${uidB}__${uidA}`;
}

export function timestampToMillis(val: unknown): number {
  if (val && typeof val === 'object' && 'toMillis' in val && typeof (val as { toMillis: unknown }).toMillis === 'function') {
    return (val as { toMillis: () => number }).toMillis();
  }
  if (val instanceof Timestamp) return val.toMillis();
  if (typeof val === 'string') {
    const ms = Date.parse(val);
    return Number.isNaN(ms) ? 0 : ms;
  }
  return 0;
}

export async function fetchCachedPublicUser(uid: string): Promise<PublicUser | null> {
  if (!uid) return null;
  const cached = profileCache.get(uid);
  if (cached) return cached;
  try {
    const snap = await getDoc(doc(db, 'users', uid));
    if (!snap.exists()) return null;
    const data = snap.data() as PublicUser;
    profileCache.set(uid, data);
    return data;
  } catch {
    return null;
  }
}

export async function fetchConversationById(conversationId: string): Promise<Conversation | null> {
  if (!conversationId) return null;
  try {
    const snap = await getDoc(doc(db, 'conversations', conversationId));
    if (!snap.exists()) return null;
    return snap.data() as Conversation;
  } catch {
    return null;
  }
}

export async function resolvePublicUserByIdentifier(identifier: string): Promise<PublicUser | null> {
  const raw = identifier.trim();
  if (!raw) return null;

  const upper = raw.toUpperCase();
  if (/^RVN-[A-Z0-9]{6,12}$/.test(upper)) {
    const snap = await getDoc(doc(db, 'publicIds', upper));
    if (!snap.exists()) return null;
    const uid = String(snap.data()?.uid ?? '');
    return fetchCachedPublicUser(uid);
  }

  const handle = (raw.startsWith('@') ? raw.slice(1) : raw).toLowerCase();
  if (/^[a-z0-9_]{3,24}$/.test(handle)) {
    const snap = await getDoc(doc(db, 'usernames', handle));
    if (!snap.exists() || snap.data()?.status !== 'active') return null;
    const uid = String(snap.data()?.uid ?? '');
    return fetchCachedPublicUser(uid);
  }

  return null;
}

export async function fetchSafeLinkPreview(url: string): Promise<LinkPreview | null> {
  try {
    const res = await apiRequest<{ preview: LinkPreview }>('/api/messaging/link-preview', {
      method: 'POST',
      body: JSON.stringify({ url }),
    });
    return res.preview ?? null;
  } catch {
    return null;
  }
}

export async function openOrCreateDirectConversation(
  callerUid: string,
  targetUid: string
): Promise<string> {
  if (callerUid === targetUid) {
    throw new Error('You cannot start a direct conversation with yourself.');
  }

  const pairKey = buildPairKey(callerUid, targetUid);
  const [userA, userB] = callerUid < targetUid ? [callerUid, targetUid] : [targetUid, callerUid];

  try {
    return await runTransaction(db, async (tx) => {
      const pairRef = doc(db, 'directPairs', pairKey);
      const pairSnap = await tx.get(pairRef);
      if (pairSnap.exists()) {
        const existing = pairSnap.data() as DirectPair;
        return existing.conversationId;
      }

      const conversationId = randomHexId('conv');
      const convRef = doc(db, 'conversations', conversationId);
      const memberARef = doc(db, 'conversationMembers', `${conversationId}_${userA}`);
      const memberBRef = doc(db, 'conversationMembers', `${conversationId}_${userB}`);
      const inboxRef = doc(db, 'userInboxStates', `${callerUid}_${conversationId}`);

      tx.set(pairRef, {
        pairKey,
        conversationId,
        userA,
        userB,
        createdAt: serverTimestamp(),
      });

      tx.set(convRef, {
        id: conversationId,
        type: 'direct',
        directKey: pairKey,
        participantA: userA,
        participantB: userB,
        title: '',
        description: '',
        photoURL: '',
        createdBy: callerUid,
        ownerUid: '',
        memberCount: 2,
        announcement: '',
        announcementBy: '',
        onlyAdminsCanPost: false,
        onlyAdminsCanInvite: false,
        lastMessageId: '',
        lastMessagePreview: 'Conversation started',
        lastMessageSenderId: '',
        lastMessageAt: serverTimestamp(),
        status: 'active',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      tx.set(memberARef, {
        id: `${conversationId}_${userA}`,
        conversationId,
        userId: userA,
        role: 'member',
        membershipStatus: 'active',
        addedBy: callerUid,
        joinedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      tx.set(memberBRef, {
        id: `${conversationId}_${userB}`,
        conversationId,
        userId: userB,
        role: 'member',
        membershipStatus: 'active',
        addedBy: callerUid,
        joinedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      tx.set(inboxRef, {
        userId: callerUid,
        conversationId,
        muted: false,
        archived: false,
        pinned: false,
        notificationPreference: 'all',
        lastReadMessageId: '',
        lastReadAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      return conversationId;
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `directPairs/${pairKey}`);
  }
}

export async function createGroupConversation(params: {
  ownerUid: string;
  ownerDisplayName: string;
  title: string;
  description: string;
  photoURL: string;
  memberUids: string[];
}): Promise<string> {
  const cleanTitle = params.title.trim().slice(0, 80);
  const cleanDesc = params.description.trim().slice(0, 400);
  const uniqueOtherUids = Array.from(
    new Set(params.memberUids.filter((id) => Boolean(id) && id !== params.ownerUid))
  ).slice(0, 49);

  const conversationId = randomHexId('conv');
  const systemMessageId = createClientMessageId();
  const previewText = `${params.ownerDisplayName} created "${cleanTitle}"`;

  try {
    const batch = writeBatch(db);

    batch.set(doc(db, 'conversations', conversationId), {
      id: conversationId,
      type: 'group',
      directKey: '',
      participantA: '',
      participantB: '',
      title: cleanTitle,
      description: cleanDesc,
      photoURL: params.photoURL.trim(),
      createdBy: params.ownerUid,
      ownerUid: params.ownerUid,
      memberCount: 1 + uniqueOtherUids.length,
      announcement: '',
      announcementBy: '',
      onlyAdminsCanPost: false,
      onlyAdminsCanInvite: false,
      lastMessageId: systemMessageId,
      lastMessagePreview: previewText.slice(0, 240),
      lastMessageSenderId: params.ownerUid,
      lastMessageAt: serverTimestamp(),
      status: 'active',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    batch.set(doc(db, 'conversationMembers', `${conversationId}_${params.ownerUid}`), {
      id: `${conversationId}_${params.ownerUid}`,
      conversationId,
      userId: params.ownerUid,
      role: 'owner',
      membershipStatus: 'active',
      addedBy: params.ownerUid,
      joinedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    for (const memberUid of uniqueOtherUids) {
      batch.set(doc(db, 'conversationMembers', `${conversationId}_${memberUid}`), {
        id: `${conversationId}_${memberUid}`,
        conversationId,
        userId: memberUid,
        role: 'member',
        membershipStatus: 'active',
        addedBy: params.ownerUid,
        joinedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    batch.set(doc(db, 'userInboxStates', `${params.ownerUid}_${conversationId}`), {
      userId: params.ownerUid,
      conversationId,
      muted: false,
      archived: false,
      pinned: false,
      notificationPreference: 'all',
      lastReadMessageId: systemMessageId,
      lastReadAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    batch.set(doc(db, 'conversations', conversationId, 'messages', systemMessageId), {
      id: systemMessageId,
      conversationId,
      senderId: params.ownerUid,
      type: 'system',
      text: previewText,
      edited: false,
      deleted: false,
      deletedForUids: [],
      memoryInvalidated: false,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    await batch.commit();

    for (const memberUid of uniqueOtherUids) {
      void dispatchNotification({
        recipientUid: memberUid,
        senderUid: params.ownerUid,
        type: 'group_invite',
        title: cleanTitle,
        body: `${params.ownerDisplayName} added you to ${cleanTitle}.`,
        conversationId,
        referenceId: conversationId,
      });
    }

    return conversationId;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `conversations/${conversationId}`);
  }
}

export function subscribeInboxConversations(
  uid: string,
  onUpdate: (items: InboxConversationItem[]) => void
): Unsubscribe {
  const memberMap = new Map<string, ConversationMember>();
  const inboxStateMap = new Map<string, UserInboxState>();
  const conversationMap = new Map<string, Conversation>();
  const peerMap = new Map<string, PublicUser | null>();
  const convUnsubs = new Map<string, Unsubscribe>();
  let disposed = false;

  const emit = () => {
    if (disposed) return;
    const items: InboxConversationItem[] = [];
    for (const [convId, membership] of memberMap.entries()) {
      if (membership.membershipStatus !== 'active') continue;
      const conv = conversationMap.get(convId);
      if (!conv || conv.status !== 'active') continue;

      const inboxState = inboxStateMap.get(convId) ?? null;
      const peerUid =
        conv.type === 'direct'
          ? conv.participantA === uid
            ? conv.participantB
            : conv.participantA
          : '';
      const peerUser = peerUid ? peerMap.get(peerUid) ?? null : null;

      const lastMsgMs = timestampToMillis(conv.lastMessageAt);
      const lastReadMs = inboxState ? timestampToMillis(inboxState.lastReadAt) : 0;
      const unread =
        Boolean(conv.lastMessageId) &&
        conv.lastMessageSenderId !== uid &&
        conv.lastMessageId !== (inboxState?.lastReadMessageId ?? '') &&
        lastMsgMs > lastReadMs;

      items.push({
        conversation: conv,
        membership,
        inboxState,
        peerUser,
        unread,
      });
    }

    items.sort((a, b) => {
      const aPinned = a.inboxState?.pinned ? 1 : 0;
      const bPinned = b.inboxState?.pinned ? 1 : 0;
      if (aPinned !== bPinned) return bPinned - aPinned;
      return timestampToMillis(b.conversation.lastMessageAt) - timestampToMillis(a.conversation.lastMessageAt);
    });

    onUpdate(items);
  };

  const syncPeer = (conv: Conversation) => {
    if (conv.type !== 'direct') return;
    const peerUid = conv.participantA === uid ? conv.participantB : conv.participantA;
    if (!peerUid || peerMap.has(peerUid)) return;
    peerMap.set(peerUid, null);
    void fetchCachedPublicUser(peerUid).then((u) => {
      peerMap.set(peerUid, u);
      emit();
    });
  };

  const membersQuery = query(
    collection(db, 'conversationMembers'),
    where('userId', '==', uid),
    limit(100)
  );
  const statesQuery = query(
    collection(db, 'userInboxStates'),
    where('userId', '==', uid),
    limit(100)
  );

  const unsubMembers = onSnapshot(
    membersQuery,
    (snap) => {
      const nextActiveIds = new Set<string>();
      memberMap.clear();
      snap.docs.forEach((docSnap) => {
        const m = docSnap.data() as ConversationMember;
        memberMap.set(m.conversationId, m);
        if (m.membershipStatus === 'active') {
          nextActiveIds.add(m.conversationId);
        }
      });

      // Clean removed/left subscriptions
      for (const [convId, unsub] of convUnsubs.entries()) {
        if (!nextActiveIds.has(convId)) {
          unsub();
          convUnsubs.delete(convId);
          conversationMap.delete(convId);
        }
      }

      // Attach listeners for newly active conversations
      for (const convId of nextActiveIds) {
        if (!convUnsubs.has(convId)) {
          const unsubConv = onSnapshot(
            doc(db, 'conversations', convId),
            (convSnap) => {
              if (convSnap.exists()) {
                const conv = convSnap.data() as Conversation;
                conversationMap.set(convId, conv);
                syncPeer(conv);
              } else {
                conversationMap.delete(convId);
              }
              emit();
            },
            () => {
              conversationMap.delete(convId);
              emit();
            }
          );
          convUnsubs.set(convId, unsubConv);
        }
      }

      emit();
    },
    (err) => {
      handleFirestoreError(err, OperationType.LIST, 'conversationMembers');
    }
  );

  const unsubStates = onSnapshot(
    statesQuery,
    (snap) => {
      inboxStateMap.clear();
      snap.docs.forEach((docSnap) => {
        const state = docSnap.data() as UserInboxState;
        inboxStateMap.set(state.conversationId, state);
      });
      emit();
    },
    (err) => {
      handleFirestoreError(err, OperationType.LIST, 'userInboxStates');
    }
  );

  return () => {
    disposed = true;
    unsubMembers();
    unsubStates();
    for (const unsub of convUnsubs.values()) {
      unsub();
    }
    convUnsubs.clear();
  };
}

export function subscribeConversationMessagesPage(
  conversationId: string,
  pageSize: number = MESSAGE_PAGE_SIZE,
  onUpdate: (result: PaginatedMessagesResult) => void,
  onPermissionError?: (message: string) => void
): Unsubscribe {
  const q = query(
    collection(db, 'conversations', conversationId, 'messages'),
    orderBy('createdAt', 'desc'),
    limit(pageSize)
  );

  return onSnapshot(
    q,
    (snap) => {
      const docs = snap.docs;
      const messages = docs.map((d) => d.data() as Message).reverse();
      onUpdate({
        messages,
        lastDoc: docs.length > 0 ? docs[docs.length - 1] : null,
        hasMore: docs.length >= pageSize,
      });
    },
    (err) => {
      if (onPermissionError) {
        onPermissionError('You no longer have access to this conversation.');
      } else {
        handleFirestoreError(err, OperationType.LIST, `conversations/${conversationId}/messages`);
      }
    }
  );
}

export async function loadOlderConversationMessages(
  conversationId: string,
  cursorDoc: QueryDocumentSnapshot,
  pageSize: number = MESSAGE_PAGE_SIZE
): Promise<PaginatedMessagesResult> {
  try {
    const q = query(
      collection(db, 'conversations', conversationId, 'messages'),
      orderBy('createdAt', 'desc'),
      startAfter(cursorDoc),
      limit(pageSize)
    );
    const snap = await getDocs(q);
    const docs = snap.docs;
    return {
      messages: docs.map((d) => d.data() as Message).reverse(),
      lastDoc: docs.length > 0 ? docs[docs.length - 1] : null,
      hasMore: docs.length >= pageSize,
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, `conversations/${conversationId}/messages`);
  }
}

export function subscribeConversationReactions(
  conversationId: string,
  onUpdate: (byMessageId: Map<string, MessageReaction[]>) => void
): Unsubscribe {
  const q = query(collection(db, 'conversations', conversationId, 'reactions'), limit(300));
  return onSnapshot(
    q,
    (snap) => {
      const grouped = new Map<string, MessageReaction[]>();
      snap.docs.forEach((docSnap) => {
        const reaction = docSnap.data() as MessageReaction;
        const arr = grouped.get(reaction.messageId) ?? [];
        arr.push(reaction);
        grouped.set(reaction.messageId, arr);
      });
      onUpdate(grouped);
    },
    () => {
      onUpdate(new Map());
    }
  );
}

export function subscribeConversationReceipts(
  conversationId: string,
  onUpdate: (receipts: ConversationReceipt[]) => void
): Unsubscribe {
  const q = query(collection(db, 'conversations', conversationId, 'receipts'), limit(100));
  return onSnapshot(
    q,
    (snap) => {
      onUpdate(snap.docs.map((d) => d.data() as ConversationReceipt));
    },
    () => {
      onUpdate([]);
    }
  );
}

export function subscribeGroupMembers(
  conversationId: string,
  onUpdate: (members: ConversationMember[]) => void
): Unsubscribe {
  const q = query(
    collection(db, 'conversationMembers'),
    where('conversationId', '==', conversationId),
    limit(150)
  );
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs
        .map((d) => d.data() as ConversationMember)
        .filter((m) => m.membershipStatus === 'active');
      const roleRank: Record<GroupRole, number> = { owner: 0, admin: 1, member: 2 };
      list.sort((a, b) => roleRank[a.role] - roleRank[b.role]);
      onUpdate(list);
    },
    () => {
      onUpdate([]);
    }
  );
}

export async function sendConversationMessage(params: {
  messageId?: string;
  conversation: Conversation;
  senderUid: string;
  senderName: string;
  type: MessageType;
  text: string;
  attachment?: MessageAttachmentRef;
  replyTo?: MessageReplyPreview;
  forwardedFrom?: MessageForwardSource;
  skipLinkPreview?: boolean;
  readReceiptsEnabled: boolean;
  activeMemberUids?: string[];
  existingInboxState?: UserInboxState | null;
  isWhisper?: boolean;
  whisperPolicy?: 'once' | 'timed' | 'expiry';
  whisperViewSeconds?: number;
  whisperExpirySeconds?: number;
  isReveal?: boolean;
  revealOnce?: boolean;
}): Promise<string> {
  const messageId = params.messageId || createClientMessageId();
  const cleanText = params.text.trim();

  if (cleanText.length > MAX_MESSAGE_LENGTH) {
    throw new Error(`Messages must be ${MAX_MESSAGE_LENGTH} characters or fewer.`);
  }
  if (!cleanText && !params.attachment) {
    throw new Error('Cannot send an empty message.');
  }

  const isWhisper = Boolean(params.isWhisper);
  const isReveal = !isWhisper && Boolean(params.isReveal);

  let effectiveType = params.type;
  let linkPreview: LinkPreview | undefined;
  const detectedUrl = cleanText ? extractFirstHttpUrl(cleanText) : null;
  if (
    !isWhisper &&
    !isReveal &&
    !params.skipLinkPreview &&
    !params.attachment &&
    detectedUrl &&
    effectiveType === 'text'
  ) {
    const preview = await fetchSafeLinkPreview(detectedUrl);
    if (preview) {
      linkPreview = preview;
      effectiveType = 'link';
    }
  }

  const previewSummary = isWhisper
    ? 'Whisper message'
    : isReveal
      ? 'Hidden message · Tap to reveal'
      : cleanText
        ? cleanText.slice(0, 200)
        : params.attachment?.kind === 'image'
          ? 'Sent an image'
          : params.attachment?.kind === 'video'
            ? 'Sent a video'
            : params.attachment?.kind === 'voice'
              ? 'Sent a voice message'
              : params.attachment?.kind === 'audio'
                ? 'Sent an audio file'
                : `Sent ${params.attachment?.fileName ?? 'a file'}`;

  const disappearingSec =
    effectiveType !== 'system' &&
    typeof params.conversation.disappearingDurationSec === 'number' &&
    ALLOWED_DISAPPEARING_SECONDS.has(params.conversation.disappearingDurationSec)
      ? params.conversation.disappearingDurationSec
      : null;

  const whisperExpiryMs =
    isWhisper && params.whisperPolicy === 'expiry' && params.whisperExpirySeconds
      ? Math.max(60, Math.min(86400 * 7, params.whisperExpirySeconds)) * 1000
      : null;

  try {
    const inboxStateRef = doc(db, 'userInboxStates', `${params.senderUid}_${params.conversation.id}`);
    let hasExistingInboxState = Boolean(params.existingInboxState);
    if (params.existingInboxState === undefined) {
      const existingSnap = await getDoc(inboxStateRef);
      hasExistingInboxState = existingSnap.exists();
    }

    const batch = writeBatch(db);
    const msgRef = doc(db, 'conversations', params.conversation.id, 'messages', messageId);

    const expiresAtTs = whisperExpiryMs
      ? Timestamp.fromMillis(Date.now() + whisperExpiryMs)
      : disappearingSec
        ? Timestamp.fromMillis(Date.now() + disappearingSec * 1000)
        : null;

    batch.set(msgRef, {
      id: messageId,
      conversationId: params.conversation.id,
      senderId: params.senderUid,
      type: effectiveType,
      text: cleanText,
      ...(params.attachment ? { attachment: params.attachment } : {}),
      ...(linkPreview ? { linkPreview } : {}),
      ...(params.replyTo ? { replyToMessageId: params.replyTo.messageId, replyPreview: params.replyTo } : {}),
      ...(params.forwardedFrom ? { forwardedFrom: params.forwardedFrom } : {}),
      ...(disappearingSec ? { disappearingDurationSec: disappearingSec } : {}),
      ...(expiresAtTs ? { expiresAt: expiresAtTs } : {}),
      ...(isWhisper
        ? {
            isWhisper: true,
            whisperPolicy: params.whisperPolicy ?? 'once',
            ...(params.whisperPolicy === 'timed'
              ? { whisperViewSeconds: Math.max(3, Math.min(60, Math.round(params.whisperViewSeconds ?? 10))) }
              : {}),
            whisperOpenedByUids: [],
          }
        : {}),
      ...(isReveal
        ? {
            isReveal: true,
            revealOnce: Boolean(params.revealOnce),
            revealOpenedByUids: [],
          }
        : {}),
      edited: false,
      deleted: false,
      deletedForUids: [],
      memoryInvalidated: false,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    batch.update(doc(db, 'conversations', params.conversation.id), {
      lastMessageId: messageId,
      lastMessagePreview: previewSummary.slice(0, 240),
      lastMessageSenderId: params.senderUid,
      lastMessageAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    if (!hasExistingInboxState) {
      batch.set(inboxStateRef, {
        userId: params.senderUid,
        conversationId: params.conversation.id,
        muted: false,
        archived: false,
        pinned: false,
        notificationPreference: 'all',
        lastReadMessageId: messageId,
        lastReadAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      batch.update(inboxStateRef, {
        lastReadMessageId: messageId,
        lastReadAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    const receiptRef = doc(db, 'conversations', params.conversation.id, 'receipts', params.senderUid);
    batch.set(
      receiptRef,
      {
        uid: params.senderUid,
        conversationId: params.conversation.id,
        readReceiptsEnabled: params.readReceiptsEnabled,
        lastDeliveredAt: serverTimestamp(),
        ...(params.readReceiptsEnabled
          ? { lastReadAt: serverTimestamp(), lastReadMessageId: messageId }
          : { lastReadAt: deleteField(), lastReadMessageId: deleteField() }),
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );

    await batch.commit();

    // Dispatch in-app notifications to recipients
    const recipients =
      params.conversation.type === 'direct'
        ? [
            params.conversation.participantA === params.senderUid
              ? params.conversation.participantB
              : params.conversation.participantA,
          ]
        : (params.activeMemberUids ?? []).filter((id) => id !== params.senderUid);

    const mentionMatches = cleanText.match(/@[a-z0-9_]{3,24}/gi) ?? [];
    const notifType =
      params.conversation.type === 'group' && mentionMatches.length > 0
        ? 'group_mention'
        : 'message';

    const title =
      params.conversation.type === 'group'
        ? `${params.senderName} in ${params.conversation.title}`
        : params.senderName;

    for (const recipientUid of recipients.slice(0, 30)) {
      void dispatchNotification({
        recipientUid,
        senderUid: params.senderUid,
        type: notifType,
        title,
        body: previewSummary,
        conversationId: params.conversation.id,
        referenceId: messageId,
      });
    }

    return messageId;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `conversations/${params.conversation.id}/messages/${messageId}`);
  }
}

export async function editConversationMessage(params: {
  conversation: Conversation;
  messageId: string;
  nextText: string;
  editorUid?: string;
  previousText?: string;
}): Promise<void> {
  const clean = params.nextText.trim();
  if (!clean || clean.length > MAX_MESSAGE_LENGTH) {
    throw new Error(`Edited message must be 1 to ${MAX_MESSAGE_LENGTH} characters.`);
  }

  let nextPreview: LinkPreview | undefined;
  const detectedUrl = extractFirstHttpUrl(clean);
  if (detectedUrl) {
    nextPreview = (await fetchSafeLinkPreview(detectedUrl)) ?? undefined;
  }

  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'conversations', params.conversation.id, 'messages', params.messageId), {
      text: clean,
      linkPreview: nextPreview ?? deleteField(),
      edited: true,
      editedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    if (params.editorUid && typeof params.previousText === 'string' && params.previousText !== clean) {
      const editId = randomHexId('edt');
      batch.set(
        doc(db, 'conversations', params.conversation.id, 'messages', params.messageId, 'editHistory', editId),
        {
          id: editId,
          messageId: params.messageId,
          conversationId: params.conversation.id,
          editorUid: params.editorUid,
          previousText: params.previousText.slice(0, MAX_MESSAGE_LENGTH),
          newText: clean.slice(0, MAX_MESSAGE_LENGTH),
          editedAt: serverTimestamp(),
        }
      );
    }

    if (params.conversation.lastMessageId === params.messageId) {
      batch.update(doc(db, 'conversations', params.conversation.id), {
        lastMessagePreview: clean.slice(0, 240),
        updatedAt: serverTimestamp(),
      });
    }
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `conversations/${params.conversation.id}/messages/${params.messageId}`);
  }
}

export async function deleteMessageForEveryone(
  conversation: Conversation,
  messageId: string,
  attachmentId?: string
): Promise<void> {
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'conversations', conversation.id, 'messages', messageId), {
      text: '',
      attachment: deleteField(),
      linkPreview: deleteField(),
      replyPreview: deleteField(),
      transcriptionText: deleteField(),
      transcriptionLanguage: deleteField(),
      transcriptionStatus: deleteField(),
      transcriptionError: deleteField(),
      transcriptionUpdatedAt: deleteField(),
      pinned: false,
      pinnedAt: deleteField(),
      pinnedBy: '',
      deleted: true,
      deletionType: 'for_everyone',
      deletedAt: serverTimestamp(),
      memoryInvalidated: true,
      updatedAt: serverTimestamp(),
    });

    if (conversation.lastMessageId === messageId) {
      batch.update(doc(db, 'conversations', conversation.id), {
        lastMessagePreview: 'Message deleted',
        updatedAt: serverTimestamp(),
      });
    }
    await batch.commit();

    if (attachmentId) {
      void deleteAttachmentDocIfOwned(conversation.id, attachmentId);
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `conversations/${conversation.id}/messages/${messageId}`);
  }
}

export async function deleteMessageForMe(
  conversationId: string,
  messageId: string,
  uid: string
): Promise<void> {
  try {
    await updateDoc(doc(db, 'conversations', conversationId, 'messages', messageId), {
      deletedForUids: arrayUnion(uid),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `conversations/${conversationId}/messages/${messageId}`);
  }
}

export async function toggleMessageReaction(
  conversationId: string,
  messageId: string,
  uid: string,
  emoji: string,
  currentUserEmojis: string[]
): Promise<void> {
  if (!(ALLOWED_REACTION_EMOJIS as readonly string[]).includes(emoji)) {
    throw new Error('Unsupported reaction emoji.');
  }

  const reactionRef = doc(db, 'conversations', conversationId, 'reactions', `${messageId}_${uid}`);
  const exists = currentUserEmojis.includes(emoji);
  const nextEmojis = exists
    ? currentUserEmojis.filter((e) => e !== emoji)
    : [...currentUserEmojis, emoji].slice(0, 6);

  try {
    if (nextEmojis.length === 0) {
      await deleteDoc(reactionRef);
    } else {
      await setDoc(reactionRef, {
        messageId,
        userId: uid,
        emojis: nextEmojis,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `conversations/${conversationId}/reactions/${messageId}_${uid}`);
  }
}

export async function markConversationDeliveredAndRead(params: {
  conversationId: string;
  uid: string;
  latestMessageId: string;
  readReceiptsEnabled: boolean;
  existingInboxState?: UserInboxState | null;
}): Promise<void> {
  try {
    const batch = writeBatch(db);
    const inboxStateRef = doc(db, 'userInboxStates', `${params.uid}_${params.conversationId}`);

    if (!params.existingInboxState) {
      batch.set(inboxStateRef, {
        userId: params.uid,
        conversationId: params.conversationId,
        muted: false,
        archived: false,
        pinned: false,
        notificationPreference: 'all',
        lastReadMessageId: params.latestMessageId,
        lastReadAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      batch.update(inboxStateRef, {
        lastReadMessageId: params.latestMessageId,
        lastReadAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    const receiptRef = doc(db, 'conversations', params.conversationId, 'receipts', params.uid);
    batch.set(
      receiptRef,
      {
        uid: params.uid,
        conversationId: params.conversationId,
        readReceiptsEnabled: params.readReceiptsEnabled,
        lastDeliveredAt: serverTimestamp(),
        ...(params.readReceiptsEnabled && params.latestMessageId
          ? { lastReadAt: serverTimestamp(), lastReadMessageId: params.latestMessageId }
          : { lastReadAt: deleteField(), lastReadMessageId: deleteField() }),
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );

    await batch.commit();
  } catch {
    // Non-blocking background watermark update
  }
}

export async function updateConversationInboxFlags(params: {
  uid: string;
  conversationId: string;
  current: UserInboxState | null;
  patch: Partial<{
    muted: boolean;
    archived: boolean;
    pinned: boolean;
    notificationPreference: InboxNotificationPreference;
  }>;
}): Promise<void> {
  const ref = doc(db, 'userInboxStates', `${params.uid}_${params.conversationId}`);
  try {
    if (!params.current) {
      await setDoc(ref, {
        userId: params.uid,
        conversationId: params.conversationId,
        muted: params.patch.muted ?? false,
        archived: params.patch.archived ?? false,
        pinned: params.patch.pinned ?? false,
        notificationPreference: params.patch.notificationPreference ?? 'all',
        lastReadMessageId: '',
        lastReadAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, {
        ...params.patch,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `userInboxStates/${params.uid}_${params.conversationId}`);
  }
}

export async function setConversationReadState(params: {
  uid: string;
  conversationId: string;
  lastMessageId: string;
  current: UserInboxState | null;
  markAsRead: boolean;
}): Promise<void> {
  const ref = doc(db, 'userInboxStates', `${params.uid}_${params.conversationId}`);
  const readMessageId = params.markAsRead ? params.lastMessageId : '';
  const readAt = params.markAsRead ? serverTimestamp() : Timestamp.fromMillis(1000);
  try {
    if (!params.current) {
      await setDoc(ref, {
        userId: params.uid,
        conversationId: params.conversationId,
        muted: false,
        archived: false,
        pinned: false,
        notificationPreference: 'all',
        lastReadMessageId: readMessageId,
        lastReadAt: readAt,
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, {
        lastReadMessageId: readMessageId,
        lastReadAt: readAt,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `userInboxStates/${params.uid}_${params.conversationId}`);
  }
}

export async function updateGroupDetails(params: {
  conversationId: string;
  title: string;
  description: string;
  photoURL: string;
  onlyAdminsCanPost: boolean;
  onlyAdminsCanInvite: boolean;
}): Promise<void> {
  try {
    await updateDoc(doc(db, 'conversations', params.conversationId), {
      title: params.title.trim().slice(0, 80),
      description: params.description.trim().slice(0, 400),
      photoURL: params.photoURL.trim(),
      onlyAdminsCanPost: params.onlyAdminsCanPost,
      onlyAdminsCanInvite: params.onlyAdminsCanInvite,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `conversations/${params.conversationId}`);
  }
}

export async function postGroupAnnouncement(params: {
  conversationId: string;
  authorUid: string;
  authorName: string;
  announcement: string;
  activeMemberUids: string[];
  groupTitle: string;
}): Promise<void> {
  const clean = params.announcement.trim().slice(0, 500);
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'conversations', params.conversationId), {
      announcement: clean,
      announcementBy: clean ? params.authorUid : '',
      announcementUpdatedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    if (clean) {
      const msgId = createClientMessageId();
      batch.set(doc(db, 'conversations', params.conversationId, 'messages', msgId), {
        id: msgId,
        conversationId: params.conversationId,
        senderId: params.authorUid,
        type: 'system',
        text: `Announcement by ${params.authorName}: ${clean}`,
        edited: false,
        deleted: false,
        deletedForUids: [],
        memoryInvalidated: false,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    await batch.commit();

    if (clean) {
      for (const uid of params.activeMemberUids) {
        if (uid === params.authorUid) continue;
        void dispatchNotification({
          recipientUid: uid,
          senderUid: params.authorUid,
          type: 'community_announcement',
          title: `Announcement · ${params.groupTitle}`,
          body: clean.slice(0, 220),
          conversationId: params.conversationId,
          referenceId: params.conversationId,
        });
      }
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `conversations/${params.conversationId}`);
  }
}

export async function addGroupMember(params: {
  conversationId: string;
  groupTitle: string;
  actorUid: string;
  actorName: string;
  targetUid: string;
  targetName: string;
}): Promise<void> {
  const membershipId = `${params.conversationId}_${params.targetUid}`;
  const memberRef = doc(db, 'conversationMembers', membershipId);
  const convRef = doc(db, 'conversations', params.conversationId);
  const sysMsgId = createClientMessageId();

  try {
    const existing = await getDoc(memberRef);
    const batch = writeBatch(db);

    if (existing.exists()) {
      const data = existing.data() as ConversationMember;
      if (data.membershipStatus === 'active') {
        throw new Error(`${params.targetName} is already a member of this group.`);
      }
      batch.update(memberRef, {
        membershipStatus: 'active',
        role: 'member',
        addedBy: params.actorUid,
        removedAt: deleteField(),
        updatedAt: serverTimestamp(),
      });
    } else {
      batch.set(memberRef, {
        id: membershipId,
        conversationId: params.conversationId,
        userId: params.targetUid,
        role: 'member',
        membershipStatus: 'active',
        addedBy: params.actorUid,
        joinedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    batch.update(convRef, {
      memberCount: increment(1),
      updatedAt: serverTimestamp(),
    });

    batch.set(doc(db, 'conversations', params.conversationId, 'messages', sysMsgId), {
      id: sysMsgId,
      conversationId: params.conversationId,
      senderId: params.actorUid,
      type: 'system',
      text: `${params.actorName} added ${params.targetName} to the group.`,
      edited: false,
      deleted: false,
      deletedForUids: [],
      memoryInvalidated: false,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    await batch.commit();

    void dispatchNotification({
      recipientUid: params.targetUid,
      senderUid: params.actorUid,
      type: 'group_invite',
      title: params.groupTitle,
      body: `${params.actorName} added you to ${params.groupTitle}.`,
      conversationId: params.conversationId,
      referenceId: params.conversationId,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `conversationMembers/${membershipId}`);
  }
}

export async function removeGroupMember(params: {
  conversationId: string;
  actorUid: string;
  actorName: string;
  targetUid: string;
  targetName: string;
}): Promise<void> {
  const membershipId = `${params.conversationId}_${params.targetUid}`;
  const memberRef = doc(db, 'conversationMembers', membershipId);
  const sysMsgId = createClientMessageId();
  try {
    const existing = await getDoc(memberRef);
    if (!existing.exists() || existing.data()?.membershipStatus !== 'active') {
      throw new Error(`${params.targetName} is no longer an active member of this group.`);
    }
    const batch = writeBatch(db);
    batch.update(memberRef, {
      membershipStatus: 'removed',
      role: 'member',
      addedBy: params.actorUid,
      removedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.update(doc(db, 'conversations', params.conversationId), {
      memberCount: increment(-1),
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'conversations', params.conversationId, 'messages', sysMsgId), {
      id: sysMsgId,
      conversationId: params.conversationId,
      senderId: params.actorUid,
      type: 'system',
      text: `${params.actorName} removed ${params.targetName}.`,
      edited: false,
      deleted: false,
      deletedForUids: [],
      memoryInvalidated: false,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `conversationMembers/${membershipId}`);
  }
}

export async function setGroupMemberRole(params: {
  conversationId: string;
  targetUid: string;
  role: 'admin' | 'member';
}): Promise<void> {
  const membershipId = `${params.conversationId}_${params.targetUid}`;
  try {
    await updateDoc(doc(db, 'conversationMembers', membershipId), {
      role: params.role,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `conversationMembers/${membershipId}`);
  }
}

export async function transferGroupOwnership(params: {
  conversationId: string;
  currentOwnerUid: string;
  currentOwnerName: string;
  newOwnerUid: string;
  newOwnerName: string;
}): Promise<void> {
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'conversations', params.conversationId), {
      ownerUid: params.newOwnerUid,
      updatedAt: serverTimestamp(),
    });
    batch.update(doc(db, 'conversationMembers', `${params.conversationId}_${params.newOwnerUid}`), {
      role: 'owner',
      updatedAt: serverTimestamp(),
    });
    batch.update(doc(db, 'conversationMembers', `${params.conversationId}_${params.currentOwnerUid}`), {
      role: 'admin',
      updatedAt: serverTimestamp(),
    });
    const sysMsgId = createClientMessageId();
    batch.set(doc(db, 'conversations', params.conversationId, 'messages', sysMsgId), {
      id: sysMsgId,
      conversationId: params.conversationId,
      senderId: params.currentOwnerUid,
      type: 'system',
      text: `${params.currentOwnerName} transferred ownership to ${params.newOwnerName}.`,
      edited: false,
      deleted: false,
      deletedForUids: [],
      memoryInvalidated: false,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `conversations/${params.conversationId}`);
  }
}

export async function leaveGroupConversation(params: {
  conversationId: string;
  uid: string;
  displayName: string;
}): Promise<void> {
  const sysMsgId = createClientMessageId();
  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'conversations', params.conversationId, 'messages', sysMsgId), {
      id: sysMsgId,
      conversationId: params.conversationId,
      senderId: params.uid,
      type: 'system',
      text: `${params.displayName} left the group.`,
      edited: false,
      deleted: false,
      deletedForUids: [],
      memoryInvalidated: false,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.update(doc(db, 'conversationMembers', `${params.conversationId}_${params.uid}`), {
      membershipStatus: 'left',
      removedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.update(doc(db, 'conversations', params.conversationId), {
      memberCount: increment(-1),
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `conversationMembers/${params.conversationId}_${params.uid}`);
  }
}

export async function deleteGroupConversation(conversationId: string): Promise<void> {
  try {
    await updateDoc(doc(db, 'conversations', conversationId), {
      status: 'deleted',
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `conversations/${conversationId}`);
  }
}

export function subscribeIncomingMessageRequests(
  uid: string,
  onUpdate: (requests: MessageRequest[]) => void
): Unsubscribe {
  const q = query(
    collection(db, 'messageRequests'),
    where('recipientUid', '==', uid),
    limit(50)
  );
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs
        .map((d) => ({ id: d.id, ...(d.data() as Omit<MessageRequest, 'id'>) }))
        .filter((r) => r.status === 'pending')
        .sort((a, b) => timestampToMillis(b.createdAt) - timestampToMillis(a.createdAt));
      onUpdate(list);
    },
    (err) => {
      handleFirestoreError(err, OperationType.LIST, 'messageRequests');
    }
  );
}

export async function acceptMessageRequest(
  recipientUid: string,
  request: MessageRequest
): Promise<string> {
  const pairKey = buildPairKey(recipientUid, request.senderUid);
  const [userA, userB] =
    recipientUid < request.senderUid
      ? [recipientUid, request.senderUid]
      : [request.senderUid, recipientUid];

  try {
    return await runTransaction(db, async (tx) => {
      const pairRef = doc(db, 'directPairs', pairKey);
      const reqRef = doc(db, 'messageRequests', request.id);
      const [pairSnap, reqSnap] = await Promise.all([tx.get(pairRef), tx.get(reqRef)]);
      if (!reqSnap.exists() || reqSnap.data()?.status !== 'pending') {
        throw new Error('This message request has already been processed.');
      }

      let conversationId: string;
      const openingMsgId = createClientMessageId();

      if (pairSnap.exists()) {
        conversationId = (pairSnap.data() as DirectPair).conversationId;
        tx.update(doc(db, 'conversations', conversationId), {
          lastMessageId: openingMsgId,
          lastMessagePreview: request.initialMessagePreview.slice(0, 240),
          lastMessageSenderId: request.senderUid,
          lastMessageAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } else {
        conversationId = randomHexId('conv');
        const convRef = doc(db, 'conversations', conversationId);
        const memberARef = doc(db, 'conversationMembers', `${conversationId}_${userA}`);
        const memberBRef = doc(db, 'conversationMembers', `${conversationId}_${userB}`);
        const inboxRef = doc(db, 'userInboxStates', `${recipientUid}_${conversationId}`);

        tx.set(pairRef, {
          pairKey,
          conversationId,
          userA,
          userB,
          createdAt: serverTimestamp(),
        });

        tx.set(convRef, {
          id: conversationId,
          type: 'direct',
          directKey: pairKey,
          participantA: userA,
          participantB: userB,
          title: '',
          description: '',
          photoURL: '',
          createdBy: recipientUid,
          ownerUid: '',
          memberCount: 2,
          announcement: '',
          announcementBy: '',
          onlyAdminsCanPost: false,
          onlyAdminsCanInvite: false,
          lastMessageId: openingMsgId,
          lastMessagePreview: request.initialMessagePreview.slice(0, 240),
          lastMessageSenderId: request.senderUid,
          lastMessageAt: serverTimestamp(),
          status: 'active',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });

        tx.set(memberARef, {
          id: `${conversationId}_${userA}`,
          conversationId,
          userId: userA,
          role: 'member',
          membershipStatus: 'active',
          addedBy: recipientUid,
          joinedAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });

        tx.set(memberBRef, {
          id: `${conversationId}_${userB}`,
          conversationId,
          userId: userB,
          role: 'member',
          membershipStatus: 'active',
          addedBy: recipientUid,
          joinedAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });

        tx.set(inboxRef, {
          userId: recipientUid,
          conversationId,
          muted: false,
          archived: false,
          pinned: false,
          notificationPreference: 'all',
          lastReadMessageId: openingMsgId,
          lastReadAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }

      tx.set(doc(db, 'conversations', conversationId, 'messages', openingMsgId), {
        id: openingMsgId,
        conversationId,
        senderId: request.senderUid,
        type: 'text',
        text: request.initialMessagePreview,
        sourceRequestId: request.id,
        edited: false,
        deleted: false,
        deletedForUids: [],
        memoryInvalidated: false,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      tx.update(reqRef, {
        status: 'accepted',
        updatedAt: serverTimestamp(),
      });

      return conversationId;
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `messageRequests/${request.id}`);
  }
}

export async function declineMessageRequest(requestId: string): Promise<void> {
  try {
    await updateDoc(doc(db, 'messageRequests', requestId), {
      status: 'declined',
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `messageRequests/${requestId}`);
  }
}

// ---------- Part 5: Advanced Messaging & Conversation Tools ----------

export function isMessageExpiredClient(message: Message, nowMs = Date.now()): boolean {
  if (!message.expiresAt) return false;
  const ms = timestampToMillis(message.expiresAt);
  return ms > 0 && nowMs >= ms;
}

export async function fetchConversationMessageById(
  conversationId: string,
  messageId: string
): Promise<Message | null> {
  if (!conversationId || !messageId) return null;
  try {
    const snap = await getDoc(doc(db, 'conversations', conversationId, 'messages', messageId));
    if (!snap.exists()) return null;
    return snap.data() as Message;
  } catch {
    return null;
  }
}

export async function fetchMessageEditHistory(
  conversationId: string,
  messageId: string
): Promise<MessageEditHistoryItem[]> {
  try {
    const q = query(
      collection(db, 'conversations', conversationId, 'messages', messageId, 'editHistory'),
      orderBy('editedAt', 'desc'),
      limit(30)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as MessageEditHistoryItem);
  } catch (err) {
    handleFirestoreError(
      err,
      OperationType.LIST,
      `conversations/${conversationId}/messages/${messageId}/editHistory`
    );
  }
}

export async function pinOrUnpinMessage(params: {
  conversationId: string;
  messageId: string;
  pinned: boolean;
  actorUid: string;
}): Promise<void> {
  try {
    await updateDoc(doc(db, 'conversations', params.conversationId, 'messages', params.messageId), {
      pinned: params.pinned,
      pinnedBy: params.pinned ? params.actorUid : '',
      pinnedAt: params.pinned ? serverTimestamp() : deleteField(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(
      err,
      OperationType.UPDATE,
      `conversations/${params.conversationId}/messages/${params.messageId}`
    );
  }
}

export async function forwardMessageToConversations(params: {
  sourceConversation: Conversation;
  sourceMessage: Message;
  sourceSenderName: string;
  targetConversations: Conversation[];
  callerUid: string;
  callerName: string;
  readReceiptsEnabled: boolean;
}): Promise<{ forwarded: number; skipped: Array<{ conversationId: string; reason: string }> }> {
  if (params.sourceMessage.deleted || isMessageExpiredClient(params.sourceMessage)) {
    throw new Error('Deleted or expired messages cannot be forwarded.');
  }
  if (params.sourceMessage.type === 'system') {
    throw new Error('System messages cannot be forwarded.');
  }

  let forwarded = 0;
  const skipped: Array<{ conversationId: string; reason: string }> = [];

  for (const target of params.targetConversations) {
    if (target.status !== 'active') {
      skipped.push({ conversationId: target.id, reason: 'Conversation is not active.' });
      continue;
    }
    try {
      // Only forward eligible text/link content (do not bypass source attachment ACLs across conversations)
      const textToForward =
        params.sourceMessage.text.trim() ||
        params.sourceMessage.transcriptionText?.trim() ||
        (params.sourceMessage.attachment
          ? `[Shared ${params.sourceMessage.attachment.kind}: ${params.sourceMessage.attachment.fileName}]`
          : '');

      if (!textToForward) {
        skipped.push({ conversationId: target.id, reason: 'No forwardable content.' });
        continue;
      }

      const origMs = timestampToMillis(params.sourceMessage.createdAt);
      const forwardedFrom: MessageForwardSource = {
        messageId: params.sourceMessage.id,
        conversationId: params.sourceConversation.id,
        senderId: params.sourceMessage.senderId,
        senderName: params.sourceSenderName.slice(0, 80) || 'RIVEN user',
        forwardedByUid: params.callerUid,
        ...(origMs > 0 ? { originalCreatedAtIso: new Date(origMs).toISOString() } : {}),
      };

      await sendConversationMessage({
        conversation: target,
        senderUid: params.callerUid,
        senderName: params.callerName,
        type: 'text',
        text: textToForward.slice(0, MAX_MESSAGE_LENGTH),
        forwardedFrom,
        readReceiptsEnabled: params.readReceiptsEnabled,
      });
      forwarded += 1;
    } catch (err) {
      skipped.push({
        conversationId: target.id,
        reason: err instanceof Error ? err.message : 'Not permitted.',
      });
    }
  }

  return { forwarded, skipped };
}

export function subscribeBookmarks(
  uid: string,
  onUpdate: (bookmarks: MessageBookmark[]) => void
): Unsubscribe {
  const q = query(collection(db, 'users', uid, 'bookmarks'), limit(100));
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs
        .map((d) => d.data() as MessageBookmark)
        .sort((a, b) => timestampToMillis(b.createdAt) - timestampToMillis(a.createdAt));
      onUpdate(list);
    },
    () => {
      onUpdate([]);
    }
  );
}

export async function bookmarkMessage(params: {
  uid: string;
  conversation: Conversation;
  message: Message;
  senderName: string;
}): Promise<void> {
  const bookmarkId = `${params.conversation.id}_${params.message.id}`;
  const snippet = (
    params.message.text.trim() ||
    params.message.transcriptionText?.trim() ||
    (params.message.attachment ? `[${params.message.attachment.kind}] ${params.message.attachment.fileName}` : '')
  ).slice(0, 280);

  const convTitle =
    params.conversation.type === 'group' ? params.conversation.title || 'Group' : 'Direct chat';

  try {
    await setDoc(doc(db, 'users', params.uid, 'bookmarks', bookmarkId), {
      id: bookmarkId,
      ownerUid: params.uid,
      conversationId: params.conversation.id,
      conversationTitle: convTitle.slice(0, 120),
      messageId: params.message.id,
      senderId: params.message.senderId,
      senderName: (params.senderName || 'RIVEN user').slice(0, 80),
      type: params.message.type,
      textSnippet: snippet,
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `users/${params.uid}/bookmarks/${bookmarkId}`);
  }
}

export async function removeBookmark(uid: string, bookmarkId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'users', uid, 'bookmarks', bookmarkId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `users/${uid}/bookmarks/${bookmarkId}`);
  }
}

export async function updateDisappearingDuration(params: {
  conversationId: string;
  durationSec: number | null;
  actorUid: string;
}): Promise<void> {
  if (params.durationSec !== null && !ALLOWED_DISAPPEARING_SECONDS.has(params.durationSec)) {
    throw new Error('Unsupported disappearing message duration.');
  }
  try {
    await updateDoc(doc(db, 'conversations', params.conversationId), {
      disappearingDurationSec: params.durationSec,
      disappearingUpdatedBy: params.actorUid,
      disappearingUpdatedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `conversations/${params.conversationId}`);
  }
}

export function subscribeScheduledMessages(
  uid: string,
  onUpdate: (items: ScheduledMessage[]) => void
): Unsubscribe {
  const q = query(
    collection(db, 'scheduledMessages'),
    where('ownerUid', '==', uid),
    limit(60)
  );
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs
        .map((d) => d.data() as ScheduledMessage)
        .sort((a, b) => timestampToMillis(a.scheduledAtUtc) - timestampToMillis(b.scheduledAtUtc));
      onUpdate(list);
    },
    () => {
      onUpdate([]);
    }
  );
}

export async function createScheduledMessage(params: {
  ownerUid: string;
  conversationId: string;
  conversationTitle: string;
  text: string;
  scheduledAtMs: number;
  timezone: string;
}): Promise<string> {
  const cleanText = params.text.trim();
  if (!cleanText || cleanText.length > MAX_MESSAGE_LENGTH) {
    throw new Error(`Scheduled message must be 1 to ${MAX_MESSAGE_LENGTH} characters.`);
  }
  if (params.scheduledAtMs <= Date.now() + 10_000) {
    throw new Error('Choose a future date and time at least 1 minute from now.');
  }

  const id = randomHexId('sch');
  const idempotencyKey = `idemp_${id}_${Date.now()}`;
  try {
    await setDoc(doc(db, 'scheduledMessages', id), {
      id,
      ownerUid: params.ownerUid,
      conversationId: params.conversationId,
      conversationTitle: params.conversationTitle.slice(0, 120),
      type: 'text',
      text: cleanText,
      scheduledAtUtc: Timestamp.fromMillis(params.scheduledAtMs),
      timezone: params.timezone.slice(0, 64) || 'UTC',
      status: 'scheduled',
      idempotencyKey,
      attempts: 0,
      lastError: '',
      sentMessageId: '',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `scheduledMessages/${id}`);
  }
}

export async function updateScheduledMessage(params: {
  scheduledId: string;
  text: string;
  scheduledAtMs: number;
  timezone: string;
}): Promise<void> {
  const cleanText = params.text.trim();
  if (!cleanText || cleanText.length > MAX_MESSAGE_LENGTH) {
    throw new Error(`Scheduled message must be 1 to ${MAX_MESSAGE_LENGTH} characters.`);
  }
  if (params.scheduledAtMs <= Date.now() + 10_000) {
    throw new Error('Choose a future date and time.');
  }
  try {
    await updateDoc(doc(db, 'scheduledMessages', params.scheduledId), {
      text: cleanText,
      scheduledAtUtc: Timestamp.fromMillis(params.scheduledAtMs),
      timezone: params.timezone.slice(0, 64) || 'UTC',
      status: 'scheduled',
      lastError: '',
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `scheduledMessages/${params.scheduledId}`);
  }
}

export async function cancelScheduledMessage(scheduledId: string): Promise<void> {
  try {
    await updateDoc(doc(db, 'scheduledMessages', scheduledId), {
      status: 'cancelled',
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `scheduledMessages/${scheduledId}`);
  }
}

export async function deliverDueScheduledMessages(scheduledId?: string): Promise<{
  delivered: Array<{ scheduledId: string; messageId: string; status: 'sent' | 'failed'; error?: string }>;
}> {
  return apiRequest('/api/messaging/scheduled/deliver', {
    method: 'POST',
    body: JSON.stringify(scheduledId ? { scheduledId } : {}),
  });
}

export async function translateMessage(params: {
  conversationId: string;
  messageId: string;
  targetLanguage: string;
  forceRefresh?: boolean;
}): Promise<MessageTranslationRecord> {
  const res = await apiRequest<{
    translation: {
      messageId: string;
      conversationId: string;
      targetLanguage: string;
      sourceLanguage: string;
      translatedText: string;
      alreadyInTarget: boolean;
      provider: 'gemini';
      cached: boolean;
    };
  }>('/api/messaging/translate', {
    method: 'POST',
    body: JSON.stringify(params),
  });
  return {
    messageId: res.translation.messageId,
    conversationId: res.translation.conversationId,
    targetLanguage: res.translation.targetLanguage,
    sourceLanguage: res.translation.sourceLanguage,
    translatedText: res.translation.translatedText,
    alreadyInTarget: res.translation.alreadyInTarget,
    provider: 'gemini',
    translatedByUid: '',
    updatedAt: null,
  };
}

export async function transcribeVoiceMessage(params: {
  conversationId: string;
  messageId: string;
  forceRetry?: boolean;
}): Promise<{
  status: 'completed' | 'failed';
  transcriptionText: string;
  transcriptionLanguage: string;
  cached: boolean;
}> {
  return apiRequest('/api/messaging/transcribe', {
    method: 'POST',
    body: JSON.stringify(params),
  });
}

export async function sweepExpiredMessages(conversationId: string): Promise<{
  expiredCount: number;
  cleanedMessageIds: string[];
}> {
  return apiRequest('/api/messaging/disappearing/sweep', {
    method: 'POST',
    body: JSON.stringify({ conversationId }),
  });
}

export interface WhisperOpenPayload {
  messageId: string;
  conversationId: string;
  policy: 'once' | 'timed' | 'expiry';
  text: string;
  attachment?: {
    attachmentId: string;
    kind: string;
    fileName: string;
    mimeType: string;
    sizeBytes: number;
    downloadUrl?: string;
    thumbnailDataUrl?: string;
  };
  viewSeconds?: number;
  remainingSeconds?: number;
  consumedNow: boolean;
  isSender: boolean;
}

export async function openWhisperMessage(params: {
  conversationId: string;
  messageId: string;
}): Promise<WhisperOpenPayload> {
  return apiRequest('/api/messaging/whisper/open', {
    method: 'POST',
    body: JSON.stringify(params),
  });
}

export async function cleanupWhisperMessages(params: {
  conversationId: string;
  messageId?: string;
}): Promise<{ cleanedCount: number; cleanedMessageIds: string[] }> {
  return apiRequest('/api/messaging/whisper/cleanup', {
    method: 'POST',
    body: JSON.stringify(params),
  });
}

export async function openRevealMessage(params: {
  conversationId: string;
  messageId: string;
}): Promise<{
  messageId: string;
  text: string;
  revealOnce: boolean;
  revealedBefore: boolean;
}> {
  return apiRequest('/api/messaging/reveal/open', {
    method: 'POST',
    body: JSON.stringify(params),
  });
}
