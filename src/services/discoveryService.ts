import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  increment,
  limit,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { apiRequest } from '../lib/api/client';
import { db } from '../lib/firebase/client';
import { handleFirestoreError, OperationType } from '../lib/firebase/errorHandler';
import type {
  BlockRecord,
  Community,
  Invitation,
  PersonSummary,
  ReportRecord,
  ReportReferenceType,
  SuggestedPerson,
} from '../types/domain';

export interface SearchResponse {
  people: PersonSummary[];
  communities: Community[];
}

export interface VerifiedInvitation {
  valid: boolean;
  alreadyClaimed: boolean;
  invitationId: string;
  type: 'profile' | 'community' | 'group';
  targetId: string;
  targetLabel: string;
  creatorUid: string;
  expiresAt: string;
  remainingUses: number;
}

export interface DirectPreflightResult {
  allowed: boolean;
  route?: 'direct' | 'request';
  existingConversationId?: string | null;
  pairKey?: string;
  reason?: string;
  target?: {
    uid: string;
    publicId: string;
    username: string;
    displayName: string;
    avatarUrl: string;
    firstMessageMode: string;
  } | null;
}

export function preflightDirectMessage(targetUid: string): Promise<DirectPreflightResult> {
  return apiRequest<DirectPreflightResult>('/api/messaging/direct/preflight', {
    method: 'POST',
    body: JSON.stringify({ targetUid }),
  });
}

export function searchDiscovery(
  searchQuery: string,
  filter: 'all' | 'people' | 'communities'
): Promise<SearchResponse> {
  return apiRequest<SearchResponse>('/api/discovery/search', {
    method: 'POST',
    body: JSON.stringify({ query: searchQuery, filter }),
  });
}

export function fetchPeopleSuggestions(): Promise<{ suggestions: SuggestedPerson[] }> {
  return apiRequest<{ suggestions: SuggestedPerson[] }>('/api/discovery/suggestions');
}

export async function sendFirstMessageRequest(
  senderUid: string,
  recipientUid: string,
  initialMessagePreview: string
): Promise<void> {
  try {
    await addDoc(collection(db, 'messageRequests'), {
      senderUid,
      recipientUid,
      initialMessagePreview: initialMessagePreview.trim(),
      status: 'pending',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, 'messageRequests');
  }
}

export async function blockUserAccount(
  blockerUid: string,
  blockedUid: string,
  reason = ''
): Promise<void> {
  const blockId = `${blockerUid}_${blockedUid}`;
  try {
    await setDoc(doc(db, 'blocks', blockId), {
      blockerUid,
      blockedUid,
      reason: reason.trim(),
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `blocks/${blockId}`);
  }
}

export async function unblockUserAccount(blockerUid: string, blockedUid: string): Promise<void> {
  const blockId = `${blockerUid}_${blockedUid}`;
  try {
    await deleteDoc(doc(db, 'blocks', blockId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `blocks/${blockId}`);
  }
}

export async function listMyBlocks(blockerUid: string): Promise<BlockRecord[]> {
  try {
    const q = query(
      collection(db, 'blocks'),
      where('blockerUid', '==', blockerUid),
      limit(100)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<BlockRecord, 'id'>) }));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'blocks');
  }
}

export async function submitAbuseReport(params: {
  reporterUid: string;
  reportedUid: string;
  reason: string;
  explanation: string;
  referenceType: ReportReferenceType;
  referenceId: string;
}): Promise<void> {
  try {
    const existingSnap = await getDocs(
      query(
        collection(db, 'reports'),
        where('reporterUid', '==', params.reporterUid),
        where('referenceType', '==', params.referenceType),
        where('referenceId', '==', params.referenceId),
        where('status', '==', 'open'),
        limit(1)
      )
    );
    if (!existingSnap.empty) {
      throw new Error('You already have an open report for this item. Our team will review it.');
    }

    await addDoc(collection(db, 'reports'), {
      reporterUid: params.reporterUid,
      reportedUid: params.reportedUid,
      reason: params.reason.trim(),
      explanation: params.explanation.trim(),
      referenceType: params.referenceType,
      referenceId: params.referenceId,
      status: 'open',
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    if (err instanceof Error && err.message.startsWith('You already have an open report')) {
      throw err;
    }
    handleFirestoreError(err, OperationType.CREATE, 'reports');
  }
}

export async function listMyReports(reporterUid: string): Promise<ReportRecord[]> {
  try {
    const q = query(
      collection(db, 'reports'),
      where('reporterUid', '==', reporterUid),
      limit(50)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<ReportRecord, 'id'>) }));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'reports');
  }
}

export async function createInvitationLink(params: {
  creatorUid: string;
  type: 'profile' | 'community' | 'group';
  targetId: string;
  targetLabel: string;
  recipientUid?: string;
  maxUses: number;
  expiresInHours: number;
}): Promise<{ invitation: Invitation; sharePath: string }> {
  const prepared = await apiRequest<{
    invitationId: string;
    token: string;
    tokenHash: string;
    expiresAt: string;
    maxUses: number;
  }>('/api/invitations/create', {
    method: 'POST',
    body: JSON.stringify({
      type: params.type,
      targetId: params.targetId,
      maxUses: params.maxUses,
      expiresInHours: params.expiresInHours,
    }),
  });

  const expiresTimestamp = Timestamp.fromDate(new Date(prepared.expiresAt));
  const record: Invitation = {
    id: prepared.invitationId,
    type: params.type,
    creatorUid: params.creatorUid,
    targetId: params.targetId,
    targetLabel: params.targetLabel.slice(0, 80),
    ...(params.recipientUid ? { recipientUid: params.recipientUid } : {}),
    tokenHash: prepared.tokenHash,
    maxUses: prepared.maxUses,
    usageCount: 0,
    revoked: false,
    expiresAt: expiresTimestamp,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    await setDoc(doc(db, 'invitations', prepared.invitationId), record);
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `invitations/${prepared.invitationId}`);
  }

  const sharePath = `/invite/${prepared.invitationId}?t=${encodeURIComponent(prepared.token)}`;
  return { invitation: record, sharePath };
}

export async function listMyInvitations(creatorUid: string): Promise<Invitation[]> {
  try {
    const q = query(
      collection(db, 'invitations'),
      where('creatorUid', '==', creatorUid),
      limit(50)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as Invitation);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'invitations');
  }
}

export async function revokeInvitation(invitationId: string): Promise<void> {
  try {
    await updateDoc(doc(db, 'invitations', invitationId), {
      revoked: true,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `invitations/${invitationId}`);
  }
}

export function verifyInvitationToken(
  invitationId: string,
  token: string
): Promise<VerifiedInvitation> {
  return apiRequest<VerifiedInvitation>('/api/invitations/verify', {
    method: 'POST',
    body: JSON.stringify({ invitationId, token }),
  });
}

export async function acceptVerifiedInvitation(
  uid: string,
  verified: VerifiedInvitation
): Promise<void> {
  if (verified.alreadyClaimed) return;
  try {
    const batch = writeBatch(db);
    const claimId = `${verified.invitationId}_${uid}`;

    batch.set(doc(db, 'invitationClaims', claimId), {
      invitationId: verified.invitationId,
      uid,
      claimedAt: serverTimestamp(),
    });

    batch.update(doc(db, 'invitations', verified.invitationId), {
      usageCount: increment(1),
      updatedAt: serverTimestamp(),
    });

    if (verified.type === 'community') {
      batch.set(doc(db, 'communities', verified.targetId, 'members', uid), {
        communityId: verified.targetId,
        uid,
        role: 'member',
        membershipStatus: 'active',
        inviteId: verified.invitationId,
        joinedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      batch.set(doc(db, 'userCommunities', `${uid}_${verified.targetId}`), {
        uid,
        communityId: verified.targetId,
        role: 'member',
        joinedAt: serverTimestamp(),
      });
      batch.update(doc(db, 'communities', verified.targetId), {
        memberCount: increment(1),
        updatedAt: serverTimestamp(),
      });
    } else if (verified.type === 'group') {
      const membershipId = `${verified.targetId}_${uid}`;
      const memberRef = doc(db, 'conversationMembers', membershipId);
      const inboxRef = doc(db, 'userInboxStates', `${uid}_${verified.targetId}`);
      const [existingMemberSnap, existingInboxSnap] = await Promise.all([
        getDoc(memberRef),
        getDoc(inboxRef),
      ]);

      if (existingMemberSnap.exists()) {
        if (existingMemberSnap.data()?.membershipStatus === 'active') {
          await batch.commit();
          return;
        }
        batch.update(memberRef, {
          membershipStatus: 'active',
          role: 'member',
          inviteId: verified.invitationId,
          updatedAt: serverTimestamp(),
        });
      } else {
        batch.set(memberRef, {
          id: membershipId,
          conversationId: verified.targetId,
          userId: uid,
          role: 'member',
          membershipStatus: 'active',
          addedBy: verified.creatorUid,
          inviteId: verified.invitationId,
          joinedAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }

      if (!existingInboxSnap.exists()) {
        batch.set(inboxRef, {
          userId: uid,
          conversationId: verified.targetId,
          muted: false,
          archived: false,
          pinned: false,
          notificationPreference: 'all',
          lastReadMessageId: '',
          lastReadAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } else {
        batch.update(inboxRef, {
          updatedAt: serverTimestamp(),
        });
      }

      batch.update(doc(db, 'conversations', verified.targetId), {
        memberCount: increment(1),
        updatedAt: serverTimestamp(),
      });
    }

    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `invitations/${verified.invitationId}`);
  }
}
