import { deleteDoc, doc, serverTimestamp, setDoc } from 'firebase/firestore';
import { apiRequest } from '../lib/api/client';
import { db } from '../lib/firebase/client';
import { handleFirestoreError, OperationType } from '../lib/firebase/errorHandler';
import { deleteProfileMediaObject } from './profileMediaService';
import type {
  CallPermission,
  FieldVisibility,
  FirstMessageMode,
  OnlineVisibility,
  ProfileActivityKind,
  ProfileVisibility,
  ResolvedProfileView,
} from '../types/domain';

export interface SaveFullProfileInput {
  displayName: string;
  bio: string;
  location: string;
  avatarUrl: string;
  coverImageUrl: string;
  avatarStoragePath?: string;
  coverStoragePath?: string;
  previousAvatarStoragePath?: string;
  previousCoverStoragePath?: string;
  visibleCommunityIds: string[];
  discoverable: boolean;
  profileVisibility: ProfileVisibility;
  bioVisibility: FieldVisibility;
  locationVisibility: FieldVisibility;
  interestsVisibility: FieldVisibility;
  communitiesVisibility: FieldVisibility;
  onlineVisibility: OnlineVisibility;
  activityVisibility: boolean;
  messagePermission: FieldVisibility;
  callPermission?: CallPermission;
  firstMessageMode: FirstMessageMode;
  recommendationEnabled: boolean;
}

export function fetchResolvedProfile(identifier: string): Promise<{ profile: ResolvedProfileView }> {
  return apiRequest<{ profile: ResolvedProfileView }>(
    `/api/profiles/${encodeURIComponent(identifier.trim())}`
  );
}

export async function saveFullPersonalProfile(
  input: SaveFullProfileInput
): Promise<{ updated: boolean; visibleCommunityIds: string[] }> {
  const { previousAvatarStoragePath, previousCoverStoragePath, ...body } = input;
  const res = await apiRequest<{ updated: boolean; visibleCommunityIds: string[] }>(
    '/api/profiles/update',
    {
      method: 'POST',
      body: JSON.stringify(body),
    }
  );

  // Clean up replaced Storage media objects in background when Storage is enabled
  if (
    previousAvatarStoragePath &&
    previousAvatarStoragePath !== (input.avatarStoragePath ?? '')
  ) {
    void deleteProfileMediaObject(previousAvatarStoragePath);
  }
  if (
    previousCoverStoragePath &&
    previousCoverStoragePath !== (input.coverStoragePath ?? '')
  ) {
    void deleteProfileMediaObject(previousCoverStoragePath);
  }

  return res;
}

export function changeUsernameTrusted(
  username: string
): Promise<{ username: string; previousUsernames?: string[]; unchanged?: boolean }> {
  return apiRequest('/api/profiles/username', {
    method: 'POST',
    body: JSON.stringify({ username }),
  });
}

function makeActivityId(): string {
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  return `act_${Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')}`;
}

export async function publishProfileActivity(params: {
  ownerUid: string;
  kind: ProfileActivityKind;
  title: string;
  detail: string;
  communityId?: string;
  communityName?: string;
  visibility?: 'public' | 'communities' | 'private';
}): Promise<string> {
  const id = makeActivityId();
  try {
    await setDoc(doc(db, 'profileActivities', id), {
      id,
      ownerUid: params.ownerUid,
      kind: params.kind,
      title: params.title.trim().slice(0, 120),
      detail: params.detail.trim().slice(0, 280),
      communityId: (params.communityId ?? '').trim().slice(0, 128),
      communityName: (params.communityName ?? '').trim().slice(0, 80),
      visibility: params.visibility ?? 'public',
      createdAt: serverTimestamp(),
    });
    return id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `profileActivities/${id}`);
  }
}

export async function deleteProfileActivity(activityId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'profileActivities', activityId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `profileActivities/${activityId}`);
  }
}
