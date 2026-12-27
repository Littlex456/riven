# RIVEN Security Specification (Phase 0 TDD — Stages 1–3)

## 1. Core Data Invariants
1. **Identity Integrity:** A `users/{uid}` document cannot change its `uid`, `publicId`, or `createdAt` after creation, and its `uid` must equal `request.auth.uid` and the document ID.
2. **PII Isolation:** Private email and verification records live exclusively in `users/{uid}/private/info` and are readable/writable only by `uid`.
3. **Username Uniqueness:** No user can claim, overwrite, or delete another user's reservation in `usernames/{usernameLower}`.
4. **Block Enforcement:** A user cannot send a `messageRequest`, `invitation`, `directPairs` link, `conversation`, `message`, or `notification` when a `blocks/{recipient}_{sender}` or `blocks/{sender}_{recipient}` record exists.
5. **Terminal State Locking:** `messageRequests`, `invitations`, and deleted `conversations` cannot transition out of terminal states (`accepted`, `declined`, `revoked`, `deleted`).
6. **Role Escalation Guard (Communities & Groups):** Joining a community or group can only create a `member` role unless creating the parent container atomically (`getAfter`). Group owners alone can promote/demote `admin` or transfer ownership.
7. **Unverified User Gate:** All messaging, membership, attachment, reaction, and notification writes require `request.auth.token.email_verified == true`.
8. **Query Boundary & Former-Member Revocation:** Every `allow list` rule evaluates `resource.data` or bound membership records; users whose `conversationMembers` `membershipStatus` becomes `'left'` or `'removed'` immediately lose all read/write access to `conversations`, `messages`, `reactions`, `receipts`, and `attachments`.
9. **Read Receipt & Inbox Privacy:** Pinned/archived/muted flags and personal `lastReadAt` live in owner-only `userInboxStates/{uid}_{conversationId}`. Shared `receipts/{uid}` can only be written by `uid` and strictly forbids `lastReadAt`/`lastReadMessageId` when `readReceiptsEnabled == false`.

## 2. Adversarial "Dirty Dozen" Payloads (Expected: `PERMISSION_DENIED`)
1. **Identity Spoofing on User Create:** Create `users/userB` while authenticated as `userA` with `uid: "userB"`.
2. **Shadow Field Injection on Message Create:** Create `conversations/{c}/messages/{m}` adding ghost key `"adminOverride": true`.
3. **Former Member Message Snooping:** User with `membershipStatus: "removed"` attempts `get` or `list` on `conversations/{c}/messages`.
4. **Sender Impersonation:** User A creates a message in shared conversation `{c}` with `senderId: "userB"`.
5. **Cross-User Read Receipt Forgery:** User A updates `conversations/{c}/receipts/userB` to mark messages read on User B's behalf.
6. **Hidden Read Receipt Leak:** User writes `conversations/{c}/receipts/userA` with `readReceiptsEnabled: false` while still including `lastReadAt`.
7. **Blocked User Direct Message Bypass:** User A creates `conversations/{c}/messages/{m}` in a direct conversation with User B when `blocks/userB_userA` exists.
8. **Group Role Self-Escalation:** Ordinary group member updates their own `conversationMembers/{c}_{uid}` to `role: "admin"` or `"owner"`.
9. **Reaction Spoofing / Tampering:** User A creates or deletes `conversations/{c}/reactions/{msgId}_userB`.
10. **Foreign Message Edit / Delete:** User A edits or soft-deletes (`deleted: true`) a message authored by User B.
11. **Attachment Access Outside Membership:** Non-member or former member attempts `get` on `conversations/{c}/attachments/{attId}`.
12. **Private Inbox State Enumeration:** User A attempts `get` or `list` on `userInboxStates/userB_{c}`.

## 3. Part 4: Live Rooms Invariants
1. **Visibility & Discovery Isolation:** Private rooms and private community rooms are never listable by unauthorized callers. Community room access checks live `communities/{communityId}/members/{uid}`. Creating a room in a private community requires community owner or moderator permission.
2. **Role & Moderation Authority:** Room role changes (`co_host`, `moderator`, `speaker`, `listener`), speaking approvals, mutes, removals, and revocations are verified server-side and in Firestore rules against `hostUid`, `coHostUids`, `moderatorUids`, or community owner/moderator status.
3. **Deterministic Speaking Requests:** `speakingRequests/{uid}` is keyed strictly by the requester's `uid`, preventing duplicate pending requests per room.
4. **Hashed & Revocable Invitations:** Shareable links store only SHA-256 `tokenHash`, enforce expiration and `maxUses`, and create a deterministic `invitations/accepted_{uid}` doc upon server verification so unauthorized callers cannot self-append to `invitedUids`.
5. **Terminal State & Audit Trail:** `ended` and `cancelled` rooms reject further edits/joins; `moderationLogs` are append-only (`allow update, delete: if false`).
6. **Host Disconnect Recovery:** Co-hosts can assume `hostUid` only after `request.time > hostLastHeartbeatAt + 95s`; abandoned rooms can be ended by active participants only after `request.time > hostLastHeartbeatAt + 300s`.

