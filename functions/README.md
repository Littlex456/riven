# RIVEN Trusted Backend Functions

Scheduled Cloud Functions (v2) providing reliable background automation for RIVEN once deployed on a Firebase Blaze project.

## Included Scheduled Workers (`src/index.ts`)
- `sweepExpiredMoments` (every 15 minutes): expires active 24-hour Moments and removes their Storage objects under `moment-media/`.
- `sweepStaleCalls` (every 10 minutes): marks stale ringing calls as `missed`.
- `sweepDisappearingMessages` (every 15 minutes): clears expired disappearing messages.
- `deliverScheduledMessages` (every 5 minutes): delivers due scheduled messages atomically into their target conversations.
- `cleanupExpiredExportJobs` (every 6 hours): marks expired `dataExportJobs` as `expired` and revokes their download tokens.

## Deployment Steps (Blaze Project Required)
1. Upgrade the Firebase project from Starter Tier to Blaze.
2. Grant the runtime service account scoped IAM roles (`roles/datastore.user`, `roles/storage.objectAdmin`, `roles/firebaseauth.admin` — avoid Owner/Editor).
3. Install dependencies and build:
   ```bash
   cd functions && npm install && npm run build
   ```
4. Deploy rules, indexes, and functions from project root:
   ```bash
   firebase deploy --only firestore:rules,firestore:indexes,storage,database,functions
   ```
5. To grant platform administrator access for `/admin/moderation`, create an empty document at `admins/<USER_UID>` in the Firestore console.
