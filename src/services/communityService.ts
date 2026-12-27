import {
  collection,
  doc,
  getDoc,
  getDocs,
  increment,
  limit,
  query,
  serverTimestamp,
  where,
  writeBatch,
} from 'firebase/firestore';
import { apiRequest } from '../lib/api/client';
import { db } from '../lib/firebase/client';
import { handleFirestoreError, OperationType } from '../lib/firebase/errorHandler';
import { publishProfileActivity } from './profileService';
import type {
  Community,
  CommunityAnnouncement,
  CommunityAuditLog,
  CommunityBanRecord,
  CommunityCategoryRecord,
  CommunityDetailResponse,
  CommunityDiscoveryCard,
  CommunityEvent,
  CommunityJoinRequest,
  CommunityMemberProfile,
  CommunityPost,
  CommunityRoom,
  MemoryRecapRecord,
  MemoryRecord,
  ReportRecord,
} from '../types/domain';

export async function listPublicCommunities(): Promise<Community[]> {
  try {
    const q = query(
      collection(db, 'communities'),
      where('visibility', '==', 'public'),
      limit(40)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as Community);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'communities');
  }
}

export async function listMyJoinedCommunities(uid: string): Promise<Community[]> {
  try {
    const idxQuery = query(
      collection(db, 'userCommunities'),
      where('uid', '==', uid),
      limit(50)
    );
    const idxSnap = await getDocs(idxQuery);
    const results: Community[] = [];
    await Promise.all(
      idxSnap.docs.map(async (d) => {
        const communityId = String(d.data().communityId ?? '');
        if (!communityId) return;
        const commSnap = await getDoc(doc(db, 'communities', communityId));
        if (commSnap.exists()) {
          results.push(commSnap.data() as Community);
        }
      })
    );
    return results;
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'userCommunities');
  }
}

async function recordPublicCommunityActivity(
  uid: string,
  community: Community,
  kind: 'joined_community' | 'created_community'
): Promise<void> {
  if (community.visibility !== 'public') return;
  try {
    const userSnap = await getDoc(doc(db, 'users', uid));
    const userData = userSnap.exists() ? userSnap.data() : null;
    if (userData && userData.activityVisibility === false) return;

    await publishProfileActivity({
      ownerUid: uid,
      kind,
      title:
        kind === 'created_community'
          ? `Created ${community.name}`
          : `Joined ${community.name}`,
      detail:
        community.description.trim().slice(0, 200) ||
        `Participating in public ${community.category || 'community'} discussions.`,
      communityId: community.id,
      communityName: community.name,
      visibility: 'public',
    });
  } catch {
    // Non-blocking activity log
  }
}

export async function createCommunity(
  ownerUid: string,
  input: {
    name: string;
    slug: string;
    description: string;
    imageUrl: string;
    visibility: 'public' | 'private';
    category: string;
  }
): Promise<Community> {
  const communityId = `comm_${crypto.randomUUID().replace(/-/g, '').slice(0, 18)}`;
  const community: Community = {
    id: communityId,
    slug: input.slug.trim().toLowerCase(),
    name: input.name.trim(),
    description: input.description.trim(),
    imageUrl: input.imageUrl.trim(),
    visibility: input.visibility,
    ownerUid,
    category: input.category.trim(),
    memberCount: 1,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'communities', communityId), community);
    batch.set(doc(db, 'communities', communityId, 'members', ownerUid), {
      communityId,
      uid: ownerUid,
      role: 'owner',
      joinedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'userCommunities', `${ownerUid}_${communityId}`), {
      uid: ownerUid,
      communityId,
      role: 'owner',
      joinedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'communities', communityId, 'rooms', 'general'), {
      communityId,
      name: 'General',
      topic: 'Welcome and community discussion',
      roomType: 'discussion',
      createdByUid: ownerUid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
    void recordPublicCommunityActivity(ownerUid, community, 'created_community');
    return community;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `communities/${communityId}`);
  }
}

export async function joinPublicCommunity(uid: string, communityId: string): Promise<void> {
  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'communities', communityId, 'members', uid), {
      communityId,
      uid,
      role: 'member',
      joinedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'userCommunities', `${uid}_${communityId}`), {
      uid,
      communityId,
      role: 'member',
      joinedAt: serverTimestamp(),
    });
    batch.update(doc(db, 'communities', communityId), {
      memberCount: increment(1),
      updatedAt: serverTimestamp(),
    });
    await batch.commit();

    const commSnap = await getDoc(doc(db, 'communities', communityId)).catch(() => null);
    if (commSnap?.exists()) {
      void recordPublicCommunityActivity(
        uid,
        commSnap.data() as Community,
        'joined_community'
      );
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `communities/${communityId}/members/${uid}`);
  }
}

export async function leaveCommunity(uid: string, communityId: string): Promise<void> {
  try {
    const batch = writeBatch(db);
    batch.delete(doc(db, 'communities', communityId, 'members', uid));
    batch.delete(doc(db, 'userCommunities', `${uid}_${communityId}`));
    batch.update(doc(db, 'communities', communityId), {
      memberCount: increment(-1),
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `communities/${communityId}/members/${uid}`);
  }
}

export async function listCommunityRooms(communityId: string): Promise<CommunityRoom[]> {
  try {
    const snap = await getDocs(collection(db, 'communities', communityId, 'rooms'));
    return snap.docs.map((d) => ({
      id: d.id,
      ...(d.data() as Omit<CommunityRoom, 'id'>),
    }));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, `communities/${communityId}/rooms`);
  }
}

// Part 7: Trusted Backend Community API Helpers
export function fetchCommunityCategories(): Promise<{ categories: CommunityCategoryRecord[] }> {
  return apiRequest('/api/communities/categories');
}

export function fetchDiscoverCommunities(params: {
  q?: string;
  category?: string;
  sort?: 'popular' | 'new' | 'active';
  offset?: number;
  limit?: number;
}): Promise<{
  items: CommunityDiscoveryCard[];
  total: number;
  hasMore: boolean;
  suggestions: string[];
}> {
  const qs = new URLSearchParams();
  if (params.q) qs.set('q', params.q);
  if (params.category && params.category !== 'all') qs.set('category', params.category);
  if (params.sort) qs.set('sort', params.sort);
  if (params.offset) qs.set('offset', String(params.offset));
  if (params.limit) qs.set('limit', String(params.limit));
  return apiRequest(`/api/communities/discover?${qs.toString()}`);
}

export function fetchCommunityRecommendations(): Promise<{
  enabled: boolean;
  items: CommunityDiscoveryCard[];
}> {
  return apiRequest('/api/communities/recommendations');
}

export function dismissCommunityRecommendation(communityId: string): Promise<{ ok: boolean }> {
  return apiRequest(`/api/communities/recommendations/${encodeURIComponent(communityId)}/dismiss`, {
    method: 'POST',
  });
}

export function setCommunityRecommendationPref(
  enabled: boolean
): Promise<{ ok: boolean; enabled: boolean }> {
  return apiRequest('/api/communities/recommendations/preference', {
    method: 'POST',
    body: JSON.stringify({ enabled }),
  });
}

export function fetchMyCommunities(): Promise<{ items: CommunityDiscoveryCard[] }> {
  return apiRequest('/api/communities/mine');
}

export function fetchPendingCommunityInvitations(): Promise<{
  items: Array<{
    id: string;
    targetId: string;
    targetLabel: string;
    creatorUid: string;
    expiresAt: unknown;
  }>;
}> {
  return apiRequest('/api/communities/invitations/pending');
}

export function createCommunityViaApi(input: {
  name: string;
  slug: string;
  description: string;
  imageUrl: string;
  bannerUrl?: string;
  visibility: 'public' | 'private';
  category: string;
  secondaryTopics?: string[];
  tags?: string[];
  rules?: string[];
  requireRulesAck?: boolean;
}): Promise<{ community: Community }> {
  return apiRequest('/api/communities', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export function fetchCommunityDetail(communityId: string): Promise<CommunityDetailResponse> {
  return apiRequest(`/api/communities/${encodeURIComponent(communityId)}`);
}

export function updateCommunityViaApi(
  communityId: string,
  patch: Partial<{
    name: string;
    slug: string;
    description: string;
    imageUrl: string;
    bannerUrl: string;
    visibility: 'public' | 'private';
    category: string;
    secondaryTopics: string[];
    tags: string[];
    rules: string[];
    requireRulesAck: boolean;
  }>
): Promise<{ ok: boolean }> {
  return apiRequest(`/api/communities/${encodeURIComponent(communityId)}`, {
    method: 'PATCH',
    body: JSON.stringify(patch),
  });
}

export function joinCommunityViaApi(communityId: string): Promise<{ ok: boolean }> {
  return apiRequest(`/api/communities/${encodeURIComponent(communityId)}/join`, { method: 'POST' });
}

export function leaveCommunityViaApi(communityId: string): Promise<{ ok: boolean }> {
  return apiRequest(`/api/communities/${encodeURIComponent(communityId)}/leave`, { method: 'POST' });
}

export function acknowledgeCommunityRules(communityId: string): Promise<{ ok: boolean }> {
  return apiRequest(`/api/communities/${encodeURIComponent(communityId)}/rules/acknowledge`, {
    method: 'POST',
  });
}

export function submitCommunityJoinRequest(
  communityId: string,
  message: string
): Promise<{ ok: boolean }> {
  return apiRequest(`/api/communities/${encodeURIComponent(communityId)}/requests`, {
    method: 'POST',
    body: JSON.stringify({ message }),
  });
}

export function cancelCommunityJoinRequest(communityId: string): Promise<{ ok: boolean }> {
  return apiRequest(`/api/communities/${encodeURIComponent(communityId)}/requests/me`, {
    method: 'DELETE',
  });
}

export function fetchCommunityJoinRequests(
  communityId: string
): Promise<{ requests: CommunityJoinRequest[] }> {
  return apiRequest(`/api/communities/${encodeURIComponent(communityId)}/requests`);
}

export function reviewCommunityJoinRequest(
  communityId: string,
  requesterUid: string,
  decision: 'approved' | 'rejected',
  reviewNote = ''
): Promise<{ ok: boolean }> {
  return apiRequest(
    `/api/communities/${encodeURIComponent(communityId)}/requests/${encodeURIComponent(requesterUid)}/review`,
    { method: 'POST', body: JSON.stringify({ decision, reviewNote }) }
  );
}

export function fetchCommunityMembers(
  communityId: string
): Promise<{ members: CommunityMemberProfile[] }> {
  return apiRequest(`/api/communities/${encodeURIComponent(communityId)}/members`);
}

export function updateCommunityMemberRole(
  communityId: string,
  uid: string,
  role: 'admin' | 'moderator' | 'member'
): Promise<{ ok: boolean }> {
  return apiRequest(
    `/api/communities/${encodeURIComponent(communityId)}/members/${encodeURIComponent(uid)}/role`,
    { method: 'PATCH', body: JSON.stringify({ role }) }
  );
}

export function removeCommunityMember(communityId: string, uid: string): Promise<{ ok: boolean }> {
  return apiRequest(
    `/api/communities/${encodeURIComponent(communityId)}/members/${encodeURIComponent(uid)}`,
    { method: 'DELETE' }
  );
}

export function fetchCommunityBans(
  communityId: string
): Promise<{ bans: CommunityBanRecord[] }> {
  return apiRequest(`/api/communities/${encodeURIComponent(communityId)}/bans`);
}

export function banCommunityMember(
  communityId: string,
  uid: string,
  reason = ''
): Promise<{ ok: boolean }> {
  return apiRequest(
    `/api/communities/${encodeURIComponent(communityId)}/bans/${encodeURIComponent(uid)}`,
    { method: 'POST', body: JSON.stringify({ reason }) }
  );
}

export function restoreCommunityBan(communityId: string, uid: string): Promise<{ ok: boolean }> {
  return apiRequest(
    `/api/communities/${encodeURIComponent(communityId)}/bans/${encodeURIComponent(uid)}/restore`,
    { method: 'POST' }
  );
}

export function createCommunityRoomViaApi(
  communityId: string,
  input: { name: string; topic: string; roomType: 'discussion' | 'announcement' }
): Promise<{ room: CommunityRoom }> {
  return apiRequest(`/api/communities/${encodeURIComponent(communityId)}/rooms`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export function createCommunityAnnouncement(
  communityId: string,
  input: { title: string; body: string; pinned: boolean }
): Promise<{ announcement: CommunityAnnouncement }> {
  return apiRequest(`/api/communities/${encodeURIComponent(communityId)}/announcements`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export function deleteCommunityAnnouncement(
  communityId: string,
  annId: string
): Promise<{ ok: boolean }> {
  return apiRequest(
    `/api/communities/${encodeURIComponent(communityId)}/announcements/${encodeURIComponent(annId)}`,
    { method: 'DELETE' }
  );
}

export function createCommunityEvent(
  communityId: string,
  input: { title: string; description: string; locationOrLink: string; startsAt: string; endsAt: string }
): Promise<{ event: CommunityEvent }> {
  return apiRequest(`/api/communities/${encodeURIComponent(communityId)}/events`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export function toggleCommunityEventRsvp(
  communityId: string,
  eventId: string
): Promise<{ going: boolean; rsvpCount: number }> {
  return apiRequest(
    `/api/communities/${encodeURIComponent(communityId)}/events/${encodeURIComponent(eventId)}/rsvp`,
    { method: 'POST' }
  );
}

export function deleteCommunityEvent(communityId: string, eventId: string): Promise<{ ok: boolean }> {
  return apiRequest(
    `/api/communities/${encodeURIComponent(communityId)}/events/${encodeURIComponent(eventId)}`,
    { method: 'DELETE' }
  );
}

export function fetchCommunityPosts(
  communityId: string,
  roomId?: string
): Promise<{ posts: CommunityPost[] }> {
  const qs = roomId ? `?roomId=${encodeURIComponent(roomId)}` : '';
  return apiRequest(`/api/communities/${encodeURIComponent(communityId)}/posts${qs}`);
}

export function createCommunityPost(
  communityId: string,
  input: { roomId: string; parentPostId: string; title: string; body: string; tags: string[] }
): Promise<{ post: CommunityPost }> {
  return apiRequest(`/api/communities/${encodeURIComponent(communityId)}/posts`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export function moderateCommunityPost(
  communityId: string,
  postId: string,
  action: 'pin' | 'unpin' | 'lock' | 'unlock' | 'remove'
): Promise<{ ok: boolean }> {
  return apiRequest(
    `/api/communities/${encodeURIComponent(communityId)}/posts/${encodeURIComponent(postId)}/moderate`,
    { method: 'POST', body: JSON.stringify({ action }) }
  );
}

export function fetchCommunityAuditLogs(
  communityId: string
): Promise<{ logs: CommunityAuditLog[] }> {
  return apiRequest(`/api/communities/${encodeURIComponent(communityId)}/audit-logs`);
}

export function fetchCommunityReports(
  communityId: string
): Promise<{ reports: ReportRecord[] }> {
  return apiRequest(`/api/communities/${encodeURIComponent(communityId)}/reports`);
}

export function updateCommunityReportStatus(
  communityId: string,
  reportId: string,
  status: 'open' | 'reviewing' | 'resolved'
): Promise<{ ok: boolean }> {
  return apiRequest(
    `/api/communities/${encodeURIComponent(communityId)}/reports/${encodeURIComponent(reportId)}`,
    { method: 'PATCH', body: JSON.stringify({ status }) }
  );
}

export function fetchCommunityMemory(
  communityId: string,
  q = ''
): Promise<{ memories: MemoryRecord[]; recaps: MemoryRecapRecord[] }> {
  const qs = q ? `?q=${encodeURIComponent(q)}` : '';
  return apiRequest(`/api/communities/${encodeURIComponent(communityId)}/memory${qs}`);
}

export function saveCommunityMemory(
  communityId: string,
  input: {
    title: string;
    content: string;
    category: 'fact' | 'decision' | 'summary' | 'faq' | 'reference';
    sourcePostId: string;
    tags: string[];
  }
): Promise<{ memory: MemoryRecord }> {
  return apiRequest(`/api/communities/${encodeURIComponent(communityId)}/memory`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export function generateCommunityRecap(
  communityId: string
): Promise<{ recap: MemoryRecapRecord }> {
  return apiRequest(`/api/communities/${encodeURIComponent(communityId)}/memory/recap`, {
    method: 'POST',
  });
}
