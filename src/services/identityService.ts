import {
  collection,
  doc,
  getDoc,
  getDocs,
  serverTimestamp,
  writeBatch,
} from 'firebase/firestore';
import { apiRequest } from '../lib/api/client';
import { db } from '../lib/firebase/client';
import { handleFirestoreError, OperationType } from '../lib/firebase/errorHandler';
import {
  normalizeGesturePreferences,
  type GesturePreferences,
} from '../constants/gestures';
import { CURATED_INTERESTS } from '../constants/interests';
import { uploadProfileMediaFile } from './profileMediaService';
import { changeUsernameTrusted } from './profileService';
import type {
  PrivateProfileDraft,
  PublicUser,
  UserInterestItem,
  UserSettings,
} from '../types/domain';

export interface LoadedUserAccount {
  profile: PublicUser | null;
  settings: UserSettings | null;
  interests: UserInterestItem[];
}

export async function loadUserAccount(uid: string): Promise<LoadedUserAccount> {
  let profile: PublicUser | null = null;
  let settings: UserSettings | null = null;
  const interests: UserInterestItem[] = [];

  try {
    const profileSnap = await getDoc(doc(db, 'users', uid));
    if (profileSnap.exists()) {
      profile = profileSnap.data() as PublicUser;
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, `users/${uid}`);
  }

  if (profile) {
    try {
      const privateProfileSnap = await getDoc(doc(db, 'users', uid, 'private', 'profile'));
      if (privateProfileSnap.exists()) {
        const draft = privateProfileSnap.data() as PrivateProfileDraft;
        profile = {
          ...profile,
          bio: typeof draft.bio === 'string' ? draft.bio : profile.bio,
          location: typeof draft.location === 'string' ? draft.location : profile.location,
          coverImageUrl:
            typeof draft.coverImageUrl === 'string' ? draft.coverImageUrl : profile.coverImageUrl,
          avatarStoragePath:
            typeof draft.avatarStoragePath === 'string'
              ? draft.avatarStoragePath
              : profile.avatarStoragePath,
          coverStoragePath:
            typeof draft.coverStoragePath === 'string'
              ? draft.coverStoragePath
              : profile.coverStoragePath,
          visibleCommunityIds: Array.isArray(draft.visibleCommunityIds)
            ? draft.visibleCommunityIds
            : profile.visibleCommunityIds,
        };
      }
    } catch {
      // Optional private profile draft; ignore if not yet created
    }
  }

  try {
    const settingsSnap = await getDoc(doc(db, 'userSettings', uid));
    if (settingsSnap.exists()) {
      settings = settingsSnap.data() as UserSettings;
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, `userSettings/${uid}`);
  }

  try {
    const interestsSnap = await getDocs(collection(db, 'userInterests', uid, 'items'));
    interestsSnap.forEach((docSnap) => {
      interests.push(docSnap.data() as UserInterestItem);
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, `userInterests/${uid}/items`);
  }

  return { profile, settings, interests };
}

export function requestServerPublicId(): Promise<{ publicId: string; existing: boolean }> {
  return apiRequest<{ publicId: string; existing: boolean }>('/api/identity/generate-public-id', {
    method: 'POST',
  });
}

export function checkServerUsername(username: string): Promise<{
  available: boolean;
  normalized: string;
  ownedByCaller?: boolean;
  reason?: string;
}> {
  return apiRequest('/api/identity/check-username', {
    method: 'POST',
    body: JSON.stringify({ username }),
  });
}

export async function reserveInitialIdentity(params: {
  uid: string;
  email: string;
  emailVerified: boolean;
  displayName: string;
  username: string;
  publicId: string;
}): Promise<void> {
  const { uid, email, emailVerified, displayName, username, publicId } = params;
  const normalized = username.trim().toLowerCase();

  try {
    const batch = writeBatch(db);

    batch.set(doc(db, 'publicIds', publicId), {
      uid,
      publicId,
      createdAt: serverTimestamp(),
    });

    batch.set(doc(db, 'usernames', normalized), {
      uid,
      publicId,
      username: normalized,
      status: 'active',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    batch.set(doc(db, 'users', uid), {
      uid,
      publicId,
      username: normalized,
      displayName: displayName.trim(),
      bio: '',
      location: '',
      avatarUrl: '',
      discoverable: true,
      messagePermission: 'everyone',
      callPermission: 'everyone',
      firstMessageMode: 'requests',
      profileVisibility: 'everyone',
      recommendationEnabled: true,
      accountStatus: 'onboarding_incomplete',
      role: 'user',
      onboardingStep: 2,
      onboardingCompleted: false,
      previousUsernames: [],
      dismissedSuggestionUids: [],
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    batch.set(doc(db, 'userSettings', uid), {
      uid,
      discoverable: true,
      message_permission: 'everyone',
      call_permission: 'everyone',
      first_message_mode: 'requests',
      online_visibility: 'everyone',
      read_receipts_enabled: true,
      activity_visibility: true,
      recommendation_enabled: true,
      profile_visibility: 'everyone',
      theme_preference: 'system',
      notify_moments: true,
      notify_calls: true,
      memory_enabled: true,
      memory_shared_enabled: true,
      memory_auto_approve_high_confidence: true,
      updatedAt: serverTimestamp(),
    });

    if (email) {
      const privateRef = doc(db, 'users', uid, 'private', 'info');
      const privateSnap = await getDoc(privateRef);
      if (!privateSnap.exists()) {
        batch.set(privateRef, {
          uid,
          email,
          emailVerified,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } else {
        batch.update(privateRef, {
          email,
          emailVerified,
          updatedAt: serverTimestamp(),
        });
      }
    }

    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `users/${uid}`);
  }
}

export async function uploadAvatarFile(uid: string, file: File): Promise<string> {
  const result = await uploadProfileMediaFile({ uid, kind: 'avatar', file });
  return result.url;
}

export async function updateOnboardingProfile(
  uid: string,
  payload: {
    displayName?: string;
    bio: string;
    location: string;
    avatarUrl: string;
    nextStep?: number;
  }
): Promise<void> {
  try {
    const batch = writeBatch(db);
    const updateData: Record<string, unknown> = {
      bio: payload.bio.trim(),
      location: payload.location.trim(),
      avatarUrl: payload.avatarUrl.trim(),
      updatedAt: serverTimestamp(),
    };
    if (payload.displayName !== undefined) {
      updateData.displayName = payload.displayName.trim();
    }
    if (payload.nextStep !== undefined) {
      updateData.onboardingStep = payload.nextStep;
    }
    batch.update(doc(db, 'users', uid), updateData);
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `users/${uid}`);
  }
}

export async function saveUserInterestsSelection(
  uid: string,
  selectedInterestIds: string[],
  existingIds: string[],
  nextOnboardingStep?: number
): Promise<void> {
  try {
    const batch = writeBatch(db);
    const selectedSet = new Set(selectedInterestIds);
    const existingSet = new Set(existingIds);

    for (const id of existingSet) {
      if (!selectedSet.has(id)) {
        batch.delete(doc(db, 'userInterests', uid, 'items', id));
      }
    }

    for (const id of selectedSet) {
      if (!existingSet.has(id)) {
        const meta = CURATED_INTERESTS.find((item) => item.id === id);
        if (!meta) continue;
        batch.set(doc(db, 'userInterests', uid, 'items', id), {
          uid,
          interestId: meta.id,
          label: meta.label,
          createdAt: serverTimestamp(),
        });
      }
    }

    if (nextOnboardingStep !== undefined) {
      batch.update(doc(db, 'users', uid), {
        onboardingStep: nextOnboardingStep,
        updatedAt: serverTimestamp(),
      });
    }

    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `userInterests/${uid}/items`);
  }
}

export async function saveUserPrivacySettings(
  uid: string,
  settings: Omit<UserSettings, 'uid' | 'updatedAt'>,
  nextOnboardingStep?: number
): Promise<void> {
  try {
    const batch = writeBatch(db);

    batch.set(
      doc(db, 'userSettings', uid),
      {
        uid,
        ...settings,
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );

    const userMirror: Record<string, unknown> = {
      discoverable: settings.discoverable,
      messagePermission: settings.message_permission,
      firstMessageMode: settings.first_message_mode,
      profileVisibility: settings.profile_visibility,
      onlineVisibility: settings.online_visibility,
      activityVisibility: settings.activity_visibility,
      recommendationEnabled: settings.recommendation_enabled,
      updatedAt: serverTimestamp(),
    };
    if (settings.call_permission) userMirror.callPermission = settings.call_permission;
    if (settings.bio_visibility) userMirror.bioVisibility = settings.bio_visibility;
    if (settings.location_visibility) userMirror.locationVisibility = settings.location_visibility;
    if (settings.interests_visibility) userMirror.interestsVisibility = settings.interests_visibility;
    if (settings.communities_visibility) {
      userMirror.communitiesVisibility = settings.communities_visibility;
    }
    if (nextOnboardingStep !== undefined) {
      userMirror.onboardingStep = nextOnboardingStep;
    }

    batch.update(doc(db, 'users', uid), userMirror);
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `userSettings/${uid}`);
  }
}

export async function saveUserGesturePreferences(
  uid: string,
  preferences: GesturePreferences,
  existingSettings?: UserSettings | null
): Promise<GesturePreferences> {
  const normalized = normalizeGesturePreferences(preferences);
  const payload: Record<string, unknown> = {
    uid,
    gesture_preferences: normalized,
    updatedAt: serverTimestamp(),
  };

  if (!existingSettings) {
    Object.assign(payload, {
      discoverable: true,
      message_permission: 'everyone',
      first_message_mode: 'requests',
      online_visibility: 'everyone',
      read_receipts_enabled: true,
      activity_visibility: true,
      recommendation_enabled: true,
      profile_visibility: 'everyone',
      theme_preference: 'system',
    });
  }

  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'userSettings', uid), payload, { merge: true });
    await batch.commit();
    return normalized;
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `userSettings/${uid}`);
    throw err;
  }
}

export async function completeUserOnboarding(uid: string): Promise<void> {
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'users', uid), {
      onboardingStep: 5,
      onboardingCompleted: true,
      accountStatus: 'active',
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `users/${uid}`);
  }
}

export async function changeAccountUsername(
  profile: PublicUser,
  nextUsernameRaw: string
): Promise<string> {
  const nextUsername = nextUsernameRaw.trim().toLowerCase();
  if (nextUsername === profile.username) return nextUsername;
  const result = await changeUsernameTrusted(nextUsername);
  return result.username;
}

export async function setAccountDeactivated(uid: string, deactivated: boolean): Promise<void> {
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'users', uid), {
      accountStatus: deactivated ? 'deactivated' : 'active',
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `users/${uid}`);
  }
}

export async function dismissSuggestionForUser(profile: PublicUser, targetUid: string): Promise<void> {
  const existing = profile.dismissedSuggestionUids ?? [];
  if (existing.includes(targetUid)) return;
  const next = [...existing, targetUid].slice(-50);
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'users', profile.uid), {
      dismissedSuggestionUids: next,
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `users/${profile.uid}`);
  }
}
