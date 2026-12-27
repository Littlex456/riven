import type { Response } from 'express';
import { z } from 'zod';
import type { AuthenticatedRequest } from '../middleware/auth.ts';
import {
  firestoreCommitWrites,
  firestoreGetDoc,
  firestoreRunQuery,
  SERVER_TIMESTAMP,
  type FirestoreBatchOp,
} from '../services/firestoreRest.ts';

const ID_REGEX = /^[a-zA-Z0-9_-]+$/;
const USERNAME_REGEX = /^[a-z0-9_]{3,24}$/;
const PUBLIC_ID_REGEX = /^RVN-[A-Z0-9]{6,12}$/;
const SAFE_DATA_IMAGE_REGEX = /^data:image\/(webp|jpeg|png);base64,[A-Za-z0-9+/=]+$/;

const RESERVED_USERNAMES = new Set<string>([
  'admin',
  'administrator',
  'riven',
  'rivenapp',
  'support',
  'help',
  'system',
  'mod',
  'moderator',
  'staff',
  'official',
  'security',
  'privacy',
  'terms',
  'api',
  'app',
  'auth',
  'login',
  'logout',
  'signup',
  'register',
  'onboarding',
  'settings',
  'discover',
  'memory',
  'chats',
  'home',
  'you',
  'profile',
  'profiles',
  'u',
  'null',
  'undefined',
  'root',
  'owner',
  'bot',
  'verified',
  'everyone',
  'nobody',
]);

function isValidSafeImageRef(val: string): boolean {
  if (!val) return true;
  if (val.startsWith('data:')) {
    return val.length <= 35000 && SAFE_DATA_IMAGE_REGEX.test(val);
  }
  return val.length <= 500 && (val.startsWith('https://') || val.startsWith('http://'));
}

const fieldVisibilitySchema = z.enum(['everyone', 'communities', 'nobody']);

const updateProfileSchema = z.object({
  displayName: z.string().trim().min(1).max(60),
  bio: z.string().max(280),
  location: z.string().max(80),
  avatarUrl: z.string().max(35000).refine(isValidSafeImageRef, 'Invalid avatar image reference.'),
  coverImageUrl: z.string().max(35000).refine(isValidSafeImageRef, 'Invalid cover image reference.'),
  avatarStoragePath: z.string().max(256).optional(),
  coverStoragePath: z.string().max(256).optional(),
  visibleCommunityIds: z.array(z.string().min(1).max(128).regex(ID_REGEX)).max(25),
  discoverable: z.boolean(),
  profileVisibility: fieldVisibilitySchema,
  bioVisibility: fieldVisibilitySchema,
  locationVisibility: fieldVisibilitySchema,
  interestsVisibility: fieldVisibilitySchema,
  communitiesVisibility: fieldVisibilitySchema,
  onlineVisibility: fieldVisibilitySchema,
  activityVisibility: z.boolean(),
  messagePermission: fieldVisibilitySchema,
  callPermission: z.enum(['everyone', 'conversations', 'nobody']).optional(),
  firstMessageMode: z.enum(['requests', 'direct']),
  recommendationEnabled: z.boolean(),
});

const changeUsernameSchema = z.object({
  username: z.string().trim().toLowerCase().min(3).max(24).regex(USERNAME_REGEX),
});

function buildPairKey(uidA: string, uidB: string): string {
  return uidA < uidB ? `${uidA}__${uidB}` : `${uidB}__${uidA}`;
}

function normalizeVisibility(raw: unknown, fallback: 'everyone' | 'communities' | 'nobody' = 'everyone'): 'everyone' | 'communities' | 'nobody' {
  if (raw === 'everyone' || raw === 'communities' || raw === 'nobody') return raw;
  return fallback;
}

function normalizeCallPermission(raw: unknown, fallback: 'everyone' | 'conversations' | 'nobody' = 'everyone'): 'everyone' | 'conversations' | 'nobody' {
  if (raw === 'everyone' || raw === 'conversations' || raw === 'nobody') return raw;
  return fallback;
}

function decodeEncodedInterest(raw: string): { interestId: string; label: string } {
  const sep = raw.indexOf('|');
  if (sep > 0) {
    return { interestId: raw.slice(0, sep), label: raw.slice(sep + 1) };
  }
  return { interestId: raw, label: raw };
}

function encodeInterest(interestId: string, label: string): string {
  return `${interestId}|${label}`;
}

async function getUserCommunityIds(uid: string, idToken: string): Promise<string[]> {
  const rows = await firestoreRunQuery(
    {
      from: [{ collectionId: 'userCommunities' }],
      where: {
        fieldFilter: {
          field: { fieldPath: 'uid' },
          op: 'EQUAL',
          value: { stringValue: uid },
        },
      },
      limit: 50,
    },
    idToken
  ).catch(() => []);

  return rows
    .map((r) => (typeof r.communityId === 'string' ? r.communityId : ''))
    .filter(Boolean);
}

async function getSharedCommunityIds(
  callerCommunities: string[],
  targetUid: string,
  idToken: string
): Promise<string[]> {
  if (callerCommunities.length === 0) return [];
  const checks = await Promise.all(
    callerCommunities.map(async (commId) => {
      const member = await firestoreGetDoc(
        `communities/${commId}/members/${targetUid}`,
        idToken
      ).catch(() => null);
      return member ? commId : null;
    })
  );
  return checks.filter((id): id is string => Boolean(id));
}

function toIsoOrNull(val: unknown): string | null {
  if (typeof val === 'string' && val.length > 0) return val;
  return null;
}

function mapCommunityDoc(c: Record<string, unknown>, fallbackId: string) {
  return {
    id: String(c.id ?? c._id ?? fallbackId),
    slug: String(c.slug ?? ''),
    name: String(c.name ?? 'Community'),
    description: String(c.description ?? ''),
    imageUrl: String(c.imageUrl ?? ''),
    visibility: (c.visibility === 'private' ? 'private' : 'public') as 'public' | 'private',
    ownerUid: String(c.ownerUid ?? ''),
    category: String(c.category ?? ''),
    memberCount: typeof c.memberCount === 'number' ? c.memberCount : 1,
  };
}

export async function getProfileHandler(req: AuthenticatedRequest, res: Response): Promise<void> {
  const caller = req.caller;
  if (!caller) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }

  const rawIdentifier = String(req.params.identifier ?? '').trim();
  if (!rawIdentifier || rawIdentifier.length > 128) {
    res.status(400).json({ error: 'Invalid profile identifier.' });
    return;
  }

  try {
    const callerDoc = await firestoreGetDoc(`users/${caller.uid}`, caller.idToken);
    if (!callerDoc || callerDoc.accountStatus !== 'active') {
      res.status(403).json({ error: 'Your account must be active to view profiles.' });
      return;
    }

    // Resolve identifier -> targetUid
    let targetUid = '';
    const cleanNoAt = rawIdentifier.startsWith('@') ? rawIdentifier.slice(1).trim() : rawIdentifier;
    const upper = cleanNoAt.toUpperCase();
    const lower = cleanNoAt.toLowerCase();

    if (rawIdentifier === 'me' || rawIdentifier === caller.uid) {
      targetUid = caller.uid;
    } else if (PUBLIC_ID_REGEX.test(upper)) {
      const pidDoc = await firestoreGetDoc(`publicIds/${upper}`, caller.idToken).catch(() => null);
      if (pidDoc && typeof pidDoc.uid === 'string') {
        targetUid = pidDoc.uid;
      }
    } else if (rawIdentifier.startsWith('@')) {
      if (USERNAME_REGEX.test(lower)) {
        const unameDoc = await firestoreGetDoc(`usernames/${lower}`, caller.idToken).catch(() => null);
        if (unameDoc && unameDoc.status === 'active' && typeof unameDoc.uid === 'string') {
          targetUid = unameDoc.uid;
        }
      }
    } else {
      if (USERNAME_REGEX.test(lower)) {
        const unameDoc = await firestoreGetDoc(`usernames/${lower}`, caller.idToken).catch(() => null);
        if (unameDoc && unameDoc.status === 'active' && typeof unameDoc.uid === 'string') {
          targetUid = unameDoc.uid;
        }
      }
      if (!targetUid && ID_REGEX.test(cleanNoAt)) {
        targetUid = cleanNoAt;
      }
    }

    if (!targetUid || !ID_REGEX.test(targetUid)) {
      res.status(404).json({ error: 'Profile not found or unavailable.' });
      return;
    }

    const isOwnProfile = targetUid === caller.uid;

    if (isOwnProfile) {
      const [userDoc, privateDraft, settingsDoc, myInterestRows, myCommunityIds, activityRows] =
        await Promise.all([
          firestoreGetDoc(`users/${caller.uid}`, caller.idToken),
          firestoreGetDoc(`users/${caller.uid}/private/profile`, caller.idToken).catch(() => null),
          firestoreGetDoc(`userSettings/${caller.uid}`, caller.idToken).catch(() => null),
          firestoreRunQuery(
            { from: [{ collectionId: 'items' }], limit: 30 },
            caller.idToken,
            `userInterests/${caller.uid}`
          ).catch(() => []),
          getUserCommunityIds(caller.uid, caller.idToken),
          firestoreRunQuery(
            {
              from: [{ collectionId: 'profileActivities' }],
              where: {
                fieldFilter: {
                  field: { fieldPath: 'ownerUid' },
                  op: 'EQUAL',
                  value: { stringValue: caller.uid },
                },
              },
              limit: 25,
            },
            caller.idToken
          ).catch(() => []),
        ]);

      if (!userDoc) {
        res.status(404).json({ error: 'Profile not found.' });
        return;
      }

      const commDocs = await Promise.all(
        myCommunityIds.slice(0, 25).map(async (commId) => {
          const c = await firestoreGetDoc(`communities/${commId}`, caller.idToken).catch(() => null);
          return c ? mapCommunityDoc(c, commId) : null;
        })
      );
      const allJoinedPublic = commDocs
        .filter((c): c is ReturnType<typeof mapCommunityDoc> => c !== null)
        .filter((c) => c.visibility === 'public');

      const selectedIdsRaw = Array.isArray(privateDraft?.visibleCommunityIds)
        ? (privateDraft?.visibleCommunityIds as string[])
        : Array.isArray(userDoc.visibleCommunityIds)
          ? (userDoc.visibleCommunityIds as string[])
          : null;

      const visibleCommunities = selectedIdsRaw
        ? allJoinedPublic.filter((c) => selectedIdsRaw.includes(c.id))
        : allJoinedPublic;

      const sortedActivities = activityRows
        .map((a) => ({
          id: String(a.id ?? a._id ?? ''),
          ownerUid: String(a.ownerUid ?? ''),
          kind: String(a.kind ?? 'profile_update'),
          title: String(a.title ?? ''),
          detail: String(a.detail ?? ''),
          communityId: String(a.communityId ?? ''),
          communityName: String(a.communityName ?? ''),
          visibility: (a.visibility === 'communities' || a.visibility === 'private'
            ? a.visibility
            : 'public') as 'public' | 'communities' | 'private',
          createdAt: toIsoOrNull(a.createdAt),
        }))
        .sort((a, b) => Date.parse(b.createdAt ?? '') - Date.parse(a.createdAt ?? ''));

      const bioVal =
        typeof privateDraft?.bio === 'string' ? privateDraft.bio : String(userDoc.bio ?? '');
      const locationVal =
        typeof privateDraft?.location === 'string'
          ? privateDraft.location
          : String(userDoc.location ?? '');
      const coverVal =
        typeof privateDraft?.coverImageUrl === 'string'
          ? privateDraft.coverImageUrl
          : String(userDoc.coverImageUrl ?? '');

      res.status(200).json({
        profile: {
          uid: String(userDoc.uid ?? caller.uid),
          publicId: String(userDoc.publicId ?? ''),
          username: String(userDoc.username ?? ''),
          displayName: String(userDoc.displayName ?? ''),
          avatarUrl: String(userDoc.avatarUrl ?? ''),
          coverImageUrl: coverVal,
          bio: bioVal,
          location: locationVal,
          isOwnProfile: true,
          restricted: false,
          restrictionReason: '',
          discoverable: Boolean(settingsDoc?.discoverable ?? userDoc.discoverable ?? true),
          profileVisibility: normalizeVisibility(
            settingsDoc?.profile_visibility ?? userDoc.profileVisibility
          ),
          bioVisibility: normalizeVisibility(settingsDoc?.bio_visibility ?? userDoc.bioVisibility),
          locationVisibility: normalizeVisibility(
            settingsDoc?.location_visibility ?? userDoc.locationVisibility
          ),
          interestsVisibility: normalizeVisibility(
            settingsDoc?.interests_visibility ?? userDoc.interestsVisibility
          ),
          communitiesVisibility: normalizeVisibility(
            settingsDoc?.communities_visibility ?? userDoc.communitiesVisibility
          ),
          onlineVisibility: normalizeVisibility(
            settingsDoc?.online_visibility ?? userDoc.onlineVisibility
          ),
          activityVisibility:
            settingsDoc?.activity_visibility !== undefined
              ? Boolean(settingsDoc.activity_visibility)
              : userDoc.activityVisibility !== false,
          canViewBio: true,
          canViewLocation: true,
          canViewInterests: true,
          canViewCommunities: true,
          canViewActivity: true,
          canViewPresence: true,
          interests: myInterestRows.map((item) => ({
            interestId: String(item.interestId ?? ''),
            label: String(item.label ?? ''),
          })),
          sharedInterests: [],
          communities: visibleCommunities,
          sharedCommunityIds: [],
          activities: sortedActivities,
          canMessage: false,
          messageRoute: 'self',
          messageReason: '',
          canCall: false,
          callReason: '',
          callPermission: normalizeCallPermission(
            settingsDoc?.call_permission ?? userDoc.callPermission
          ),
          firstMessageMode:
            (settingsDoc?.first_message_mode ?? userDoc.firstMessageMode) === 'direct'
              ? 'direct'
              : 'requests',
          messagePermission: normalizeVisibility(
            settingsDoc?.message_permission ?? userDoc.messagePermission
          ),
          existingConversationId: null,
          joinedAt: toIsoOrNull(userDoc.createdAt),
          previousUsernames: Array.isArray(userDoc.previousUsernames)
            ? (userDoc.previousUsernames as string[])
            : [],
        },
      });
      return;
    }

    // Non-owner visitor access
    const pairKey = buildPairKey(caller.uid, targetUid);
    const [blockedByCaller, blockedByTarget, existingPair, targetDoc, callerCommunities, callerInterests] =
      await Promise.all([
        firestoreGetDoc(`blocks/${caller.uid}_${targetUid}`, caller.idToken).catch(() => null),
        firestoreGetDoc(`blocks/${targetUid}_${caller.uid}`, caller.idToken).catch(() => null),
        firestoreGetDoc(`directPairs/${pairKey}`, caller.idToken).catch(() => null),
        firestoreGetDoc(`users/${targetUid}`, caller.idToken).catch(() => null),
        getUserCommunityIds(caller.uid, caller.idToken),
        firestoreRunQuery(
          { from: [{ collectionId: 'items' }], limit: 30 },
          caller.idToken,
          `userInterests/${caller.uid}`
        ).catch(() => []),
      ]);

    if (blockedByCaller || blockedByTarget) {
      res.status(404).json({ error: 'This profile is unavailable.' });
      return;
    }

    if (!targetDoc || targetDoc.accountStatus !== 'active') {
      res.status(404).json({ error: 'This profile is unavailable.' });
      return;
    }

    const isDiscoverable = targetDoc.discoverable !== false;
    if (!isDiscoverable && !existingPair) {
      res.status(404).json({ error: 'This user has disabled discovery and profile lookups.' });
      return;
    }

    const profileVisibility = normalizeVisibility(targetDoc.profileVisibility, 'everyone');
    const sharedCommunityIds = await getSharedCommunityIds(
      callerCommunities,
      targetUid,
      caller.idToken
    );

    if (profileVisibility === 'nobody' && !existingPair) {
      res.status(404).json({ error: 'This member keeps their profile private.' });
      return;
    }

    const messagePermission = normalizeVisibility(targetDoc.messagePermission, 'everyone');
    const callPermission = normalizeCallPermission(targetDoc.callPermission, 'everyone');
    const firstMessageMode = targetDoc.firstMessageMode === 'direct' ? 'direct' : 'requests';
    const existingConversationId =
      existingPair && typeof existingPair.conversationId === 'string'
        ? existingPair.conversationId
        : null;

    let canMessage = true;
    let messageRoute: 'direct' | 'request' | 'blocked' =
      existingConversationId || firstMessageMode === 'direct' ? 'direct' : 'request';
    let messageReason = '';

    if (!existingConversationId) {
      if (messagePermission === 'nobody') {
        canMessage = false;
        messageRoute = 'blocked';
        messageReason = `@${String(targetDoc.username ?? 'member')} does not accept new messages.`;
      } else if (messagePermission === 'communities' && sharedCommunityIds.length === 0) {
        canMessage = false;
        messageRoute = 'blocked';
        messageReason = `@${String(targetDoc.username ?? 'member')} only accepts messages from shared community members.`;
      }
    }

    let canCall = true;
    let callReason = '';
    if (callPermission === 'nobody') {
      canCall = false;
      callReason = `@${String(targetDoc.username ?? 'member')} does not accept incoming calls.`;
    } else if (callPermission === 'conversations' && !existingConversationId) {
      canCall = false;
      callReason = `@${String(targetDoc.username ?? 'member')} only accepts calls from existing conversations.`;
    } else if (!existingConversationId && (!canMessage || firstMessageMode !== 'direct')) {
      canCall = false;
      callReason = `Start or accept a conversation with @${String(targetDoc.username ?? 'member')} before calling.`;
    }

    const restrictedByVisibility =
      profileVisibility === 'nobody' ||
      (profileVisibility === 'communities' && sharedCommunityIds.length === 0);

    if (restrictedByVisibility) {
      res.status(200).json({
        profile: {
          uid: String(targetDoc.uid ?? targetUid),
          publicId: String(targetDoc.publicId ?? ''),
          username: String(targetDoc.username ?? ''),
          displayName: String(targetDoc.displayName ?? ''),
          avatarUrl: String(targetDoc.avatarUrl ?? ''),
          coverImageUrl: '',
          bio: '',
          location: '',
          isOwnProfile: false,
          restricted: true,
          restrictionReason:
            profileVisibility === 'nobody'
              ? 'This member keeps their full profile private.'
              : 'Only members who share a community can view this full profile.',
          discoverable: isDiscoverable,
          profileVisibility,
          bioVisibility: 'nobody',
          locationVisibility: 'nobody',
          interestsVisibility: 'nobody',
          communitiesVisibility: 'nobody',
          onlineVisibility: normalizeVisibility(targetDoc.onlineVisibility, 'everyone'),
          activityVisibility: false,
          canViewBio: false,
          canViewLocation: false,
          canViewInterests: false,
          canViewCommunities: false,
          canViewActivity: false,
          canViewPresence:
            normalizeVisibility(targetDoc.onlineVisibility, 'everyone') === 'everyone' ||
            (normalizeVisibility(targetDoc.onlineVisibility, 'everyone') === 'communities' &&
              sharedCommunityIds.length > 0),
          interests: [],
          sharedInterests: [],
          communities: [],
          sharedCommunityIds,
          activities: [],
          canMessage,
          messageRoute,
          messageReason,
          canCall,
          callReason,
          callPermission,
          firstMessageMode,
          messagePermission,
          existingConversationId,
          joinedAt: toIsoOrNull(targetDoc.createdAt),
          previousUsernames: [],
        },
      });
      return;
    }

    const bioVisibility = normalizeVisibility(targetDoc.bioVisibility, 'everyone');
    const locationVisibility = normalizeVisibility(targetDoc.locationVisibility, 'everyone');
    const interestsVisibility = normalizeVisibility(targetDoc.interestsVisibility, 'everyone');
    const communitiesVisibility = normalizeVisibility(targetDoc.communitiesVisibility, 'everyone');
    const onlineVisibility = normalizeVisibility(targetDoc.onlineVisibility, 'everyone');
    const activityVisibility = targetDoc.activityVisibility !== false;

    const canViewBio =
      bioVisibility === 'everyone' ||
      (bioVisibility === 'communities' && sharedCommunityIds.length > 0);
    const canViewLocation =
      locationVisibility === 'everyone' ||
      (locationVisibility === 'communities' && sharedCommunityIds.length > 0);
    const canViewInterests =
      interestsVisibility === 'everyone' ||
      (interestsVisibility === 'communities' && sharedCommunityIds.length > 0);
    const canViewCommunities =
      communitiesVisibility === 'everyone' ||
      (communitiesVisibility === 'communities' && sharedCommunityIds.length > 0);
    const canViewActivity = activityVisibility;
    const canViewPresence =
      onlineVisibility === 'everyone' ||
      (onlineVisibility === 'communities' && sharedCommunityIds.length > 0);

    const communityAccessDoc =
      sharedCommunityIds.length > 0
        ? await firestoreGetDoc(
            `users/${targetUid}/communityAccess/${sharedCommunityIds[0]}`,
            caller.idToken
          ).catch(() => null)
        : null;

    const resolvedCover =
      profileVisibility === 'everyone'
        ? String(targetDoc.coverImageUrl ?? '')
        : String(communityAccessDoc?.coverImageUrl ?? '');
    const resolvedBio = canViewBio
      ? bioVisibility === 'everyone' && profileVisibility === 'everyone'
        ? String(targetDoc.bio ?? '')
        : String(communityAccessDoc?.bio ?? targetDoc.bio ?? '')
      : '';
    const resolvedLocation = canViewLocation
      ? locationVisibility === 'everyone' && profileVisibility === 'everyone'
        ? String(targetDoc.location ?? '')
        : String(communityAccessDoc?.location ?? targetDoc.location ?? '')
      : '';

    let targetInterests: Array<{ interestId: string; label: string }> = [];
    if (canViewInterests) {
      if (
        profileVisibility === 'everyone' &&
        interestsVisibility === 'everyone' &&
        isDiscoverable &&
        targetDoc.recommendationEnabled !== false
      ) {
        const rows = await firestoreRunQuery(
          { from: [{ collectionId: 'items' }], limit: 25 },
          caller.idToken,
          `userInterests/${targetUid}`
        ).catch(() => []);
        targetInterests = rows
          .map((item) => ({
            interestId: String(item.interestId ?? ''),
            label: String(item.label ?? ''),
          }))
          .filter((item) => item.interestId && item.label);
      } else if (communityAccessDoc && Array.isArray(communityAccessDoc.interests)) {
        targetInterests = (communityAccessDoc.interests as unknown[])
          .filter((x): x is string => typeof x === 'string' && x.length > 0)
          .map(decodeEncodedInterest);
      }
    }

    const callerInterestIds = new Set(
      callerInterests.map((i) => String(i.interestId ?? '')).filter(Boolean)
    );
    const sharedInterests = targetInterests.filter((item) =>
      callerInterestIds.has(item.interestId)
    );

    let resolvedCommunities: ReturnType<typeof mapCommunityDoc>[] = [];
    if (canViewCommunities) {
      const visibleIds =
        profileVisibility === 'everyone' && communitiesVisibility === 'everyone'
          ? Array.isArray(targetDoc.visibleCommunityIds)
            ? (targetDoc.visibleCommunityIds as string[])
            : []
          : Array.isArray(communityAccessDoc?.visibleCommunityIds)
            ? (communityAccessDoc?.visibleCommunityIds as string[])
            : [];

      const fetched = await Promise.all(
        visibleIds
          .filter((id) => typeof id === 'string' && ID_REGEX.test(id))
          .slice(0, 15)
          .map(async (commId) => {
            const c = await firestoreGetDoc(`communities/${commId}`, caller.idToken).catch(
              () => null
            );
            return c ? mapCommunityDoc(c, commId) : null;
          })
      );
      // NEVER expose private communities to non-owners on personal profiles
      resolvedCommunities = fetched
        .filter((c): c is ReturnType<typeof mapCommunityDoc> => c !== null)
        .filter((c) => c.visibility === 'public');
    }

    let resolvedActivities: Array<{
      id: string;
      ownerUid: string;
      kind: string;
      title: string;
      detail: string;
      communityId: string;
      communityName: string;
      visibility: 'public' | 'communities' | 'private';
      createdAt: string | null;
    }> = [];

    if (canViewActivity) {
      const rawActivities = await firestoreRunQuery(
        {
          from: [{ collectionId: 'profileActivities' }],
          where: {
            compositeFilter: {
              op: 'AND',
              filters: [
                {
                  fieldFilter: {
                    field: { fieldPath: 'ownerUid' },
                    op: 'EQUAL',
                    value: { stringValue: targetUid },
                  },
                },
                {
                  fieldFilter: {
                    field: { fieldPath: 'visibility' },
                    op: 'EQUAL',
                    value: { stringValue: 'public' },
                  },
                },
              ],
            },
          },
          limit: 20,
        },
        caller.idToken
      ).catch(() => []);

      resolvedActivities = rawActivities
        .map((a) => ({
          id: String(a.id ?? a._id ?? ''),
          ownerUid: String(a.ownerUid ?? ''),
          kind: String(a.kind ?? 'profile_update'),
          title: String(a.title ?? ''),
          detail: String(a.detail ?? ''),
          communityId: String(a.communityId ?? ''),
          communityName: String(a.communityName ?? ''),
          visibility: 'public' as const,
          createdAt: toIsoOrNull(a.createdAt),
        }))
        .sort((a, b) => Date.parse(b.createdAt ?? '') - Date.parse(a.createdAt ?? ''));
    }

    res.status(200).json({
      profile: {
        uid: String(targetDoc.uid ?? targetUid),
        publicId: String(targetDoc.publicId ?? ''),
        username: String(targetDoc.username ?? ''),
        displayName: String(targetDoc.displayName ?? ''),
        avatarUrl: String(targetDoc.avatarUrl ?? ''),
        coverImageUrl: resolvedCover,
        bio: resolvedBio,
        location: resolvedLocation,
        isOwnProfile: false,
        restricted: false,
        restrictionReason: '',
        discoverable: isDiscoverable,
        profileVisibility,
        bioVisibility,
        locationVisibility,
        interestsVisibility,
        communitiesVisibility,
        onlineVisibility,
        activityVisibility,
        canViewBio,
        canViewLocation,
        canViewInterests,
        canViewCommunities,
        canViewActivity,
        canViewPresence,
        interests: targetInterests,
        sharedInterests,
        communities: resolvedCommunities,
        sharedCommunityIds,
        activities: resolvedActivities,
        canMessage,
        messageRoute,
        messageReason,
        canCall,
        callReason,
        callPermission,
        firstMessageMode,
        messagePermission,
        existingConversationId,
        joinedAt: toIsoOrNull(targetDoc.createdAt),
        previousUsernames: [],
      },
    });
  } catch (err) {
    console.error('getProfileHandler error:', err);
    res.status(500).json({ error: 'Unable to load profile right now.' });
  }
}

export async function updateProfileHandler(req: AuthenticatedRequest, res: Response): Promise<void> {
  const caller = req.caller;
  if (!caller) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }

  const parsed = updateProfileSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      error: parsed.error.issues[0]?.message || 'Check your profile inputs.',
    });
    return;
  }

  try {
    const [callerDoc, myInterests, myCommunityIds] = await Promise.all([
      firestoreGetDoc(`users/${caller.uid}`, caller.idToken),
      firestoreRunQuery(
        { from: [{ collectionId: 'items' }], limit: 25 },
        caller.idToken,
        `userInterests/${caller.uid}`
      ).catch(() => []),
      getUserCommunityIds(caller.uid, caller.idToken),
    ]);

    if (!callerDoc) {
      res.status(404).json({ error: 'User profile not found.' });
      return;
    }

    const accountStatus = String(callerDoc.accountStatus ?? 'active');
    if (accountStatus === 'suspended' || accountStatus === 'deletion_pending') {
      res.status(403).json({ error: 'Your account status prohibits profile updates.' });
      return;
    }

    const data = parsed.data;
    const myCommSet = new Set(myCommunityIds);
    const verifiedPublicCommunityIds: string[] = [];

    for (const commId of data.visibleCommunityIds) {
      if (!myCommSet.has(commId)) continue;
      const comm = await firestoreGetDoc(`communities/${commId}`, caller.idToken).catch(() => null);
      if (comm && comm.visibility === 'public') {
        verifiedPublicCommunityIds.push(commId);
      }
    }

    const cleanBio = data.bio.trim();
    const cleanLocation = data.location.trim();
    const cleanAvatar = data.avatarUrl.trim();
    const cleanCover = data.coverImageUrl.trim();
    const cleanAvatarPath = (data.avatarStoragePath ?? '').trim();
    const cleanCoverPath = (data.coverStoragePath ?? '').trim();

    // Redact fields on public users/{uid} when visibility is restricted
    const isProfileEveryone = data.profileVisibility === 'everyone';
    const publicBio = isProfileEveryone && data.bioVisibility === 'everyone' ? cleanBio : '';
    const publicLocation =
      isProfileEveryone && data.locationVisibility === 'everyone' ? cleanLocation : '';
    const publicCover = isProfileEveryone ? cleanCover : '';
    const publicVisibleCommunityIds =
      isProfileEveryone && data.communitiesVisibility === 'everyone'
        ? verifiedPublicCommunityIds
        : [];

    const resolvedCallPermission = normalizeCallPermission(
      data.callPermission ?? callerDoc.callPermission,
      'everyone'
    );

    const ops: FirestoreBatchOp[] = [
      {
        type: 'update',
        docPath: `users/${caller.uid}`,
        data: {
          displayName: data.displayName.trim(),
          bio: publicBio,
          location: publicLocation,
          avatarUrl: cleanAvatar,
          coverImageUrl: publicCover,
          avatarStoragePath: cleanAvatarPath,
          coverStoragePath: cleanCoverPath,
          visibleCommunityIds: publicVisibleCommunityIds,
          discoverable: data.discoverable,
          profileVisibility: data.profileVisibility,
          bioVisibility: data.bioVisibility,
          locationVisibility: data.locationVisibility,
          interestsVisibility: data.interestsVisibility,
          communitiesVisibility: data.communitiesVisibility,
          onlineVisibility: data.onlineVisibility,
          activityVisibility: data.activityVisibility,
          messagePermission: data.messagePermission,
          callPermission: resolvedCallPermission,
          firstMessageMode: data.firstMessageMode,
          recommendationEnabled: data.recommendationEnabled,
          updatedAt: SERVER_TIMESTAMP,
        },
      },
      {
        type: 'set',
        docPath: `users/${caller.uid}/private/profile`,
        data: {
          uid: caller.uid,
          bio: cleanBio,
          location: cleanLocation,
          coverImageUrl: cleanCover,
          avatarStoragePath: cleanAvatarPath,
          coverStoragePath: cleanCoverPath,
          visibleCommunityIds: verifiedPublicCommunityIds,
          updatedAt: SERVER_TIMESTAMP,
        },
      },
      {
        type: 'update',
        docPath: `userSettings/${caller.uid}`,
        data: {
          discoverable: data.discoverable,
          profile_visibility: data.profileVisibility,
          bio_visibility: data.bioVisibility,
          location_visibility: data.locationVisibility,
          interests_visibility: data.interestsVisibility,
          communities_visibility: data.communitiesVisibility,
          online_visibility: data.onlineVisibility,
          activity_visibility: data.activityVisibility,
          message_permission: data.messagePermission,
          call_permission: resolvedCallPermission,
          first_message_mode: data.firstMessageMode,
          recommendation_enabled: data.recommendationEnabled,
          updatedAt: SERVER_TIMESTAMP,
        },
      },
    ];

    const encodedInterests = myInterests
      .map((i) => encodeInterest(String(i.interestId ?? ''), String(i.label ?? '')))
      .filter((s) => s.length > 1)
      .slice(0, 25);

    const commBio =
      data.profileVisibility !== 'nobody' &&
      (data.bioVisibility === 'everyone' || data.bioVisibility === 'communities')
        ? cleanBio
        : '';
    const commLocation =
      data.profileVisibility !== 'nobody' &&
      (data.locationVisibility === 'everyone' || data.locationVisibility === 'communities')
        ? cleanLocation
        : '';
    const commCover = data.profileVisibility !== 'nobody' ? cleanCover : '';
    const commInterests =
      data.profileVisibility !== 'nobody' &&
      (data.interestsVisibility === 'everyone' || data.interestsVisibility === 'communities')
        ? encodedInterests
        : [];
    const commVisibleIds =
      data.profileVisibility !== 'nobody' &&
      (data.communitiesVisibility === 'everyone' || data.communitiesVisibility === 'communities')
        ? verifiedPublicCommunityIds
        : [];

    for (const commId of myCommunityIds.slice(0, 15)) {
      if (data.profileVisibility === 'nobody') {
        ops.push({
          type: 'delete',
          docPath: `users/${caller.uid}/communityAccess/${commId}`,
        });
      } else {
        ops.push({
          type: 'set',
          docPath: `users/${caller.uid}/communityAccess/${commId}`,
          data: {
            uid: caller.uid,
            communityId: commId,
            accountStatus:
              accountStatus === 'onboarding_incomplete' || accountStatus === 'deactivated'
                ? accountStatus
                : 'active',
            bio: commBio,
            location: commLocation,
            coverImageUrl: commCover,
            interests: commInterests,
            visibleCommunityIds: commVisibleIds,
            updatedAt: SERVER_TIMESTAMP,
          },
        });
      }
    }

    await firestoreCommitWrites(ops, caller.idToken);

    res.status(200).json({
      updated: true,
      visibleCommunityIds: verifiedPublicCommunityIds,
    });
  } catch (err) {
    console.error('updateProfileHandler error:', err);
    res.status(500).json({ error: 'Unable to save profile updates.' });
  }
}

export async function changeUsernameHandler(req: AuthenticatedRequest, res: Response): Promise<void> {
  const caller = req.caller;
  if (!caller) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }

  const parsed = changeUsernameSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      error:
        'Usernames must be 3–24 lowercase characters using letters, numbers, or underscores only.',
    });
    return;
  }

  const nextUsername = parsed.data.username;
  if (RESERVED_USERNAMES.has(nextUsername)) {
    res.status(400).json({ error: 'That username is reserved by RIVEN.' });
    return;
  }

  try {
    const callerDoc = await firestoreGetDoc(`users/${caller.uid}`, caller.idToken);
    if (!callerDoc) {
      res.status(404).json({ error: 'Profile not found.' });
      return;
    }

    const accountStatus = String(callerDoc.accountStatus ?? 'active');
    if (accountStatus === 'suspended' || accountStatus === 'deletion_pending') {
      res.status(403).json({ error: 'Account status restricts username changes.' });
      return;
    }

    const currentUsername = String(callerDoc.username ?? '').toLowerCase();
    const publicId = String(callerDoc.publicId ?? '');
    if (nextUsername === currentUsername) {
      res.status(200).json({ username: nextUsername, unchanged: true });
      return;
    }

    if (typeof callerDoc.usernameChangedAt === 'string') {
      const changedMs = Date.parse(callerDoc.usernameChangedAt);
      const sevenDaysMs = 7 * 24 * 3600 * 1000;
      if (!Number.isNaN(changedMs) && Date.now() - changedMs < sevenDaysMs) {
        const daysLeft = Math.ceil((sevenDaysMs - (Date.now() - changedMs)) / (24 * 3600 * 1000));
        res.status(429).json({
          error: `You can change your username again in ${daysLeft} day(s).`,
        });
        return;
      }
    }

    const existingTarget = await firestoreGetDoc(`usernames/${nextUsername}`, caller.idToken).catch(
      () => null
    );
    if (existingTarget) {
      const ownerUid = String(existingTarget.uid ?? '');
      const status = String(existingTarget.status ?? 'active');
      if (ownerUid !== caller.uid) {
        if (status === 'active') {
          res.status(409).json({ error: 'That username is already in use.' });
          return;
        }
        if (status === 'cooldown' && typeof existingTarget.reservedUntil === 'string') {
          const untilMs = Date.parse(existingTarget.reservedUntil);
          if (!Number.isNaN(untilMs) && untilMs > Date.now()) {
            res.status(409).json({
              error: 'That username is temporarily held in an anti-impersonation cooldown.',
            });
            return;
          }
        }
      }
    }

    const cooldownUntil = new Date(Date.now() + 14 * 24 * 3600 * 1000);
    const prevList = Array.isArray(callerDoc.previousUsernames)
      ? (callerDoc.previousUsernames as string[])
      : [];
    const nextPrevious = [currentUsername, ...prevList.filter((u) => u !== currentUsername)].slice(
      0,
      5
    );

    const ops: FirestoreBatchOp[] = [];
    if (currentUsername) {
      ops.push({
        type: 'update',
        docPath: `usernames/${currentUsername}`,
        data: {
          status: 'cooldown',
          reservedUntil: cooldownUntil,
          updatedAt: SERVER_TIMESTAMP,
        },
      });
    }

    if (existingTarget) {
      const isSameOwner = String(existingTarget.uid ?? '') === caller.uid;
      const updateData: Record<string, unknown> = {
        uid: caller.uid,
        publicId,
        username: nextUsername,
        status: 'active',
        reservedUntil: new Date(0),
        updatedAt: SERVER_TIMESTAMP,
      };
      if (!isSameOwner) {
        updateData.createdAt = SERVER_TIMESTAMP;
      }
      ops.push({
        type: 'update',
        docPath: `usernames/${nextUsername}`,
        data: updateData,
      });
    } else {
      ops.push({
        type: 'set',
        docPath: `usernames/${nextUsername}`,
        data: {
          uid: caller.uid,
          publicId,
          username: nextUsername,
          status: 'active',
          createdAt: SERVER_TIMESTAMP,
          updatedAt: SERVER_TIMESTAMP,
        },
      });
    }

    ops.push({
      type: 'update',
      docPath: `users/${caller.uid}`,
      data: {
        username: nextUsername,
        usernameChangedAt: SERVER_TIMESTAMP,
        previousUsernames: nextPrevious,
        updatedAt: SERVER_TIMESTAMP,
      },
    });

    await firestoreCommitWrites(ops, caller.idToken);
    res.status(200).json({ username: nextUsername, previousUsernames: nextPrevious });
  } catch (err) {
    console.error('changeUsernameHandler error:', err);
    res.status(500).json({ error: 'Unable to update username.' });
  }
}
