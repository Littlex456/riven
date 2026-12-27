import type { Response } from 'express';
import { z } from 'zod';
import type { AuthenticatedRequest } from '../middleware/auth.ts';
import {
  communityAnnouncementSchema,
  communityBanSchema,
  communityCreateSchema,
  communityEventSchema,
  communityJoinRequestSchema,
  communityMemberRoleSchema,
  communityMemorySaveSchema,
  communityPostCreateSchema,
  communityRequestReviewSchema,
  communityRoomCreateSchema,
  communityUpdateSchema,
  idSchema,
} from '../../src/lib/validation/primitives.ts';
import {
  acknowledgeCommunityRulesServer,
  banCommunityMemberServer,
  cancelJoinRequestServer,
  CommunityServiceError,
  createAnnouncementServer,
  createCommunityPostServer,
  createCommunityRoomServer,
  createCommunityServer,
  createEventServer,
  deleteAnnouncementServer,
  deleteEventServer,
  discoverCommunities,
  dismissCommunityRecommendation,
  generateCommunityRecapServer,
  getCommunityDetail,
  getCommunityRecommendations,
  joinPublicCommunityServer,
  leaveCommunityServer,
  listCommunityAuditLogsServer,
  listCommunityBansServer,
  listCommunityCategories,
  listCommunityMembersServer,
  listCommunityMemoryServer,
  listCommunityPostsServer,
  listCommunityReportsServer,
  listJoinRequestsServer,
  listMyCommunities,
  listMyPendingCommunityInvitations,
  moderateCommunityPostServer,
  removeCommunityMemberServer,
  restoreCommunityBanServer,
  reviewJoinRequestServer,
  saveCommunityMemoryServer,
  submitJoinRequestServer,
  toggleEventRsvpServer,
  updateCommunityReportStatusServer,
  updateCommunityServer,
  updateMemberRoleServer,
  updateRecommendationPreference,
} from '../services/communityService.ts';

function handleErr(res: Response, err: unknown): void {
  if (err instanceof CommunityServiceError) {
    res.status(err.status).json({ error: err.message, code: err.code });
    return;
  }
  console.error('Communities API error:', err);
  res.status(500).json({ error: 'Unable to complete community request.' });
}

export async function listCategoriesHandler(req: AuthenticatedRequest, res: Response): Promise<void> {
  if (!req.caller) { res.status(401).json({ error: 'Authentication required.' }); return; }
  try {
    const categories = await listCommunityCategories(req.caller);
    res.status(200).json({ categories });
  } catch (err) { handleErr(res, err); }
}

export async function discoverCommunitiesHandler(req: AuthenticatedRequest, res: Response): Promise<void> {
  if (!req.caller) { res.status(401).json({ error: 'Authentication required.' }); return; }
  try {
    const sortRaw = String(req.query.sort ?? 'popular');
    const sort = sortRaw === 'new' || sortRaw === 'active' ? sortRaw : 'popular';
    const result = await discoverCommunities(req.caller, {
      query: typeof req.query.q === 'string' ? req.query.q : '',
      category: typeof req.query.category === 'string' ? req.query.category : '',
      sort,
      offset: Number(req.query.offset ?? 0) || 0,
      limit: Number(req.query.limit ?? 18) || 18,
    });
    res.status(200).json(result);
  } catch (err) { handleErr(res, err); }
}

export async function communityRecommendationsHandler(req: AuthenticatedRequest, res: Response): Promise<void> {
  if (!req.caller) { res.status(401).json({ error: 'Authentication required.' }); return; }
  try {
    const result = await getCommunityRecommendations(req.caller);
    res.status(200).json(result);
  } catch (err) { handleErr(res, err); }
}

export async function dismissRecommendationHandler(req: AuthenticatedRequest, res: Response): Promise<void> {
  if (!req.caller) { res.status(401).json({ error: 'Authentication required.' }); return; }
  const parsedId = idSchema.safeParse(req.params.communityId);
  if (!parsedId.success) { res.status(400).json({ error: 'Invalid community ID.' }); return; }
  try {
    await dismissCommunityRecommendation(req.caller, parsedId.data);
    res.status(200).json({ ok: true });
  } catch (err) { handleErr(res, err); }
}

export async function recommendationPrefHandler(req: AuthenticatedRequest, res: Response): Promise<void> {
  if (!req.caller) { res.status(401).json({ error: 'Authentication required.' }); return; }
  const parsed = z.object({ enabled: z.boolean() }).safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: 'Invalid preference.' }); return; }
  try {
    await updateRecommendationPreference(req.caller, parsed.data.enabled);
    res.status(200).json({ ok: true, enabled: parsed.data.enabled });
  } catch (err) { handleErr(res, err); }
}

export async function listMyCommunitiesHandler(req: AuthenticatedRequest, res: Response): Promise<void> {
  if (!req.caller) { res.status(401).json({ error: 'Authentication required.' }); return; }
  try {
    const items = await listMyCommunities(req.caller);
    res.status(200).json({ items });
  } catch (err) { handleErr(res, err); }
}

export async function listPendingCommunityInvitesHandler(req: AuthenticatedRequest, res: Response): Promise<void> {
  if (!req.caller) { res.status(401).json({ error: 'Authentication required.' }); return; }
  try {
    const items = await listMyPendingCommunityInvitations(req.caller);
    res.status(200).json({ items });
  } catch (err) { handleErr(res, err); }
}

export async function createCommunityHandler(req: AuthenticatedRequest, res: Response): Promise<void> {
  if (!req.caller) { res.status(401).json({ error: 'Authentication required.' }); return; }
  const parsed = communityCreateSchema.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid community data.' }); return; }
  try {
    const community = await createCommunityServer(req.caller, parsed.data);
    res.status(201).json({ community });
  } catch (err) { handleErr(res, err); }
}

export async function getCommunityDetailHandler(req: AuthenticatedRequest, res: Response): Promise<void> {
  if (!req.caller) { res.status(401).json({ error: 'Authentication required.' }); return; }
  const parsedId = idSchema.safeParse(req.params.communityId);
  if (!parsedId.success) { res.status(400).json({ error: 'Invalid community ID.' }); return; }
  try {
    const detail = await getCommunityDetail(req.caller, parsedId.data);
    res.status(200).json(detail);
  } catch (err) { handleErr(res, err); }
}

export async function updateCommunityHandler(req: AuthenticatedRequest, res: Response): Promise<void> {
  if (!req.caller) { res.status(401).json({ error: 'Authentication required.' }); return; }
  const parsedId = idSchema.safeParse(req.params.communityId);
  const parsed = communityUpdateSchema.safeParse(req.body);
  if (!parsedId.success || !parsed.success) {
    res.status(400).json({ error: 'Invalid community update fields.' });
    return;
  }
  try {
    await updateCommunityServer(req.caller, parsedId.data, parsed.data);
    res.status(200).json({ ok: true });
  } catch (err) { handleErr(res, err); }
}

export async function joinCommunityHandler(req: AuthenticatedRequest, res: Response): Promise<void> {
  if (!req.caller) { res.status(401).json({ error: 'Authentication required.' }); return; }
  const parsedId = idSchema.safeParse(req.params.communityId);
  if (!parsedId.success) { res.status(400).json({ error: 'Invalid community ID.' }); return; }
  try {
    await joinPublicCommunityServer(req.caller, parsedId.data);
    res.status(200).json({ ok: true });
  } catch (err) { handleErr(res, err); }
}

export async function leaveCommunityHandler(req: AuthenticatedRequest, res: Response): Promise<void> {
  if (!req.caller) { res.status(401).json({ error: 'Authentication required.' }); return; }
  const parsedId = idSchema.safeParse(req.params.communityId);
  if (!parsedId.success) { res.status(400).json({ error: 'Invalid community ID.' }); return; }
  try {
    await leaveCommunityServer(req.caller, parsedId.data);
    res.status(200).json({ ok: true });
  } catch (err) { handleErr(res, err); }
}

export async function acknowledgeRulesHandler(req: AuthenticatedRequest, res: Response): Promise<void> {
  if (!req.caller) { res.status(401).json({ error: 'Authentication required.' }); return; }
  const parsedId = idSchema.safeParse(req.params.communityId);
  if (!parsedId.success) { res.status(400).json({ error: 'Invalid community ID.' }); return; }
  try {
    await acknowledgeCommunityRulesServer(req.caller, parsedId.data);
    res.status(200).json({ ok: true });
  } catch (err) { handleErr(res, err); }
}

export async function submitJoinRequestHandler(req: AuthenticatedRequest, res: Response): Promise<void> {
  if (!req.caller) { res.status(401).json({ error: 'Authentication required.' }); return; }
  const parsedId = idSchema.safeParse(req.params.communityId);
  const parsed = communityJoinRequestSchema.safeParse(req.body ?? {});
  if (!parsedId.success || !parsed.success) { res.status(400).json({ error: 'Invalid join request.' }); return; }
  try {
    await submitJoinRequestServer(req.caller, parsedId.data, parsed.data.message);
    res.status(200).json({ ok: true });
  } catch (err) { handleErr(res, err); }
}

export async function cancelJoinRequestHandler(req: AuthenticatedRequest, res: Response): Promise<void> {
  if (!req.caller) { res.status(401).json({ error: 'Authentication required.' }); return; }
  const parsedId = idSchema.safeParse(req.params.communityId);
  if (!parsedId.success) { res.status(400).json({ error: 'Invalid community ID.' }); return; }
  try {
    await cancelJoinRequestServer(req.caller, parsedId.data);
    res.status(200).json({ ok: true });
  } catch (err) { handleErr(res, err); }
}

export async function listJoinRequestsHandler(req: AuthenticatedRequest, res: Response): Promise<void> {
  if (!req.caller) { res.status(401).json({ error: 'Authentication required.' }); return; }
  const parsedId = idSchema.safeParse(req.params.communityId);
  if (!parsedId.success) { res.status(400).json({ error: 'Invalid community ID.' }); return; }
  try {
    const requests = await listJoinRequestsServer(req.caller, parsedId.data);
    res.status(200).json({ requests });
  } catch (err) { handleErr(res, err); }
}

export async function reviewJoinRequestHandler(req: AuthenticatedRequest, res: Response): Promise<void> {
  if (!req.caller) { res.status(401).json({ error: 'Authentication required.' }); return; }
  const cid = idSchema.safeParse(req.params.communityId);
  const uid = idSchema.safeParse(req.params.requesterUid);
  const body = communityRequestReviewSchema.safeParse(req.body);
  if (!cid.success || !uid.success || !body.success) {
    res.status(400).json({ error: 'Invalid review request.' });
    return;
  }
  try {
    await reviewJoinRequestServer(req.caller, cid.data, uid.data, body.data.decision, body.data.reviewNote);
    res.status(200).json({ ok: true });
  } catch (err) { handleErr(res, err); }
}

export async function listMembersHandler(req: AuthenticatedRequest, res: Response): Promise<void> {
  if (!req.caller) { res.status(401).json({ error: 'Authentication required.' }); return; }
  const cid = idSchema.safeParse(req.params.communityId);
  if (!cid.success) { res.status(400).json({ error: 'Invalid community ID.' }); return; }
  try {
    const members = await listCommunityMembersServer(req.caller, cid.data);
    res.status(200).json({ members });
  } catch (err) { handleErr(res, err); }
}

export async function updateMemberRoleHandler(req: AuthenticatedRequest, res: Response): Promise<void> {
  if (!req.caller) { res.status(401).json({ error: 'Authentication required.' }); return; }
  const cid = idSchema.safeParse(req.params.communityId);
  const uid = idSchema.safeParse(req.params.uid);
  const body = communityMemberRoleSchema.safeParse(req.body);
  if (!cid.success || !uid.success || !body.success) {
    res.status(400).json({ error: 'Invalid role update.' });
    return;
  }
  try {
    await updateMemberRoleServer(req.caller, cid.data, uid.data, body.data.role);
    res.status(200).json({ ok: true });
  } catch (err) { handleErr(res, err); }
}

export async function removeMemberHandler(req: AuthenticatedRequest, res: Response): Promise<void> {
  if (!req.caller) { res.status(401).json({ error: 'Authentication required.' }); return; }
  const cid = idSchema.safeParse(req.params.communityId);
  const uid = idSchema.safeParse(req.params.uid);
  if (!cid.success || !uid.success) { res.status(400).json({ error: 'Invalid member ID.' }); return; }
  try {
    await removeCommunityMemberServer(req.caller, cid.data, uid.data);
    res.status(200).json({ ok: true });
  } catch (err) { handleErr(res, err); }
}

export async function banMemberHandler(req: AuthenticatedRequest, res: Response): Promise<void> {
  if (!req.caller) { res.status(401).json({ error: 'Authentication required.' }); return; }
  const cid = idSchema.safeParse(req.params.communityId);
  const uid = idSchema.safeParse(req.params.uid);
  const body = communityBanSchema.safeParse(req.body ?? {});
  if (!cid.success || !uid.success || !body.success) { res.status(400).json({ error: 'Invalid ban request.' }); return; }
  try {
    await banCommunityMemberServer(req.caller, cid.data, uid.data, body.data.reason);
    res.status(200).json({ ok: true });
  } catch (err) { handleErr(res, err); }
}

export async function restoreBanHandler(req: AuthenticatedRequest, res: Response): Promise<void> {
  if (!req.caller) { res.status(401).json({ error: 'Authentication required.' }); return; }
  const cid = idSchema.safeParse(req.params.communityId);
  const uid = idSchema.safeParse(req.params.uid);
  if (!cid.success || !uid.success) { res.status(400).json({ error: 'Invalid user ID.' }); return; }
  try {
    await restoreCommunityBanServer(req.caller, cid.data, uid.data);
    res.status(200).json({ ok: true });
  } catch (err) { handleErr(res, err); }
}

export async function listBansHandler(req: AuthenticatedRequest, res: Response): Promise<void> {
  if (!req.caller) { res.status(401).json({ error: 'Authentication required.' }); return; }
  const cid = idSchema.safeParse(req.params.communityId);
  if (!cid.success) { res.status(400).json({ error: 'Invalid community ID.' }); return; }
  try {
    const bans = await listCommunityBansServer(req.caller, cid.data);
    res.status(200).json({ bans });
  } catch (err) { handleErr(res, err); }
}

export async function createRoomHandler(req: AuthenticatedRequest, res: Response): Promise<void> {
  if (!req.caller) { res.status(401).json({ error: 'Authentication required.' }); return; }
  const cid = idSchema.safeParse(req.params.communityId);
  const body = communityRoomCreateSchema.safeParse(req.body);
  if (!cid.success || !body.success) { res.status(400).json({ error: 'Invalid room details.' }); return; }
  try {
    const room = await createCommunityRoomServer(req.caller, cid.data, body.data);
    res.status(201).json({ room });
  } catch (err) { handleErr(res, err); }
}

export async function createAnnouncementHandler(req: AuthenticatedRequest, res: Response): Promise<void> {
  if (!req.caller) { res.status(401).json({ error: 'Authentication required.' }); return; }
  const cid = idSchema.safeParse(req.params.communityId);
  const body = communityAnnouncementSchema.safeParse(req.body);
  if (!cid.success || !body.success) { res.status(400).json({ error: 'Invalid announcement.' }); return; }
  try {
    const announcement = await createAnnouncementServer(req.caller, cid.data, body.data);
    res.status(201).json({ announcement });
  } catch (err) { handleErr(res, err); }
}

export async function deleteAnnouncementHandler(req: AuthenticatedRequest, res: Response): Promise<void> {
  if (!req.caller) { res.status(401).json({ error: 'Authentication required.' }); return; }
  const cid = idSchema.safeParse(req.params.communityId);
  const annId = idSchema.safeParse(req.params.annId);
  if (!cid.success || !annId.success) { res.status(400).json({ error: 'Invalid identifier.' }); return; }
  try {
    await deleteAnnouncementServer(req.caller, cid.data, annId.data);
    res.status(200).json({ ok: true });
  } catch (err) { handleErr(res, err); }
}

export async function createEventHandler(req: AuthenticatedRequest, res: Response): Promise<void> {
  if (!req.caller) { res.status(401).json({ error: 'Authentication required.' }); return; }
  const cid = idSchema.safeParse(req.params.communityId);
  const body = communityEventSchema.safeParse(req.body);
  if (!cid.success || !body.success) { res.status(400).json({ error: 'Invalid event details.' }); return; }
  try {
    const event = await createEventServer(req.caller, cid.data, body.data);
    res.status(201).json({ event });
  } catch (err) { handleErr(res, err); }
}

export async function toggleEventRsvpHandler(req: AuthenticatedRequest, res: Response): Promise<void> {
  if (!req.caller) { res.status(401).json({ error: 'Authentication required.' }); return; }
  const cid = idSchema.safeParse(req.params.communityId);
  const eid = idSchema.safeParse(req.params.eventId);
  if (!cid.success || !eid.success) { res.status(400).json({ error: 'Invalid identifier.' }); return; }
  try {
    const result = await toggleEventRsvpServer(req.caller, cid.data, eid.data);
    res.status(200).json(result);
  } catch (err) { handleErr(res, err); }
}

export async function deleteEventHandler(req: AuthenticatedRequest, res: Response): Promise<void> {
  if (!req.caller) { res.status(401).json({ error: 'Authentication required.' }); return; }
  const cid = idSchema.safeParse(req.params.communityId);
  const eid = idSchema.safeParse(req.params.eventId);
  if (!cid.success || !eid.success) { res.status(400).json({ error: 'Invalid identifier.' }); return; }
  try {
    await deleteEventServer(req.caller, cid.data, eid.data);
    res.status(200).json({ ok: true });
  } catch (err) { handleErr(res, err); }
}

export async function listPostsHandler(req: AuthenticatedRequest, res: Response): Promise<void> {
  if (!req.caller) { res.status(401).json({ error: 'Authentication required.' }); return; }
  const cid = idSchema.safeParse(req.params.communityId);
  if (!cid.success) { res.status(400).json({ error: 'Invalid community ID.' }); return; }
  const roomId = typeof req.query.roomId === 'string' ? req.query.roomId.trim() : undefined;
  try {
    const posts = await listCommunityPostsServer(req.caller, cid.data, roomId || undefined);
    res.status(200).json({ posts });
  } catch (err) { handleErr(res, err); }
}

export async function createPostHandler(req: AuthenticatedRequest, res: Response): Promise<void> {
  if (!req.caller) { res.status(401).json({ error: 'Authentication required.' }); return; }
  const cid = idSchema.safeParse(req.params.communityId);
  const body = communityPostCreateSchema.safeParse(req.body);
  if (!cid.success || !body.success) { res.status(400).json({ error: 'Invalid post data.' }); return; }
  try {
    const post = await createCommunityPostServer(req.caller, cid.data, body.data);
    res.status(201).json({ post });
  } catch (err) { handleErr(res, err); }
}

export async function moderatePostHandler(req: AuthenticatedRequest, res: Response): Promise<void> {
  if (!req.caller) { res.status(401).json({ error: 'Authentication required.' }); return; }
  const cid = idSchema.safeParse(req.params.communityId);
  const postId = idSchema.safeParse(req.params.postId);
  const body = z.object({ action: z.enum(['pin', 'unpin', 'lock', 'unlock', 'remove']) }).safeParse(req.body);
  if (!cid.success || !postId.success || !body.success) { res.status(400).json({ error: 'Invalid moderation action.' }); return; }
  try {
    await moderateCommunityPostServer(req.caller, cid.data, postId.data, body.data.action);
    res.status(200).json({ ok: true });
  } catch (err) { handleErr(res, err); }
}

export async function listAuditLogsHandler(req: AuthenticatedRequest, res: Response): Promise<void> {
  if (!req.caller) { res.status(401).json({ error: 'Authentication required.' }); return; }
  const cid = idSchema.safeParse(req.params.communityId);
  if (!cid.success) { res.status(400).json({ error: 'Invalid community ID.' }); return; }
  try {
    const logs = await listCommunityAuditLogsServer(req.caller, cid.data);
    res.status(200).json({ logs });
  } catch (err) { handleErr(res, err); }
}

export async function listCommunityReportsHandler(req: AuthenticatedRequest, res: Response): Promise<void> {
  if (!req.caller) { res.status(401).json({ error: 'Authentication required.' }); return; }
  const cid = idSchema.safeParse(req.params.communityId);
  if (!cid.success) { res.status(400).json({ error: 'Invalid community ID.' }); return; }
  try {
    const reports = await listCommunityReportsServer(req.caller, cid.data);
    res.status(200).json({ reports });
  } catch (err) { handleErr(res, err); }
}

export async function updateReportStatusHandler(req: AuthenticatedRequest, res: Response): Promise<void> {
  if (!req.caller) { res.status(401).json({ error: 'Authentication required.' }); return; }
  const cid = idSchema.safeParse(req.params.communityId);
  const reportId = idSchema.safeParse(req.params.reportId);
  const body = z.object({ status: z.enum(['open', 'reviewing', 'resolved']) }).safeParse(req.body);
  if (!cid.success || !reportId.success || !body.success) { res.status(400).json({ error: 'Invalid report update.' }); return; }
  try {
    await updateCommunityReportStatusServer(req.caller, cid.data, reportId.data, body.data.status);
    res.status(200).json({ ok: true });
  } catch (err) { handleErr(res, err); }
}

export async function listCommunityMemoryHandler(req: AuthenticatedRequest, res: Response): Promise<void> {
  if (!req.caller) { res.status(401).json({ error: 'Authentication required.' }); return; }
  const cid = idSchema.safeParse(req.params.communityId);
  if (!cid.success) { res.status(400).json({ error: 'Invalid community ID.' }); return; }
  const q = typeof req.query.q === 'string' ? req.query.q : '';
  try {
    const result = await listCommunityMemoryServer(req.caller, cid.data, q);
    res.status(200).json(result);
  } catch (err) { handleErr(res, err); }
}

export async function saveCommunityMemoryHandler(req: AuthenticatedRequest, res: Response): Promise<void> {
  if (!req.caller) { res.status(401).json({ error: 'Authentication required.' }); return; }
  const cid = idSchema.safeParse(req.params.communityId);
  const body = communityMemorySaveSchema.safeParse(req.body);
  if (!cid.success || !body.success) { res.status(400).json({ error: 'Invalid memory item.' }); return; }
  try {
    const memory = await saveCommunityMemoryServer(req.caller, cid.data, body.data);
    res.status(201).json({ memory });
  } catch (err) { handleErr(res, err); }
}

export async function generateCommunityRecapHandler(req: AuthenticatedRequest, res: Response): Promise<void> {
  if (!req.caller) { res.status(401).json({ error: 'Authentication required.' }); return; }
  const cid = idSchema.safeParse(req.params.communityId);
  if (!cid.success) { res.status(400).json({ error: 'Invalid community ID.' }); return; }
  try {
    const recap = await generateCommunityRecapServer(req.caller, cid.data);
    res.status(201).json({ recap });
  } catch (err) { handleErr(res, err); }
}
