import type { Response } from 'express';
import { z } from 'zod';
import type { AuthenticatedRequest } from '../middleware/auth.ts';
import { firestoreGetDoc, firestoreRunQuery } from '../services/firestoreRest.ts';

const searchBodySchema = z.object({
  query: z.string().trim().min(1).max(64),
  filter: z.enum(['all', 'people', 'communities']).default('all'),
});

interface PersonMatch {
  uid: string;
  publicId: string;
  username: string;
  displayName: string;
  bio: string;
  location: string;
  avatarUrl: string;
  messagePermission: string;
  firstMessageMode: string;
}

interface CommunityMatch {
  id: string;
  slug: string;
  name: string;
  description: string;
  imageUrl: string;
  visibility: string;
  category: string;
  memberCount: number;
}

async function ensureCallerActive(uid: string, idToken: string): Promise<Record<string, unknown> | null> {
  const callerDoc = await firestoreGetDoc(`users/${uid}`, idToken);
  if (!callerDoc) return null;
  if (callerDoc.accountStatus !== 'active') {
    throw new Error(`ACCOUNT_STATUS:${String(callerDoc.accountStatus)}`);
  }
  return callerDoc;
}

async function getCallerBlockedSet(uid: string, idToken: string): Promise<Set<string>> {
  const rows = await firestoreRunQuery(
    {
      from: [{ collectionId: 'blocks' }],
      where: {
        fieldFilter: {
          field: { fieldPath: 'blockerUid' },
          op: 'EQUAL',
          value: { stringValue: uid },
        },
      },
      limit: 100,
    },
    idToken
  );
  const blocked = new Set<string>();
  for (const row of rows) {
    if (typeof row.blockedUid === 'string') blocked.add(row.blockedUid);
  }
  return blocked;
}

async function getCallerCommunityIds(uid: string, idToken: string): Promise<Set<string>> {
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
  );
  const ids = new Set<string>();
  for (const row of rows) {
    if (typeof row.communityId === 'string') ids.add(row.communityId);
  }
  return ids;
}

export async function discoverySearchHandler(
  req: AuthenticatedRequest,
  res: Response
): Promise<void> {
  const caller = req.caller;
  if (!caller) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }

  const parsed = searchBodySchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Enter a valid search term (1-64 characters).' });
    return;
  }

  try {
    await ensureCallerActive(caller.uid, caller.idToken);

    const raw = parsed.data.query.trim();
    const cleanHandle = raw.startsWith('@') ? raw.slice(1).toLowerCase() : raw.toLowerCase();
    const upperTerm = raw.toUpperCase();
    const filter = parsed.data.filter;

    const [blockedByCaller, callerCommunities] = await Promise.all([
      getCallerBlockedSet(caller.uid, caller.idToken),
      getCallerCommunityIds(caller.uid, caller.idToken),
    ]);

    let people: PersonMatch[] = [];
    if (filter === 'all' || filter === 'people') {
      const candidateUsers = await firestoreRunQuery(
        {
          from: [{ collectionId: 'users' }],
          where: {
            compositeFilter: {
              op: 'AND',
              filters: [
                {
                  fieldFilter: {
                    field: { fieldPath: 'discoverable' },
                    op: 'EQUAL',
                    value: { booleanValue: true },
                  },
                },
                {
                  fieldFilter: {
                    field: { fieldPath: 'accountStatus' },
                    op: 'EQUAL',
                    value: { stringValue: 'active' },
                  },
                },
                {
                  fieldFilter: {
                    field: { fieldPath: 'profileVisibility' },
                    op: 'NOT_EQUAL',
                    value: { stringValue: 'nobody' },
                  },
                },
              ],
            },
          },
          limit: 50,
        },
        caller.idToken
      );

      const matched = candidateUsers.filter((u) => {
        const uid = String(u.uid ?? '');
        if (!uid || uid === caller.uid || blockedByCaller.has(uid)) return false;

        const username = String(u.username ?? '').toLowerCase();
        const publicId = String(u.publicId ?? '').toUpperCase();
        const displayName = String(u.displayName ?? '').toLowerCase();
        const visibility = String(u.profileVisibility ?? 'everyone');

        if (visibility === 'nobody') return false;

        return (
          username.includes(cleanHandle) ||
          publicId === upperTerm ||
          publicId.includes(upperTerm) ||
          displayName.includes(cleanHandle)
        );
      });

      const verifiedMatches = await Promise.all(
        matched.slice(0, 20).map(async (u): Promise<PersonMatch | null> => {
          const uid = String(u.uid ?? '');
          const visibility = String(u.profileVisibility ?? 'everyone');

          // Confirm target has not blocked caller (getDoc returns null if forbidden/404)
          const reciprocalBlock = await firestoreGetDoc(
            `blocks/${uid}_${caller.uid}`,
            caller.idToken
          );
          if (reciprocalBlock) return null;

          if (visibility === 'communities') {
            let sharesCommunity = false;
            for (const commId of callerCommunities) {
              const member = await firestoreGetDoc(
                `communities/${commId}/members/${uid}`,
                caller.idToken
              );
              if (member) {
                sharesCommunity = true;
                break;
              }
            }
            if (!sharesCommunity) return null;
          }

          return {
            uid,
            publicId: String(u.publicId ?? ''),
            username: String(u.username ?? ''),
            displayName: String(u.displayName ?? ''),
            bio: String(u.bio ?? ''),
            location: String(u.location ?? ''),
            avatarUrl: String(u.avatarUrl ?? ''),
            messagePermission: String(u.messagePermission ?? 'everyone'),
            firstMessageMode: String(u.firstMessageMode ?? 'requests'),
          };
        })
      );

      people = verifiedMatches.filter((p): p is PersonMatch => p !== null);
    }

    let communities: CommunityMatch[] = [];
    if (filter === 'all' || filter === 'communities') {
      const publicCommunities = await firestoreRunQuery(
        {
          from: [{ collectionId: 'communities' }],
          where: {
            fieldFilter: {
              field: { fieldPath: 'visibility' },
              op: 'EQUAL',
              value: { stringValue: 'public' },
            },
          },
          limit: 50,
        },
        caller.idToken
      );

      communities = publicCommunities
        .filter((c) => {
          const name = String(c.name ?? '').toLowerCase();
          const slug = String(c.slug ?? '').toLowerCase();
          const desc = String(c.description ?? '').toLowerCase();
          const category = String(c.category ?? '').toLowerCase();
          return (
            name.includes(cleanHandle) ||
            slug.includes(cleanHandle) ||
            desc.includes(cleanHandle) ||
            category.includes(cleanHandle)
          );
        })
        .slice(0, 20)
        .map((c) => ({
          id: String(c.id ?? c._id ?? ''),
          slug: String(c.slug ?? ''),
          name: String(c.name ?? ''),
          description: String(c.description ?? ''),
          imageUrl: String(c.imageUrl ?? ''),
          visibility: String(c.visibility ?? 'public'),
          category: String(c.category ?? ''),
          memberCount: typeof c.memberCount === 'number' ? c.memberCount : 1,
        }));
    }

    res.status(200).json({ people, communities });
  } catch (err) {
    if (err instanceof Error && err.message.startsWith('ACCOUNT_STATUS:')) {
      res.status(403).json({ error: 'Your account status does not permit discovery searches.' });
      return;
    }
    console.error('discoverySearchHandler error:', err);
    res.status(500).json({ error: 'Search failed. Please try again.' });
  }
}

export async function discoverySuggestionsHandler(
  req: AuthenticatedRequest,
  res: Response
): Promise<void> {
  const caller = req.caller;
  if (!caller) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }

  try {
    const callerDoc = await ensureCallerActive(caller.uid, caller.idToken);
    const dismissed = new Set<string>(
      Array.isArray(callerDoc?.dismissedSuggestionUids)
        ? (callerDoc?.dismissedSuggestionUids as string[])
        : []
    );

    const [callerInterestsRows, blockedByCaller, callerCommunities, candidateUsers] =
      await Promise.all([
        firestoreRunQuery(
          {
            from: [{ collectionId: 'items' }],
            limit: 20,
          },
          caller.idToken,
          `userInterests/${caller.uid}`
        ).catch(() => []),
        getCallerBlockedSet(caller.uid, caller.idToken),
        getCallerCommunityIds(caller.uid, caller.idToken),
        firestoreRunQuery(
          {
            from: [{ collectionId: 'users' }],
            where: {
              compositeFilter: {
                op: 'AND',
                filters: [
                  {
                    fieldFilter: {
                      field: { fieldPath: 'discoverable' },
                      op: 'EQUAL',
                      value: { booleanValue: true },
                    },
                  },
                  {
                    fieldFilter: {
                      field: { fieldPath: 'accountStatus' },
                      op: 'EQUAL',
                      value: { stringValue: 'active' },
                    },
                  },
                  {
                    fieldFilter: {
                      field: { fieldPath: 'recommendationEnabled' },
                      op: 'EQUAL',
                      value: { booleanValue: true },
                    },
                  },
                  {
                    fieldFilter: {
                      field: { fieldPath: 'profileVisibility' },
                      op: 'NOT_EQUAL',
                      value: { stringValue: 'nobody' },
                    },
                  },
                ],
              },
            },
            limit: 30,
          },
          caller.idToken
        ),
      ]);

    const callerInterestMap = new Map<string, string>();
    for (const item of callerInterestsRows) {
      if (typeof item.interestId === 'string' && typeof item.label === 'string') {
        callerInterestMap.set(item.interestId, item.label);
      }
    }

    const suggestions: Array<PersonMatch & { reason: string }> = [];

    for (const u of candidateUsers) {
      const uid = String(u.uid ?? '');
      if (!uid || uid === caller.uid || blockedByCaller.has(uid) || dismissed.has(uid)) {
        continue;
      }
      if (String(u.profileVisibility ?? 'everyone') === 'nobody') continue;

      const theirInterests = await firestoreRunQuery(
        {
          from: [{ collectionId: 'items' }],
          limit: 15,
        },
        caller.idToken,
        `userInterests/${uid}`
      ).catch(() => []);

      const sharedLabels: string[] = [];
      for (const item of theirInterests) {
        const interestId = String(item.interestId ?? '');
        if (callerInterestMap.has(interestId)) {
          sharedLabels.push(callerInterestMap.get(interestId) ?? interestId);
        }
      }

      let reason = '';
      if (sharedLabels.length > 0) {
        reason =
          sharedLabels.length === 1
            ? `You both selected ${sharedLabels[0]}.`
            : `Shared interests: ${sharedLabels.slice(0, 2).join(', ')}.`;
      } else {
        for (const commId of callerCommunities) {
          const member = await firestoreGetDoc(
            `communities/${commId}/members/${uid}`,
            caller.idToken
          );
          if (member) {
            const comm = await firestoreGetDoc(`communities/${commId}`, caller.idToken);
            if (comm && comm.visibility === 'public') {
              reason = `Both active in ${String(comm.name ?? 'a public community')}.`;
              break;
            }
          }
        }
      }

      if (!reason) continue;

      suggestions.push({
        uid,
        publicId: String(u.publicId ?? ''),
        username: String(u.username ?? ''),
        displayName: String(u.displayName ?? ''),
        bio: String(u.bio ?? ''),
        location: String(u.location ?? ''),
        avatarUrl: String(u.avatarUrl ?? ''),
        messagePermission: String(u.messagePermission ?? 'everyone'),
        firstMessageMode: String(u.firstMessageMode ?? 'requests'),
        reason,
      });

      if (suggestions.length >= 12) break;
    }

    res.status(200).json({ suggestions });
  } catch (err) {
    if (err instanceof Error && err.message.startsWith('ACCOUNT_STATUS:')) {
      res.status(403).json({ error: 'Your account status does not permit suggestions.' });
      return;
    }
    console.error('discoverySuggestionsHandler error:', err);
    res.status(500).json({ error: 'Unable to load suggestions.' });
  }
}
