# RIVEN Data Model & Security Architecture

This document defines the canonical Firestore, Realtime Database, and Cloud Storage structure for **RIVEN**. It separates Stage 1 foundational collections (implemented in `firebase-blueprint.json` and `firestore.rules`) from Stage 2–4 collections planned for subsequent build stages.

---

## Core Design Principles

1. **Immutable Identity Anchors:** Every user has a Firebase Auth `uid`, a permanent non-recycled `publicId` (`rvn_<12chars>`), a mutable unique `username` (enforced via `usernames/{usernameLower}`), and a non-unique `displayName`. All relationships (`blocks`, `communityMembers`, `conversations`, `memories`) reference `uid` / `publicId`, never `username`.
2. **PII Isolation (Split Collection Pattern):** Public identity data (`users/{uid}`) contains zero PII (`email`, `phone`, `authProvider`). Private PII is strictly isolated under `users/{uid}/private/info`, readable and writable only by the account owner.
3. **No Unbounded Document Arrays:** Messages, members, receipts, and memories live in dedicated collections or subcollections—never as unbounded arrays inside a parent document.
4. **Relational Sync & Server-Time Integrity:** Timestamps (`createdAt`, `updatedAt`, `joinedAt`) must equal `request.time` in Firestore Rules. Cross-document membership creation uses atomic batches validated with `existsAfter` / `getAfter`.
5. **No Client-Delegated Security:** Every `allow list` rule evaluates `resource.data` or bound membership records directly so queries without matching `where` clauses are rejected at the database boundary.

---

## Stage 1 & 2 Collections (Active Blueprint & Rules)

### 1. `users/{userId}`
- **Responsibility:** Public discoverable profile and protected account lifecycle state used across Connect, Discover, and Communities.
- **Document ID:** Firebase Auth `uid`.
- **Fields:** `uid`, `publicId` (`RVN-XXXXXX`, immutable), `username` (lowercase 3–24 chars), `displayName` (1–60), `bio` (<= 280), `location` (<= 80), `avatarUrl` (<= 500), `discoverable` (boolean), `messagePermission`, `firstMessageMode`, `profileVisibility`, `recommendationEnabled`, `accountStatus` (`pending_verification | onboarding_incomplete | active | suspended | deactivated | deletion_pending`), `role` (`user | admin`), `onboardingStep` (1–5), `onboardingCompleted`, `usernameChangedAt`, `previousUsernames` (<= 5), `dismissedSuggestionUids` (<= 50), `createdAt`, `updatedAt`.
- **Ownership & Permissions:**
  - **Read (`get`/`list`):** Owner always; signed-in non-restricted users when `discoverable == true && accountStatus == "active"` (and not blocked).
  - **Create:** Verified owner (`request.auth.uid == userId && email_verified == true`), enforcing `role == "user"`, immutable `publicId`, and atomic `publicIds/{publicId}` + `usernames/{username}` reservation.
  - **Update:** Verified owner; `uid`, `publicId`, `role`, and `createdAt` are immutable; users cannot edit or leave `suspended` / `deletion_pending` states.

### 2. `users/{userId}/private/info`
- **Responsibility:** Isolated private account PII (`email`, `emailVerified`).
- **Ownership & Permissions:** Strictly owner-only (`get`, `create`, `update`). `list` and `delete` denied.

### 3. `usernames/{usernameLower}` & `publicIds/{publicId}`
- **Responsibility:** Atomic uniqueness registries for mutable `@username` handles (with 14-day cooldown anti-impersonation lock on release) and permanent non-recycled `RVN-XXXXXX` public IDs.
- **Ownership & Permissions:** Point-`get` for signed-in users; `list` denied to prevent enumeration. `publicIds` is strictly append-only (`update`/`delete` denied).

### 4. `userSettings/{userId}`
- **Responsibility:** Owner-only privacy, messaging, visibility, and theme preferences (`discoverable`, `message_permission`, `first_message_mode`, `online_visibility`, `read_receipts_enabled`, `activity_visibility`, `recommendation_enabled`, `profile_visibility`, `theme_preference`, `updatedAt`).
- **Ownership & Permissions:** Strictly owner-only (`get`, `create`, `update`). `list` and `delete` denied.

### 5. `interests/{interestId}` & `userInterests/{uid}/items/{interestId}`
- **Responsibility:** 12 curated interest topics and per-user selected interest items (`uid`, `interestId`, `label`, `createdAt`).
- **Ownership & Permissions:** Owner manages `userInterests/{uid}/items/{interestId}`; signed-in users may read items only when `discoverable == true && recommendationEnabled == true` and unblocked.

### 6. `blocks/{blockId}` (`{blockerUid}_{blockedUid}`) & `reports/{reportId}`
- **Responsibility:** Directed user blocks enforced at database rules level, and abuse reports (`reporterUid`, `reportedUid`, `reason`, `explanation`, `referenceType`, `referenceId`, `status`).
- **Ownership & Permissions:** Strictly owner/reporter readable; reported users can never inspect reports or block lists targeting them.

### 7. `messageRequests/{requestId}`
- **Responsibility:** First-contact approval queue when recipient sets `first_message_mode = "requests"`. Enforces `isNotBlocked()` and `messagePermission != "nobody"`.

### 8. `invitations/{invitationId}` & `invitationClaims/{invitationId}_{uid}`
- **Responsibility:** Profile and community invitations storing only SHA-256 `tokenHash` (never raw tokens), `maxUses`, `usageCount`, `revoked`, and `expiresAt`.
- **Ownership & Permissions:** Creators list and revoke their own invitations; invitees verify tokens on the server and atomically redeem via `invitationClaims`.

### 9. `communities/{communityId}`, `communities/{communityId}/members/{uid}`, `communities/{communityId}/rooms/{roomId}`, & `userCommunities/{uid}_{communityId}`
- **Responsibility:** Public and private communities, isolated member rosters with RBAC (`owner | moderator | member`), discussion/announcement rooms, and a user-owned community index.
- **Ownership & Permissions:** Private community metadata and member rosters are strictly invisible to non-members; joining a private community requires an atomic `invitationClaims` proof matching `inviteId`.

---

## Planned Stage 2–4 Collections

| Collection | Path / Keying | Responsibility | Primary Ownership / Security Boundary |
| :--- | :--- | :--- | :--- |
| `conversations` | `conversations/{conversationId}` | 1:1, group, and room conversation metadata (`type`, `lastMessageAt`, `lastMessagePreview`, `directKey`) | Accessible only to verified active `conversationMembers/{conversationId}_{uid}` |
| `conversationMembers` | `conversationMembers/{conversationId}_{uid}` | Membership, role (`admin`/`member`), mute state, `lastReadAt` | Readable by co-members; self can update mute/`lastReadAt`; admins manage group roster |
| `messages` | `conversations/{conversationId}/messages/{messageId}` | Immutable message log (`senderUid`, `body`, `replyToId`, `reactionsSummary`, `attachmentIds`, `editedAt`, `deletedAt`) | Subcollection gated by parent `conversationMembers`; `senderUid == auth.uid`; announcement rooms restrict writes to moderators/owners |
| `messageReceipts` | `conversations/{conversationId}/receipts/{uid}` | Per-user read watermark (`lastReadMessageId`, `readAt`) respecting `showReadReceipts` | Written only by `uid`; readable by conversation members |
| `notifications` | `users/{uid}/notifications/{notificationId}` | Unread alerts for mentions, replies, requests, invitations, tasks | Readable/updatable (`readAt`) strictly by owner `uid`; created by trusted server/triggers |
| `memories` | `memories/{memoryId}` | AI-extracted decisions, commitments, summaries, tasks, dates (`scope`: `'personal' | 'shared'`, `ownerUid`, `conversationId`, `confidence`, `status`) | Personal memories strictly `ownerUid == auth.uid`; shared memories gated by `conversationMembers` |
| `memorySources` | `memories/{memoryId}/sources/{sourceId}` | Exact source citations (`conversationId`, `messageId`, `excerpt`, `authorUid`, `timestamp`) | Inherits parent memory visibility + verifies caller has access to referenced conversation |
| `tasks` | `conversations/{conversationId}/tasks/{taskId}` | Shared actionable tasks (`title`, `assigneeUid`, `dueAt`, `status`) | Conversation members |
| `polls` | `conversations/{conversationId}/polls/{pollId}` + `votes/{uid}` | Structured group polls with one-vote-per-member subcollection | Conversation members; users can only write their own `votes/{uid}` |
| `events` | `conversations/{conversationId}/events/{eventId}` | Shared dates/events (`title`, `startsAt`, `location`, `rsvpMap`) | Conversation members |
| `attachments` | `attachments/{attachmentId}` | Metadata pointing to Cloud Storage paths (`storagePath`, `mimeType`, `sizeBytes`, `conversationId`, `uploaderUid`) | Uploader creates with membership check; readable only by members of `conversationId` / `communityId` |

---

## Planned Realtime Database & Storage Paths

- **Firebase Realtime Database (Manual Console Enablement):**
  - `/presence/{uid}`: `{ state: "online" | "offline", lastChanged: ServerValue.TIMESTAMP }` — writable only by `auth.uid == uid`; readable only when `userSettings/{uid}.showOnlineStatus == true` (synced or checked via server/auth rules).
  - `/typing/{roomId}/{uid}`: `{ typing: boolean, updatedAt: number }` — gated by room membership.
- **Cloud Storage for Firebase (Manual Console Enablement):**
  - `/avatars/{uid}/{fileName}`: Owner write (`<= 5 MB`, `image/*`), authenticated read.
  - `/attachments/{conversationId}/{attachmentId}/{fileName}`: Size-capped (`<= 25 MB`), MIME-allowlisted, gated by Firestore membership check via backend signed URLs or Storage Security Rules.

---

## Required Composite Indexes (Stage 1 Baseline)

1. `users`: `(discoverable ASC, updatedAt DESC)`
2. `messageRequests`: `(recipientUid ASC, status ASC, createdAt DESC)` and `(senderUid ASC, status ASC, createdAt DESC)`
3. `invitations`: `(inviteeUid ASC, status ASC, createdAt DESC)` and `(inviterUid ASC, createdAt DESC)`
4. `communities`: `(visibility ASC, category ASC, memberCount DESC)`
5. `communityMembers`: `(uid ASC, joinedAt DESC)` and `(communityId ASC, role ASC)`
6. `communityRooms`: `(communityId ASC, createdAt ASC)`
