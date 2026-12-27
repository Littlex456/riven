import express from 'express';
import { requireVerifiedAuth } from './middleware/auth.ts';
import { rateLimitMiddleware } from './middleware/rateLimit.ts';
import { healthHandler } from './routes/health.ts';
import { checkUsernameHandler, generatePublicIdHandler } from './routes/identity.ts';
import { createInvitationTokenHandler, verifyInvitationHandler } from './routes/invitations.ts';
import { discoverySearchHandler, discoverySuggestionsHandler } from './routes/discovery.ts';
import {
  acknowledgeRulesHandler,
  banMemberHandler,
  cancelJoinRequestHandler,
  communityRecommendationsHandler,
  createAnnouncementHandler,
  createCommunityHandler,
  createEventHandler,
  createPostHandler,
  createRoomHandler,
  deleteAnnouncementHandler,
  deleteEventHandler,
  discoverCommunitiesHandler,
  dismissRecommendationHandler,
  generateCommunityRecapHandler,
  getCommunityDetailHandler,
  joinCommunityHandler,
  leaveCommunityHandler,
  listAuditLogsHandler,
  listBansHandler,
  listCategoriesHandler,
  listCommunityMemoryHandler,
  listCommunityReportsHandler,
  listJoinRequestsHandler,
  listMembersHandler,
  listMyCommunitiesHandler,
  listPendingCommunityInvitesHandler,
  listPostsHandler,
  moderatePostHandler,
  recommendationPrefHandler,
  removeMemberHandler,
  restoreBanHandler,
  reviewJoinRequestHandler,
  saveCommunityMemoryHandler,
  submitJoinRequestHandler,
  toggleEventRsvpHandler,
  updateCommunityHandler,
  updateMemberRoleHandler,
  updateReportStatusHandler,
} from './routes/communities.ts';
import {
  changeUsernameHandler,
  getProfileHandler,
  updateProfileHandler,
} from './routes/profiles.ts';
import {
  directPreflightHandler,
  linkPreviewHandler,
  realtimePresenceLeaveHandler,
  realtimePresenceQueryHandler,
  realtimePresenceUpdateHandler,
  realtimeReactionHandler,
  realtimeReactionSettingsGetHandler,
  realtimeReactionSettingsUpdateHandler,
  realtimeStreamHandler,
  realtimeTypingHandler,
} from './routes/messaging.ts';
import {
  getGroupAtmosphereHandler,
  setGroupAtmosphereHandler,
} from './routes/atmospheres.ts';
import {
  cleanupWhisperHandler,
  deliverScheduledMessagesHandler,
  openRevealHandler,
  openWhisperHandler,
  sweepDisappearingHandler,
  summarizeTranscriptHandler,
  transcribeMessageHandler,
  translateMessageHandler,
} from './routes/advancedMessaging.ts';
import {
  memoryAskHandler,
  memoryClearHandler,
  memoryEnqueueHandler,
  memoryProcessPendingHandler,
  memoryRecapHandler,
  memoryReconcileDeletedHandler,
  memoryStatusHandler,
} from './routes/memory.ts';
import {
  aiActionExtractHandler,
  aiAssistantStreamHandler,
  aiInsightsHandler,
  aiSmartSearchHandler,
  aiUsageHandler,
} from './routes/intelligence.ts';
import {
  cleanupMomentsHandler,
  cleanupStatusHandler,
  createMomentHandler,
  deleteMomentHandler,
  getMomentHandler,
  getMomentMediaHandler,
  getMomentViewersHandler,
  momentsFeedHandler,
  reactMomentHandler,
  recordMomentViewHandler,
} from './routes/moments.ts';
import {
  callHeartbeatHandler,
  callIceServersHandler,
  callMediaStateHandler,
  declineCallHandler,
  deleteCallHistoryEntryHandler,
  endCallHandler,
  getActiveCallsHandler,
  getCallCapabilitiesHandler,
  getCallHistoryHandler,
  initiateCallHandler,
  joinCallHandler,
  leaveCallBeaconHandler,
  leaveCallHandler,
  signalCallHandler,
  sweepStaleCallsHandler,
} from './routes/calls.ts';
import {
  cancelSpeakingRequestHandler,
  createLiveRoomHandler,
  createRoomInvitationsHandler,
  endLiveRoomHandler,
  getLiveRoomCapabilitiesHandler,
  getLiveRoomDetailHandler,
  heartbeatLiveRoomHandler,
  joinLiveRoomHandler,
  leaveLiveRoomBeaconHandler,
  leaveLiveRoomHandler,
  leaveStageHandler,
  listLiveRoomsHandler,
  liveRoomMediaStateHandler,
  moderateParticipantHandler,
  raiseHandHandler,
  refreshLiveRoomCredentialsHandler,
  respondRoomInvitationHandler,
  reviewSpeakingRequestHandler,
  revokeRoomInvitationHandler,
  signalLiveRoomHandler,
  startLiveRoomHandler,
  updateLiveRoomHandler,
  updateLiveRoomRoleHandler,
} from './routes/liveRooms.ts';
import {
  dispatchNotificationHandler,
  getNotificationCapabilitiesHandler,
  registerDeviceHandler,
  revokeDeviceHandler,
} from './routes/notifications.ts';
import {
  createExportHandler,
  deleteExportHandler,
  downloadExportHandler,
  getDeletionStatusHandler,
  getPrivacySummaryHandler,
  listExportsHandler,
  requestAccountDeletionHandler,
  retryAccountDeletionHandler,
} from './routes/privacy.ts';
import {
  adminUserActionHandler,
  listMyAppealsHandler,
  moderationOverviewHandler,
  moderationStatusHandler,
  reviewAppealHandler,
  submitAppealHandler,
  updateAdminReportHandler,
} from './routes/moderation.ts';

export function createApiApp(): express.Express {
  const app = express();

  app.disable('x-powered-by');
  app.use(express.json({ limit: '1mb' }));

  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'geolocation=(), payment=(), usb=()');
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
    res.setHeader('Cache-Control', 'no-store');
    next();
  });

  app.get('/api/health', healthHandler);

  // Trusted Identity Endpoints
  app.post(
    '/api/identity/generate-public-id',
    requireVerifiedAuth,
    rateLimitMiddleware('gen-pid', 10, 60_000),
    generatePublicIdHandler
  );
  app.post(
    '/api/identity/check-username',
    requireVerifiedAuth,
    rateLimitMiddleware('check-username', 40, 60_000),
    checkUsernameHandler
  );

  // Trusted Personal Profiles Endpoints
  app.get(
    '/api/profiles/:identifier',
    requireVerifiedAuth,
    rateLimitMiddleware('profile-get', 60, 60_000),
    getProfileHandler
  );
  app.post(
    '/api/profiles/update',
    requireVerifiedAuth,
    rateLimitMiddleware('profile-update', 30, 60_000),
    updateProfileHandler
  );
  app.post(
    '/api/profiles/username',
    requireVerifiedAuth,
    rateLimitMiddleware('profile-username', 10, 60_000),
    changeUsernameHandler
  );

  // Trusted Invitation Token Endpoints
  app.post(
    '/api/invitations/create',
    requireVerifiedAuth,
    rateLimitMiddleware('invite-create', 15, 3600_000),
    createInvitationTokenHandler
  );
  app.post(
    '/api/invitations/verify',
    requireVerifiedAuth,
    rateLimitMiddleware('invite-verify', 25, 60_000),
    verifyInvitationHandler
  );

  // Trusted Privacy-Aware Discovery Endpoints
  app.post(
    '/api/discovery/search',
    requireVerifiedAuth,
    rateLimitMiddleware('discover-search', 45, 60_000),
    discoverySearchHandler
  );
  app.get(
    '/api/discovery/suggestions',
    requireVerifiedAuth,
    rateLimitMiddleware('discover-suggestions', 25, 60_000),
    discoverySuggestionsHandler
  );

  // Trusted Communities, Discovery, Memberships, Moderation & Community Memory (Part 7)
  app.get('/api/communities/categories', requireVerifiedAuth, rateLimitMiddleware('comm-cats', 60, 60_000), listCategoriesHandler);
  app.get('/api/communities/discover', requireVerifiedAuth, rateLimitMiddleware('comm-disc', 60, 60_000), discoverCommunitiesHandler);
  app.get('/api/communities/recommendations', requireVerifiedAuth, rateLimitMiddleware('comm-rec', 30, 60_000), communityRecommendationsHandler);
  app.post('/api/communities/recommendations/:communityId/dismiss', requireVerifiedAuth, rateLimitMiddleware('comm-rec-dis', 40, 60_000), dismissRecommendationHandler);
  app.post('/api/communities/recommendations/preference', requireVerifiedAuth, rateLimitMiddleware('comm-rec-pref', 20, 60_000), recommendationPrefHandler);
  app.get('/api/communities/mine', requireVerifiedAuth, rateLimitMiddleware('comm-mine', 60, 60_000), listMyCommunitiesHandler);
  app.get('/api/communities/invitations/pending', requireVerifiedAuth, rateLimitMiddleware('comm-inv-pend', 40, 60_000), listPendingCommunityInvitesHandler);
  app.post('/api/communities', requireVerifiedAuth, rateLimitMiddleware('comm-create', 15, 60_000), createCommunityHandler);
  app.get('/api/communities/:communityId', requireVerifiedAuth, rateLimitMiddleware('comm-get', 90, 60_000), getCommunityDetailHandler);
  app.patch('/api/communities/:communityId', requireVerifiedAuth, rateLimitMiddleware('comm-upd', 30, 60_000), updateCommunityHandler);
  app.post('/api/communities/:communityId/join', requireVerifiedAuth, rateLimitMiddleware('comm-join', 30, 60_000), joinCommunityHandler);
  app.post('/api/communities/:communityId/leave', requireVerifiedAuth, rateLimitMiddleware('comm-leave', 30, 60_000), leaveCommunityHandler);
  app.post('/api/communities/:communityId/rules/acknowledge', requireVerifiedAuth, rateLimitMiddleware('comm-ack', 30, 60_000), acknowledgeRulesHandler);
  app.post('/api/communities/:communityId/requests', requireVerifiedAuth, rateLimitMiddleware('comm-req', 20, 60_000), submitJoinRequestHandler);
  app.delete('/api/communities/:communityId/requests/me', requireVerifiedAuth, rateLimitMiddleware('comm-req-del', 20, 60_000), cancelJoinRequestHandler);
  app.get('/api/communities/:communityId/requests', requireVerifiedAuth, rateLimitMiddleware('comm-reqs', 45, 60_000), listJoinRequestsHandler);
  app.post('/api/communities/:communityId/requests/:requesterUid/review', requireVerifiedAuth, rateLimitMiddleware('comm-req-rev', 45, 60_000), reviewJoinRequestHandler);
  app.get('/api/communities/:communityId/members', requireVerifiedAuth, rateLimitMiddleware('comm-mem', 60, 60_000), listMembersHandler);
  app.patch('/api/communities/:communityId/members/:uid/role', requireVerifiedAuth, rateLimitMiddleware('comm-role', 30, 60_000), updateMemberRoleHandler);
  app.delete('/api/communities/:communityId/members/:uid', requireVerifiedAuth, rateLimitMiddleware('comm-rem', 30, 60_000), removeMemberHandler);
  app.get('/api/communities/:communityId/bans', requireVerifiedAuth, rateLimitMiddleware('comm-bans', 40, 60_000), listBansHandler);
  app.post('/api/communities/:communityId/bans/:uid', requireVerifiedAuth, rateLimitMiddleware('comm-ban', 30, 60_000), banMemberHandler);
  app.post('/api/communities/:communityId/bans/:uid/restore', requireVerifiedAuth, rateLimitMiddleware('comm-unban', 30, 60_000), restoreBanHandler);
  app.post('/api/communities/:communityId/rooms', requireVerifiedAuth, rateLimitMiddleware('comm-room', 20, 60_000), createRoomHandler);
  app.post('/api/communities/:communityId/announcements', requireVerifiedAuth, rateLimitMiddleware('comm-ann', 20, 60_000), createAnnouncementHandler);
  app.delete('/api/communities/:communityId/announcements/:annId', requireVerifiedAuth, rateLimitMiddleware('comm-ann-del', 20, 60_000), deleteAnnouncementHandler);
  app.post('/api/communities/:communityId/events', requireVerifiedAuth, rateLimitMiddleware('comm-evt', 20, 60_000), createEventHandler);
  app.post('/api/communities/:communityId/events/:eventId/rsvp', requireVerifiedAuth, rateLimitMiddleware('comm-rsvp', 45, 60_000), toggleEventRsvpHandler);
  app.delete('/api/communities/:communityId/events/:eventId', requireVerifiedAuth, rateLimitMiddleware('comm-evt-del', 20, 60_000), deleteEventHandler);
  app.get('/api/communities/:communityId/posts', requireVerifiedAuth, rateLimitMiddleware('comm-posts', 90, 60_000), listPostsHandler);
  app.post('/api/communities/:communityId/posts', requireVerifiedAuth, rateLimitMiddleware('comm-post', 40, 60_000), createPostHandler);
  app.post('/api/communities/:communityId/posts/:postId/moderate', requireVerifiedAuth, rateLimitMiddleware('comm-pmod', 45, 60_000), moderatePostHandler);
  app.get('/api/communities/:communityId/audit-logs', requireVerifiedAuth, rateLimitMiddleware('comm-audit', 40, 60_000), listAuditLogsHandler);
  app.get('/api/communities/:communityId/reports', requireVerifiedAuth, rateLimitMiddleware('comm-reps', 40, 60_000), listCommunityReportsHandler);
  app.patch('/api/communities/:communityId/reports/:reportId', requireVerifiedAuth, rateLimitMiddleware('comm-rep-upd', 40, 60_000), updateReportStatusHandler);
  app.get('/api/communities/:communityId/memory', requireVerifiedAuth, rateLimitMiddleware('comm-memory', 45, 60_000), listCommunityMemoryHandler);
  app.post('/api/communities/:communityId/memory', requireVerifiedAuth, rateLimitMiddleware('comm-mem-save', 30, 60_000), saveCommunityMemoryHandler);
  app.post('/api/communities/:communityId/memory/recap', requireVerifiedAuth, rateLimitMiddleware('comm-mem-recap', 15, 60_000), generateCommunityRecapHandler);

  // Trusted Messaging Preflight, Safe Link Preview & Ephemeral Realtime Hub
  app.post(
    '/api/messaging/direct/preflight',
    requireVerifiedAuth,
    rateLimitMiddleware('dm-preflight', 45, 60_000),
    directPreflightHandler
  );
  app.post(
    '/api/messaging/link-preview',
    requireVerifiedAuth,
    rateLimitMiddleware('link-preview', 30, 60_000),
    linkPreviewHandler
  );
  app.post(
    '/api/messaging/translate',
    requireVerifiedAuth,
    rateLimitMiddleware('msg-translate', 45, 60_000),
    translateMessageHandler
  );
  app.post(
    '/api/messaging/transcribe',
    requireVerifiedAuth,
    rateLimitMiddleware('msg-transcribe', 20, 60_000),
    transcribeMessageHandler
  );
  app.post(
    '/api/messaging/summarize-transcript',
    requireVerifiedAuth,
    rateLimitMiddleware('msg-summarize-transcript', 25, 60_000),
    summarizeTranscriptHandler
  );
  app.post(
    '/api/messaging/disappearing/sweep',
    requireVerifiedAuth,
    rateLimitMiddleware('msg-sweep', 30, 60_000),
    sweepDisappearingHandler
  );
  app.post(
    '/api/messaging/scheduled/deliver',
    requireVerifiedAuth,
    rateLimitMiddleware('msg-scheduled-deliver', 30, 60_000),
    deliverScheduledMessagesHandler
  );
  app.post(
    '/api/messaging/whisper/open',
    requireVerifiedAuth,
    rateLimitMiddleware('msg-whisper-open', 45, 60_000),
    openWhisperHandler
  );
  app.post(
    '/api/messaging/whisper/cleanup',
    requireVerifiedAuth,
    rateLimitMiddleware('msg-whisper-cleanup', 45, 60_000),
    cleanupWhisperHandler
  );
  app.post(
    '/api/messaging/reveal/open',
    requireVerifiedAuth,
    rateLimitMiddleware('msg-reveal-open', 60, 60_000),
    openRevealHandler
  );
  app.get(
    '/api/realtime/stream',
    requireVerifiedAuth,
    rateLimitMiddleware('rt-stream', 20, 60_000),
    realtimeStreamHandler
  );
  app.post(
    '/api/realtime/presence',
    requireVerifiedAuth,
    rateLimitMiddleware('rt-presence', 90, 60_000),
    realtimePresenceUpdateHandler
  );
  app.post(
    '/api/realtime/presence/leave',
    rateLimitMiddleware('rt-leave', 60, 60_000),
    realtimePresenceLeaveHandler
  );
  app.post(
    '/api/realtime/presence/query',
    requireVerifiedAuth,
    rateLimitMiddleware('rt-query', 90, 60_000),
    realtimePresenceQueryHandler
  );
  app.post(
    '/api/realtime/typing',
    requireVerifiedAuth,
    rateLimitMiddleware('rt-typing', 120, 60_000),
    realtimeTypingHandler
  );
  app.post(
    '/api/realtime/reaction',
    requireVerifiedAuth,
    rateLimitMiddleware('rt-reaction', 60, 60_000),
    realtimeReactionHandler
  );
  app.get(
    '/api/realtime/reaction-settings',
    requireVerifiedAuth,
    rateLimitMiddleware('rt-reaction-get', 60, 60_000),
    realtimeReactionSettingsGetHandler
  );
  app.post(
    '/api/realtime/reaction-settings',
    requireVerifiedAuth,
    rateLimitMiddleware('rt-reaction-set', 30, 60_000),
    realtimeReactionSettingsUpdateHandler
  );
  app.get(
    '/api/atmospheres/group-default',
    requireVerifiedAuth,
    rateLimitMiddleware('atm-grp-get', 60, 60_000),
    getGroupAtmosphereHandler
  );
  app.post(
    '/api/atmospheres/group-default',
    requireVerifiedAuth,
    rateLimitMiddleware('atm-grp-set', 20, 60_000),
    setGroupAtmosphereHandler
  );

  // Trusted Conversation Memory & Gemini AI Endpoints
  app.post(
    '/api/memory/enqueue',
    requireVerifiedAuth,
    rateLimitMiddleware('mem-enqueue', 60, 60_000),
    memoryEnqueueHandler
  );
  app.post(
    '/api/memory/process-pending',
    requireVerifiedAuth,
    rateLimitMiddleware('mem-process', 30, 60_000),
    memoryProcessPendingHandler
  );
  app.post(
    '/api/memory/ask',
    requireVerifiedAuth,
    rateLimitMiddleware('mem-ask', 25, 60_000),
    memoryAskHandler
  );
  app.post(
    '/api/memory/recap',
    requireVerifiedAuth,
    rateLimitMiddleware('mem-recap', 20, 60_000),
    memoryRecapHandler
  );
  app.post(
    '/api/memory/reconcile-deleted',
    requireVerifiedAuth,
    rateLimitMiddleware('mem-reconcile', 40, 60_000),
    memoryReconcileDeletedHandler
  );
  app.post(
    '/api/memory/clear',
    requireVerifiedAuth,
    rateLimitMiddleware('mem-clear', 10, 60_000),
    memoryClearHandler
  );
  app.get(
    '/api/memory/status',
    requireVerifiedAuth,
    rateLimitMiddleware('mem-status', 60, 60_000),
    memoryStatusHandler
  );

  // Trusted RIVEN Intelligence & Personal AI Assistant Endpoints (Part 6)
  app.post(
    '/api/ai/assistant/stream',
    requireVerifiedAuth,
    rateLimitMiddleware('ai-assistant', 25, 60_000),
    aiAssistantStreamHandler
  );
  app.post(
    '/api/ai/search',
    requireVerifiedAuth,
    rateLimitMiddleware('ai-search', 45, 60_000),
    aiSmartSearchHandler
  );
  app.post(
    '/api/ai/actions/extract',
    requireVerifiedAuth,
    rateLimitMiddleware('ai-actions', 20, 60_000),
    aiActionExtractHandler
  );
  app.post(
    '/api/ai/insights',
    requireVerifiedAuth,
    rateLimitMiddleware('ai-insights', 15, 60_000),
    aiInsightsHandler
  );
  app.get(
    '/api/ai/usage',
    requireVerifiedAuth,
    rateLimitMiddleware('ai-usage', 60, 60_000),
    aiUsageHandler
  );

  // Trusted Temporary Moments & 24-Hour Expiration Endpoints
  app.get(
    '/api/moments/feed',
    requireVerifiedAuth,
    rateLimitMiddleware('moments-feed', 45, 60_000),
    momentsFeedHandler
  );
  app.post(
    '/api/moments',
    requireVerifiedAuth,
    rateLimitMiddleware('moments-create', 15, 60_000),
    createMomentHandler
  );
  app.post(
    '/api/moments/cleanup',
    requireVerifiedAuth,
    rateLimitMiddleware('moments-cleanup', 20, 60_000),
    cleanupMomentsHandler
  );
  app.get(
    '/api/moments/cleanup-status',
    requireVerifiedAuth,
    rateLimitMiddleware('moments-cleanup-status', 30, 60_000),
    cleanupStatusHandler
  );
  app.get(
    '/api/moments/:momentId',
    requireVerifiedAuth,
    rateLimitMiddleware('moments-get', 60, 60_000),
    getMomentHandler
  );
  app.get(
    '/api/moments/:momentId/media',
    requireVerifiedAuth,
    rateLimitMiddleware('moments-media', 60, 60_000),
    getMomentMediaHandler
  );
  app.post(
    '/api/moments/:momentId/view',
    requireVerifiedAuth,
    rateLimitMiddleware('moments-view', 90, 60_000),
    recordMomentViewHandler
  );
  app.get(
    '/api/moments/:momentId/viewers',
    requireVerifiedAuth,
    rateLimitMiddleware('moments-viewers', 45, 60_000),
    getMomentViewersHandler
  );
  app.post(
    '/api/moments/:momentId/react',
    requireVerifiedAuth,
    rateLimitMiddleware('moments-react', 60, 60_000),
    reactMomentHandler
  );
  app.delete(
    '/api/moments/:momentId',
    requireVerifiedAuth,
    rateLimitMiddleware('moments-delete', 30, 60_000),
    deleteMomentHandler
  );

  // Trusted Real-Time Calling Endpoints (1:1 WebRTC P2P + LiveKit Group SFU)
  app.get(
    '/api/calls/capabilities',
    requireVerifiedAuth,
    rateLimitMiddleware('calls-capabilities', 60, 60_000),
    getCallCapabilitiesHandler
  );
  app.get(
    '/api/calls/active',
    requireVerifiedAuth,
    rateLimitMiddleware('calls-active', 60, 60_000),
    getActiveCallsHandler
  );
  app.get(
    '/api/calls/history',
    requireVerifiedAuth,
    rateLimitMiddleware('calls-history', 45, 60_000),
    getCallHistoryHandler
  );
  app.delete(
    '/api/calls/history/:callId',
    requireVerifiedAuth,
    rateLimitMiddleware('calls-history-del', 30, 60_000),
    deleteCallHistoryEntryHandler
  );
  app.post(
    '/api/calls/sweep-stale',
    requireVerifiedAuth,
    rateLimitMiddleware('calls-sweep', 30, 60_000),
    sweepStaleCallsHandler
  );
  app.post(
    '/api/calls',
    requireVerifiedAuth,
    rateLimitMiddleware('calls-create', 25, 60_000),
    initiateCallHandler
  );
  app.post(
    '/api/calls/:callId/join',
    requireVerifiedAuth,
    rateLimitMiddleware('calls-join', 40, 60_000),
    joinCallHandler
  );
  app.post(
    '/api/calls/:callId/decline',
    requireVerifiedAuth,
    rateLimitMiddleware('calls-decline', 40, 60_000),
    declineCallHandler
  );
  app.post(
    '/api/calls/:callId/leave',
    requireVerifiedAuth,
    rateLimitMiddleware('calls-leave', 60, 60_000),
    leaveCallHandler
  );
  app.post(
    '/api/calls/:callId/leave-beacon',
    rateLimitMiddleware('calls-leave-beacon', 60, 60_000),
    leaveCallBeaconHandler
  );
  app.post(
    '/api/calls/:callId/end',
    requireVerifiedAuth,
    rateLimitMiddleware('calls-end', 40, 60_000),
    endCallHandler
  );
  app.post(
    '/api/calls/:callId/signal',
    requireVerifiedAuth,
    rateLimitMiddleware('calls-signal', 240, 60_000),
    signalCallHandler
  );
  app.post(
    '/api/calls/:callId/media-state',
    requireVerifiedAuth,
    rateLimitMiddleware('calls-media', 120, 60_000),
    callMediaStateHandler
  );
  app.post(
    '/api/calls/:callId/heartbeat',
    requireVerifiedAuth,
    rateLimitMiddleware('calls-heartbeat', 120, 60_000),
    callHeartbeatHandler
  );
  app.get(
    '/api/calls/:callId/ice-servers',
    requireVerifiedAuth,
    rateLimitMiddleware('calls-ice', 60, 60_000),
    callIceServersHandler
  );

  // Trusted Live Rooms Endpoints (Audio Spaces & Community Sessions)
  app.get(
    '/api/live-rooms/capabilities',
    requireVerifiedAuth,
    rateLimitMiddleware('lr-capabilities', 60, 60_000),
    getLiveRoomCapabilitiesHandler
  );
  app.get(
    '/api/live-rooms',
    requireVerifiedAuth,
    rateLimitMiddleware('lr-list', 60, 60_000),
    listLiveRoomsHandler
  );
  app.post(
    '/api/live-rooms',
    requireVerifiedAuth,
    rateLimitMiddleware('lr-create', 15, 60_000),
    createLiveRoomHandler
  );
  app.get(
    '/api/live-rooms/:roomId',
    requireVerifiedAuth,
    rateLimitMiddleware('lr-detail', 90, 60_000),
    getLiveRoomDetailHandler
  );
  app.patch(
    '/api/live-rooms/:roomId',
    requireVerifiedAuth,
    rateLimitMiddleware('lr-update', 30, 60_000),
    updateLiveRoomHandler
  );
  app.post(
    '/api/live-rooms/:roomId/start',
    requireVerifiedAuth,
    rateLimitMiddleware('lr-start', 20, 60_000),
    startLiveRoomHandler
  );
  app.post(
    '/api/live-rooms/:roomId/join',
    requireVerifiedAuth,
    rateLimitMiddleware('lr-join', 45, 60_000),
    joinLiveRoomHandler
  );
  app.post(
    '/api/live-rooms/:roomId/credentials',
    requireVerifiedAuth,
    rateLimitMiddleware('lr-creds', 60, 60_000),
    refreshLiveRoomCredentialsHandler
  );
  app.post(
    '/api/live-rooms/:roomId/leave',
    requireVerifiedAuth,
    rateLimitMiddleware('lr-leave', 60, 60_000),
    leaveLiveRoomHandler
  );
  app.post(
    '/api/live-rooms/:roomId/leave-beacon',
    rateLimitMiddleware('lr-leave-beacon', 60, 60_000),
    leaveLiveRoomBeaconHandler
  );
  app.post(
    '/api/live-rooms/:roomId/heartbeat',
    requireVerifiedAuth,
    rateLimitMiddleware('lr-heartbeat', 120, 60_000),
    heartbeatLiveRoomHandler
  );
  app.post(
    '/api/live-rooms/:roomId/end',
    requireVerifiedAuth,
    rateLimitMiddleware('lr-end', 25, 60_000),
    endLiveRoomHandler
  );
  app.post(
    '/api/live-rooms/:roomId/roles',
    requireVerifiedAuth,
    rateLimitMiddleware('lr-roles', 45, 60_000),
    updateLiveRoomRoleHandler
  );
  app.post(
    '/api/live-rooms/:roomId/speaking-requests',
    requireVerifiedAuth,
    rateLimitMiddleware('lr-hand-raise', 30, 60_000),
    raiseHandHandler
  );
  app.delete(
    '/api/live-rooms/:roomId/speaking-requests/me',
    requireVerifiedAuth,
    rateLimitMiddleware('lr-hand-cancel', 30, 60_000),
    cancelSpeakingRequestHandler
  );
  app.post(
    '/api/live-rooms/:roomId/speaking-requests/review',
    requireVerifiedAuth,
    rateLimitMiddleware('lr-hand-review', 60, 60_000),
    reviewSpeakingRequestHandler
  );
  app.post(
    '/api/live-rooms/:roomId/leave-stage',
    requireVerifiedAuth,
    rateLimitMiddleware('lr-leave-stage', 30, 60_000),
    leaveStageHandler
  );
  app.post(
    '/api/live-rooms/:roomId/moderate',
    requireVerifiedAuth,
    rateLimitMiddleware('lr-moderate', 45, 60_000),
    moderateParticipantHandler
  );
  app.post(
    '/api/live-rooms/:roomId/invitations',
    requireVerifiedAuth,
    rateLimitMiddleware('lr-invite-create', 30, 60_000),
    createRoomInvitationsHandler
  );
  app.post(
    '/api/live-rooms/:roomId/invitations/:inviteId/respond',
    requireVerifiedAuth,
    rateLimitMiddleware('lr-invite-respond', 30, 60_000),
    respondRoomInvitationHandler
  );
  app.delete(
    '/api/live-rooms/:roomId/invitations/:inviteId',
    requireVerifiedAuth,
    rateLimitMiddleware('lr-invite-revoke', 30, 60_000),
    revokeRoomInvitationHandler
  );
  app.post(
    '/api/live-rooms/:roomId/signal',
    requireVerifiedAuth,
    rateLimitMiddleware('lr-signal', 240, 60_000),
    signalLiveRoomHandler
  );
  app.post(
    '/api/live-rooms/:roomId/media-state',
    requireVerifiedAuth,
    rateLimitMiddleware('lr-media', 120, 60_000),
    liveRoomMediaStateHandler
  );

  // Trusted Notification Preferences, Device Registration & Delivery (Part 9)
  app.get(
    '/api/notifications/capabilities',
    requireVerifiedAuth,
    rateLimitMiddleware('notif-caps', 60, 60_000),
    getNotificationCapabilitiesHandler
  );
  app.post(
    '/api/notifications/devices',
    requireVerifiedAuth,
    rateLimitMiddleware('notif-dev-reg', 30, 60_000),
    registerDeviceHandler
  );
  app.delete(
    '/api/notifications/devices/:deviceId',
    requireVerifiedAuth,
    rateLimitMiddleware('notif-dev-del', 30, 60_000),
    revokeDeviceHandler
  );
  app.post(
    '/api/notifications/dispatch',
    requireVerifiedAuth,
    rateLimitMiddleware('notif-dispatch', 60, 60_000),
    dispatchNotificationHandler
  );

  // Trusted Privacy Dashboard, Data Export & Account Deletion (Part 10)
  app.get(
    '/api/privacy/summary',
    requireVerifiedAuth,
    rateLimitMiddleware('priv-summary', 45, 60_000),
    getPrivacySummaryHandler
  );
  app.get(
    '/api/privacy/exports',
    requireVerifiedAuth,
    rateLimitMiddleware('priv-exp-list', 45, 60_000),
    listExportsHandler
  );
  app.post(
    '/api/privacy/exports',
    requireVerifiedAuth,
    rateLimitMiddleware('priv-exp-create', 5, 3600_000),
    createExportHandler
  );
  app.get(
    '/api/privacy/exports/:jobId/download',
    requireVerifiedAuth,
    rateLimitMiddleware('priv-exp-dl', 20, 60_000),
    downloadExportHandler
  );
  app.delete(
    '/api/privacy/exports/:jobId',
    requireVerifiedAuth,
    rateLimitMiddleware('priv-exp-del', 20, 60_000),
    deleteExportHandler
  );
  app.get(
    '/api/privacy/deletion/status',
    requireVerifiedAuth,
    rateLimitMiddleware('priv-del-status', 45, 60_000),
    getDeletionStatusHandler
  );
  app.post(
    '/api/privacy/deletion/request',
    requireVerifiedAuth,
    rateLimitMiddleware('priv-del-req', 5, 3600_000),
    requestAccountDeletionHandler
  );
  app.post(
    '/api/privacy/deletion/:jobId/retry',
    requireVerifiedAuth,
    rateLimitMiddleware('priv-del-retry', 5, 3600_000),
    retryAccountDeletionHandler
  );

  // Trusted Platform Moderation & Appeals (Part 11)
  app.get(
    '/api/admin/moderation/status',
    requireVerifiedAuth,
    rateLimitMiddleware('mod-status', 60, 60_000),
    moderationStatusHandler
  );
  app.get(
    '/api/admin/moderation/overview',
    requireVerifiedAuth,
    rateLimitMiddleware('mod-overview', 40, 60_000),
    moderationOverviewHandler
  );
  app.patch(
    '/api/admin/moderation/reports/:reportId',
    requireVerifiedAuth,
    rateLimitMiddleware('mod-report-upd', 40, 60_000),
    updateAdminReportHandler
  );
  app.post(
    '/api/admin/moderation/users/:targetUid/action',
    requireVerifiedAuth,
    rateLimitMiddleware('mod-user-act', 30, 60_000),
    adminUserActionHandler
  );
  app.patch(
    '/api/admin/moderation/appeals/:appealId',
    requireVerifiedAuth,
    rateLimitMiddleware('mod-appeal-rev', 30, 60_000),
    reviewAppealHandler
  );
  app.get(
    '/api/moderation/appeals/mine',
    requireVerifiedAuth,
    rateLimitMiddleware('appeal-mine', 30, 60_000),
    listMyAppealsHandler
  );
  app.post(
    '/api/moderation/appeals',
    requireVerifiedAuth,
    rateLimitMiddleware('appeal-create', 5, 3600_000),
    submitAppealHandler
  );

  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API route not found.' });
  });

  app.use(
    (
      err: unknown,
      _req: express.Request,
      res: express.Response,
      _next: express.NextFunction
    ) => {
      if (err && typeof err === 'object') {
        const statusErr = err as { status?: number; type?: string };
        if (statusErr.type === 'entity.parse.failed' || statusErr.status === 400) {
          res.status(400).json({ error: 'Invalid request body. Please check the JSON format.' });
          return;
        }
        if (statusErr.type === 'entity.too.large' || statusErr.status === 413) {
          res.status(413).json({ error: 'Request payload is too large.' });
          return;
        }
      }
      console.error('Unhandled RIVEN API error:', err);
      res.status(500).json({
        error: 'Something went wrong on our server. Please try again in a moment.',
      });
    }
  );

  return app;
}
