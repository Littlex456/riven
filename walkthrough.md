# Security Summary

**Reviewed Files**: 42
**Issues Resolved**: 6

### Issues Resolved
| Area | File | Line | What Was Happening | Impact | Status | How It Was Fixed |
|---|---|---|---|---|---|---|
| Live Presence Visibility Leak | `server/routes/messaging.ts`, `server/services/realtimeHub.ts` | 433, 56 | The presence query handler registered all requested peer IDs as live stream watchers before verifying blocks, active status, and `onlineVisibility` privacy rules. | High | Fixed | Moved watcher registration strictly after block, active account, and community-visibility checks, enforced `nobody` suppression in `getRawEffectivePresence`, and pruned stale watcher edges when visibility tightens. |
| Missing Account Restriction Checks | `server/routes/invitations.ts`, `server/routes/messaging.ts`, `server/services/memoryEngine.ts` | 43, 251, 1544 | Link previews, invitation token verification/creation, real-time presence/typing endpoints, and memory reconciliation did not verify `accountStatus === 'active'`. | High | Fixed | Added active-account checks across all invitation, messaging/real-time, and memory mutation handlers so suspended, deactivated, or deletion-pending accounts fail closed. |
| Shared Group Memory Listing Exposure | `firestore.rules`, `src/services/memoryService.ts`, `server/services/memoryEngine.ts` | 1692, 60, 555 | `allow list` rules on `memories`, `memorySources`, and `memoryRecaps` allowed a broad `ownerId == request.auth.uid` match, which could let a former group member continue listing shared memories they previously triggered. | High | Fixed | Updated all personal-scope queries on client and server to filter explicitly by `scope == 'personal'` alongside `ownerId`, and tightened Firestore `allow list` rules to remove the un-scoped `ownerId` fallback. |
| Unsafe Link & Media URI Schemes | `firestore.rules`, `src/features/messaging/MessageBubble.tsx`, `src/features/messaging/ConversationThread.tsx` | 349, 510, 392, 796 | Community `imageUrl`, message `linkPreview.url`, attachment `downloadUrl`, and lightbox downloads lacked strict scheme checks against `javascript:` or executable `data:image/svg+xml` payloads. | High | Fixed | Enforced `^https?://.*` pattern validation in Firestore rules and `communityCreateSchema`, and added `isSafeHttpUrl` / `isSafeMediaOrDownloadUrl` checks before rendering anchors, images, audio players, or download links. |
| RTDB Online Visibility Override | `src/services/realtimeService.ts`, `src/app/providers/FirebaseProvider.tsx` | 123, 398, 179 | Realtime Database presence writes hardcoded `visibility: 'everyone'` instead of passing the user's `online_visibility` privacy setting. | Medium | Fixed | Propagated `settings.online_visibility` into `realtimeManager` and enforced `state: 'offline'` whenever `online_visibility` is `'nobody'`. |
| Serverless Background Job Truncation | `server/services/memoryEngine.ts` | 871 | `enqueueExtractionJob` scheduled extraction with `setImmediate` after returning `200`, which serverless runtimes (such as Vercel Functions) can terminate before Gemini extraction finishes. | Medium | Fixed | Added a serverless runtime guard (`VERCEL` / `AWS_LAMBDA_FUNCTION_NAME`) that awaits extraction cleanly inside the fire-and-forget `/api/memory/enqueue` request without blocking message sending. |

### Safeguards Verified
| Area | File | How It's Protected |
|---|---|---|
| API Keys & Secrets | `server/services/geminiClient.ts`, `.env.example` | `GEMINI_API_KEY` is read strictly server-side from `process.env` and never bundled into client `VITE_*` assets. |
| Token & Email Verification | `server/middleware/auth.ts` | Protected Express routes verify Firebase ID tokens via Firebase Admin SDK (`verifyIdToken`) and require `email_verified === true`. |
| Rate Limiting | `server/middleware/rateLimit.ts`, `server/app.ts` | Per-identity sliding-window rate limits protect all identity, invitation, discovery, messaging, real-time, and memory endpoints (`HTTP 429` with `Retry-After`). |
| Link Preview Fetch Safety | `server/routes/messaging.ts` | Rejects non-`http(s)` protocols, disables automatic redirects (`redirect: 'manual'`), applies a 3.5s timeout, caps HTML reads at 64 KB, and blocks loopback, link-local metadata, and private IPv4/IPv6 ranges. |
| AI Prompt Isolation & Provenance | `server/services/memoryEngine.ts` | Strips delimiter/system tags from untrusted chat messages inside `<UNTRUSTED_CONVERSATION_DATA>` blocks and post-validates Gemini citations against authorized conversation `msgId` values. |
| Direct-Access Database Security | `firestore.rules` | Default-deny root rule, strict field allowlists (`hasOnly`), immutable `role`/`accountStatus` protections, server-timestamp verification, and membership-gated conversation/memory reads. |

---

## PoC Verification

### Unverified or Unauthenticated Access to Protected Backend Routes

#### Summary
| Field | Value |
|---|---|
| Issue Type | Missing Sign-In & Verification Check |
| Impact | High |
| Affected File | `server/middleware/auth.ts:82`, `server/routes/invitations.ts:43`, `server/routes/messaging.ts:251` |
| Test Scenario | `POST /api/memory/ask`, `POST /api/discovery/search`, `POST /api/messaging/link-preview`, `POST /api/invitations/create`, and `POST /api/realtime/presence/query` sent with no `Authorization: Bearer` header. |

#### How It Was Fixed
Every protected route mounts `requireVerifiedAuth` in `server/app.ts`, verifying the Firebase ID token signature and `email_verified` claim, while route handlers additionally check `users/{uid}.accountStatus === 'active'` against Firestore before executing logic.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Requests arrive at `/api/memory/ask` and sibling endpoints without an `Authorization` header. | Enters `requireVerifiedAuth` middleware |
| 2 | `verifyBearerToken(req.headers.authorization)` at `server/middleware/auth.ts:53` throws on missing Bearer prefix. | Caught by middleware at line 95 |
| 3 | Response returns HTTP `401` `{ error: "Authentication required. Please sign in again." }` before reaching handlers; handlers also check `accountStatus === 'active'` (`invitations.ts:44`, `messaging.ts:86`). | **Handled Safely** |

#### Conclusion
**Fix Verified** - Unauthenticated, unverified, and restricted-account callers cannot invoke privileged discovery, invitation, messaging, or Gemini memory routes.

---

### Real-Time SSE Presence Privacy Bypass

#### Summary
| Field | Value |
|---|---|
| Issue Type | Broken Privacy Access Control |
| Impact | High |
| Affected File | `server/routes/messaging.ts:496`, `server/services/realtimeHub.ts:47` |
| Test Scenario | A watcher subscribes via `setWatchedPeers('viewer_1', ['target_1'])` and `target_1` sets `onlineVisibility` to `'nobody'` (or switches away from `'everyone'`). |

#### How It Was Fixed
Moved `setWatchedPeers` in `realtimePresenceQueryHandler` after block, `accountStatus === 'active'`, and `onlineVisibility` community checks, updated `getRawEffectivePresence` to force `'offline'` when `onlineVisibility === 'nobody'`, and cleared stale watcher edges after emitting the `'offline'` transition.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | `realtimePresenceQueryHandler` checks blocks, active account state, and shared communities at `server/routes/messaging.ts:456-487` before appending to `authorizedWatchUids`. | Unauthorized targets excluded |
| 2 | `setPresenceHeartbeat('target_1', 'dev_a', 'online', 'nobody')` sets `status = 'offline'` in `getRawEffectivePresence` (`realtimeHub.ts:116`), broadcasts `'offline'` once to clear viewer UI, then removes `target_1` from all watcher sets (`realtimeHub.ts:86`). | Stale watcher edge pruned |
| 3 | Subsequent heartbeat with `'everyone'` no longer pushes live SSE presence events to `'viewer_1'` without re-authorization. | **Handled Safely** |

#### Conclusion
**Fix Verified** - Users with active blocks, restricted status, or `onlineVisibility: 'nobody'` / `'communities'` can no longer leak live SSE presence transitions to unauthorized watchers.

---

### Former Group Member Shared Memory Listing Bypass

#### Summary
| Field | Value |
|---|---|
| Issue Type | Cross-Scope Data Exposure in Database Rules |
| Impact | High |
| Affected File | `firestore.rules:1692`, `firestore.rules:1734`, `firestore.rules:1801` |
| Test Scenario | A former group member queries `memories`, `memorySources`, or `memoryRecaps` where `scope == 'shared'` and `ownerId == formerMemberUid` after leaving or being removed from the group. |

#### How It Was Fixed
Updated all personal-scope queries on both frontend (`src/services/memoryService.ts`) and backend (`server/services/memoryEngine.ts`) to require `scope == 'personal'` alongside `ownerId == uid`, and removed the bare `|| existing().ownerId == request.auth.uid` branch from Firestore `allow list` rules.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Removed member sends a Firestore list query matching `ownerId == uid` without active group membership. | Evaluated by `firestore.rules:1692-1695` |
| 2 | `existing().scope == 'personal'` evaluates `false` for `'shared'` documents, and `isConversationActiveMember(existing().conversationId)` evaluates `false` because `membershipStatus != 'active'`. | Access check fails |
| 3 | Firestore rejects the query immediately (`PERMISSION_DENIED`), while active personal queries (`scope == 'personal' && ownerId == uid`) succeed cleanly. | **Handled Safely** |

#### Conclusion
**Fix Verified** - Departed or removed group members immediately lose read and list access to shared conversation memories, sources, and recaps.

---

### Unsafe URI Scheme Injection in Links & Attachments

#### Summary
| Field | Value |
|---|---|
| Issue Type | Client Script Injection & Schema Bypass |
| Impact | High |
| Affected File | `src/lib/validation/primitives.ts:230`, `src/features/messaging/MessageBubble.tsx:392`, `firestore.rules:509` |
| Test Scenario | Untrusted URLs such as `javascript:alert(1)`, `data:text/html,<script>alert(1)</script>`, and `data:image/svg+xml;base64,PHN2Zz4=` passed to community image URL, link preview anchor, and attachment download handlers. |

#### How It Was Fixed
Enforced `^https?://.*` pattern checks on `communities.imageUrl`, `messages.linkPreview.url`, and `conversationAttachments.downloadUrl` in `firestore.rules`, and gated client rendering/downloads behind `isSafeHttpUrl` and `isSafeMediaOrDownloadUrl` (excluding SVG and HTML data URIs).

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Malicious `javascript:alert(1)` or `data:image/svg+xml;base64,...` arrives at schema validation or `MessageBubble` / `ConversationThread` renderers. | Reaches scheme validators |
| 2 | `validateExternalHttpUrl` rejects non-`http(s)` protocols (`primitives.ts:212`) and `SAFE_ATTACHMENT_DATA_URL_REGEX` rejects SVG/HTML data URLs (`primitives.ts:234`). | Validators return `false` |
| 3 | UI skips unsafe `<a href>` / lightbox download rendering, and Firestore rejects writes failing `^https?://.*`. | **Handled Safely** |

#### Conclusion
**Fix Verified** - Scriptable URI schemes cannot be persisted via community/message/attachment writes or executed through chat message links and downloads.
