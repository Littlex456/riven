import type { Request, Response } from 'express';
import { z } from 'zod';
import {
  idSchema,
  liveRoomCreateSchema,
  liveRoomInviteCreateSchema,
  liveRoomMediaStateSchema,
  liveRoomModerateSchema,
  liveRoomRoleUpdateSchema,
  liveRoomSignalSchema,
  liveRoomSpeakingDecisionSchema,
  liveRoomSpeakingRequestSchema,
  liveRoomUpdateSchema,
} from '../../src/lib/validation/primitives.ts';
import { verifyBearerToken, type AuthenticatedRequest } from '../middleware/auth.ts';
import {
  LiveRoomServiceError,
  cancelSpeakingRequest,
  createLiveRoom,
  createRoomInvitations,
  endLiveRoom,
  getLiveRoomCapabilitiesForClient,
  getLiveRoomDetail,
  heartbeatLiveRoom,
  joinLiveRoom,
  leaveLiveRoom,
  leaveSpeakerStage,
  listDiscoverableLiveRooms,
  moderateParticipant,
  raiseHand,
  refreshRoomCredentials,
  relayRoomSignal,
  respondToInvitation,
  reviewSpeakingRequest,
  revokeInvitation,
  startScheduledLiveRoom,
  updateLiveRoom,
  updateRoomMediaState,
  updateRoomRole,
} from '../services/liveRoomService.ts';

function handleRoomError(res: Response, err: unknown, fallback: string): void {
  if (err instanceof LiveRoomServiceError) {
    res.status(err.statusCode).json({ error: err.message, code: err.code });
    return;
  }
  console.error(fallback, err);
  res.status(500).json({ error: fallback });
}

const inviteRespondSchema = z.object({
  decision: z.enum(['accept', 'decline']),
  token: z.string().max(128).optional(),
});

const endRoomBodySchema = z.object({
  reason: z.string().trim().max(140).optional(),
});

export async function getLiveRoomCapabilitiesHandler(
  req: AuthenticatedRequest,
  res: Response
): Promise<void> {
  if (!req.caller) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  res.status(200).json({ capabilities: getLiveRoomCapabilitiesForClient() });
}

export async function listLiveRoomsHandler(
  req: AuthenticatedRequest,
  res: Response
): Promise<void> {
  if (!req.caller) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  try {
    const result = await listDiscoverableLiveRooms(req.caller, {
      tab: typeof req.query.tab === 'string' ? req.query.tab : 'all',
      search: typeof req.query.search === 'string' ? req.query.search : '',
      category: typeof req.query.category === 'string' ? req.query.category : '',
      communityId: typeof req.query.communityId === 'string' ? req.query.communityId : '',
    });
    res.status(200).json(result);
  } catch (err) {
    handleRoomError(res, err, 'Unable to load live rooms.');
  }
}

export async function createLiveRoomHandler(
  req: AuthenticatedRequest,
  res: Response
): Promise<void> {
  if (!req.caller) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  const parsed = liveRoomCreateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid room configuration.' });
    return;
  }
  try {
    const result = await createLiveRoom(req.caller, parsed.data);
    res.status(201).json(result);
  } catch (err) {
    handleRoomError(res, err, 'Unable to create live room.');
  }
}

export async function getLiveRoomDetailHandler(
  req: AuthenticatedRequest,
  res: Response
): Promise<void> {
  if (!req.caller) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  const parsedId = idSchema.safeParse(req.params.roomId);
  if (!parsedId.success) {
    res.status(400).json({ error: 'Invalid room ID.' });
    return;
  }
  try {
    const result = await getLiveRoomDetail(req.caller, parsedId.data);
    res.status(200).json(result);
  } catch (err) {
    handleRoomError(res, err, 'Unable to load live room.');
  }
}

export async function updateLiveRoomHandler(
  req: AuthenticatedRequest,
  res: Response
): Promise<void> {
  if (!req.caller) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  const parsedId = idSchema.safeParse(req.params.roomId);
  if (!parsedId.success) {
    res.status(400).json({ error: 'Invalid room ID.' });
    return;
  }
  const parsed = liveRoomUpdateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid room update.' });
    return;
  }
  try {
    const room = await updateLiveRoom(req.caller, parsedId.data, parsed.data);
    res.status(200).json({ room });
  } catch (err) {
    handleRoomError(res, err, 'Unable to update live room.');
  }
}

export async function startLiveRoomHandler(
  req: AuthenticatedRequest,
  res: Response
): Promise<void> {
  if (!req.caller) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  const parsedId = idSchema.safeParse(req.params.roomId);
  if (!parsedId.success) {
    res.status(400).json({ error: 'Invalid room ID.' });
    return;
  }
  try {
    const room = await startScheduledLiveRoom(req.caller, parsedId.data);
    res.status(200).json({ room });
  } catch (err) {
    handleRoomError(res, err, 'Unable to start live room.');
  }
}

export async function joinLiveRoomHandler(
  req: AuthenticatedRequest,
  res: Response
): Promise<void> {
  if (!req.caller) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  const parsedId = idSchema.safeParse(req.params.roomId);
  if (!parsedId.success) {
    res.status(400).json({ error: 'Invalid room ID.' });
    return;
  }
  try {
    const result = await joinLiveRoom(req.caller, parsedId.data);
    res.status(200).json(result);
  } catch (err) {
    handleRoomError(res, err, 'Unable to join live room.');
  }
}

export async function refreshLiveRoomCredentialsHandler(
  req: AuthenticatedRequest,
  res: Response
): Promise<void> {
  if (!req.caller) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  const parsedId = idSchema.safeParse(req.params.roomId);
  if (!parsedId.success) {
    res.status(400).json({ error: 'Invalid room ID.' });
    return;
  }
  try {
    const credentials = await refreshRoomCredentials(req.caller, parsedId.data);
    res.status(200).json({ credentials });
  } catch (err) {
    handleRoomError(res, err, 'Unable to refresh room credentials.');
  }
}

export async function leaveLiveRoomHandler(
  req: AuthenticatedRequest,
  res: Response
): Promise<void> {
  if (!req.caller) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  const parsedId = idSchema.safeParse(req.params.roomId);
  if (!parsedId.success) {
    res.status(400).json({ error: 'Invalid room ID.' });
    return;
  }
  try {
    const result = await leaveLiveRoom(req.caller, parsedId.data);
    res.status(200).json(result);
  } catch (err) {
    handleRoomError(res, err, 'Unable to leave live room.');
  }
}

export async function leaveLiveRoomBeaconHandler(req: Request, res: Response): Promise<void> {
  const parsedId = idSchema.safeParse(req.params.roomId);
  if (!parsedId.success) {
    res.status(204).end();
    return;
  }
  const authHeader = req.headers.authorization;
  const bodyToken = typeof req.body?.token === 'string' ? req.body.token : '';
  const rawToken =
    authHeader && authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : bodyToken.trim();
  if (!rawToken) {
    res.status(204).end();
    return;
  }
  try {
    const caller = await verifyBearerToken(`Bearer ${rawToken}`);
    await leaveLiveRoom(caller, parsedId.data);
  } catch {
    // Unload beacon best-effort
  }
  res.status(204).end();
}

export async function heartbeatLiveRoomHandler(
  req: AuthenticatedRequest,
  res: Response
): Promise<void> {
  if (!req.caller) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  const parsedId = idSchema.safeParse(req.params.roomId);
  if (!parsedId.success) {
    res.status(400).json({ error: 'Invalid room ID.' });
    return;
  }
  try {
    const result = await heartbeatLiveRoom(req.caller, parsedId.data);
    res.status(200).json(result);
  } catch (err) {
    handleRoomError(res, err, 'Unable to process room heartbeat.');
  }
}

export async function endLiveRoomHandler(
  req: AuthenticatedRequest,
  res: Response
): Promise<void> {
  if (!req.caller) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  const parsedId = idSchema.safeParse(req.params.roomId);
  if (!parsedId.success) {
    res.status(400).json({ error: 'Invalid room ID.' });
    return;
  }
  const parsedBody = endRoomBodySchema.safeParse(req.body ?? {});
  try {
    const result = await endLiveRoom(
      req.caller,
      parsedId.data,
      parsedBody.success ? parsedBody.data.reason : undefined
    );
    res.status(200).json(result);
  } catch (err) {
    handleRoomError(res, err, 'Unable to end live room.');
  }
}

export async function updateLiveRoomRoleHandler(
  req: AuthenticatedRequest,
  res: Response
): Promise<void> {
  if (!req.caller) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  const parsedId = idSchema.safeParse(req.params.roomId);
  if (!parsedId.success) {
    res.status(400).json({ error: 'Invalid room ID.' });
    return;
  }
  const parsed = liveRoomRoleUpdateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid role update.' });
    return;
  }
  try {
    const result = await updateRoomRole(req.caller, parsedId.data, parsed.data.targetUid, parsed.data.role);
    res.status(200).json(result);
  } catch (err) {
    handleRoomError(res, err, 'Unable to update role.');
  }
}

export async function raiseHandHandler(req: AuthenticatedRequest, res: Response): Promise<void> {
  if (!req.caller) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  const parsedId = idSchema.safeParse(req.params.roomId);
  if (!parsedId.success) {
    res.status(400).json({ error: 'Invalid room ID.' });
    return;
  }
  const parsed = liveRoomSpeakingRequestSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid speaking request.' });
    return;
  }
  try {
    const result = await raiseHand(req.caller, parsedId.data, parsed.data.note);
    res.status(200).json(result);
  } catch (err) {
    handleRoomError(res, err, 'Unable to raise hand.');
  }
}

export async function cancelSpeakingRequestHandler(
  req: AuthenticatedRequest,
  res: Response
): Promise<void> {
  if (!req.caller) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  const parsedId = idSchema.safeParse(req.params.roomId);
  if (!parsedId.success) {
    res.status(400).json({ error: 'Invalid room ID.' });
    return;
  }
  try {
    const result = await cancelSpeakingRequest(req.caller, parsedId.data);
    res.status(200).json(result);
  } catch (err) {
    handleRoomError(res, err, 'Unable to cancel speaking request.');
  }
}

export async function reviewSpeakingRequestHandler(
  req: AuthenticatedRequest,
  res: Response
): Promise<void> {
  if (!req.caller) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  const parsedId = idSchema.safeParse(req.params.roomId);
  if (!parsedId.success) {
    res.status(400).json({ error: 'Invalid room ID.' });
    return;
  }
  const parsed = liveRoomSpeakingDecisionSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid speaking decision.' });
    return;
  }
  try {
    const result = await reviewSpeakingRequest(
      req.caller,
      parsedId.data,
      parsed.data.targetUid,
      parsed.data.decision
    );
    res.status(200).json(result);
  } catch (err) {
    handleRoomError(res, err, 'Unable to review speaking request.');
  }
}

export async function leaveStageHandler(req: AuthenticatedRequest, res: Response): Promise<void> {
  if (!req.caller) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  const parsedId = idSchema.safeParse(req.params.roomId);
  if (!parsedId.success) {
    res.status(400).json({ error: 'Invalid room ID.' });
    return;
  }
  try {
    const result = await leaveSpeakerStage(req.caller, parsedId.data);
    res.status(200).json(result);
  } catch (err) {
    handleRoomError(res, err, 'Unable to leave speaker stage.');
  }
}

export async function moderateParticipantHandler(
  req: AuthenticatedRequest,
  res: Response
): Promise<void> {
  if (!req.caller) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  const parsedId = idSchema.safeParse(req.params.roomId);
  if (!parsedId.success) {
    res.status(400).json({ error: 'Invalid room ID.' });
    return;
  }
  const parsed = liveRoomModerateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid moderation action.' });
    return;
  }
  try {
    const result = await moderateParticipant(
      req.caller,
      parsedId.data,
      parsed.data.targetUid,
      parsed.data.action,
      parsed.data.reason
    );
    res.status(200).json(result);
  } catch (err) {
    handleRoomError(res, err, 'Unable to moderate participant.');
  }
}

export async function createRoomInvitationsHandler(
  req: AuthenticatedRequest,
  res: Response
): Promise<void> {
  if (!req.caller) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  const parsedId = idSchema.safeParse(req.params.roomId);
  if (!parsedId.success) {
    res.status(400).json({ error: 'Invalid room ID.' });
    return;
  }
  const parsed = liveRoomInviteCreateSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid invitation parameters.' });
    return;
  }
  try {
    const result = await createRoomInvitations(req.caller, parsedId.data, parsed.data);
    res.status(201).json(result);
  } catch (err) {
    handleRoomError(res, err, 'Unable to create invitations.');
  }
}

export async function respondRoomInvitationHandler(
  req: AuthenticatedRequest,
  res: Response
): Promise<void> {
  if (!req.caller) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  const parsedRoomId = idSchema.safeParse(req.params.roomId);
  const parsedInviteId = idSchema.safeParse(req.params.inviteId);
  if (!parsedRoomId.success || !parsedInviteId.success) {
    res.status(400).json({ error: 'Invalid invitation identifier.' });
    return;
  }
  const parsedBody = inviteRespondSchema.safeParse(req.body);
  if (!parsedBody.success) {
    res.status(400).json({ error: 'Invalid invitation response.' });
    return;
  }
  try {
    const result = await respondToInvitation(
      req.caller,
      parsedRoomId.data,
      parsedInviteId.data,
      parsedBody.data.decision,
      parsedBody.data.token
    );
    res.status(200).json(result);
  } catch (err) {
    handleRoomError(res, err, 'Unable to respond to invitation.');
  }
}

export async function revokeRoomInvitationHandler(
  req: AuthenticatedRequest,
  res: Response
): Promise<void> {
  if (!req.caller) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  const parsedRoomId = idSchema.safeParse(req.params.roomId);
  const parsedInviteId = idSchema.safeParse(req.params.inviteId);
  if (!parsedRoomId.success || !parsedInviteId.success) {
    res.status(400).json({ error: 'Invalid invitation identifier.' });
    return;
  }
  try {
    const result = await revokeInvitation(req.caller, parsedRoomId.data, parsedInviteId.data);
    res.status(200).json(result);
  } catch (err) {
    handleRoomError(res, err, 'Unable to revoke invitation.');
  }
}

export async function signalLiveRoomHandler(
  req: AuthenticatedRequest,
  res: Response
): Promise<void> {
  if (!req.caller) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  const parsedId = idSchema.safeParse(req.params.roomId);
  if (!parsedId.success) {
    res.status(400).json({ error: 'Invalid room ID.' });
    return;
  }
  const parsed = liveRoomSignalSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid signaling payload.' });
    return;
  }
  try {
    const result = await relayRoomSignal(req.caller, parsedId.data, parsed.data);
    res.status(200).json(result);
  } catch (err) {
    handleRoomError(res, err, 'Unable to relay audio signaling.');
  }
}

export async function liveRoomMediaStateHandler(
  req: AuthenticatedRequest,
  res: Response
): Promise<void> {
  if (!req.caller) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  const parsedId = idSchema.safeParse(req.params.roomId);
  if (!parsedId.success) {
    res.status(400).json({ error: 'Invalid room ID.' });
    return;
  }
  const parsed = liveRoomMediaStateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid media state.' });
    return;
  }
  try {
    await updateRoomMediaState(req.caller, parsedId.data, parsed.data);
    res.status(200).json({ ok: true });
  } catch (err) {
    handleRoomError(res, err, 'Unable to update media state.');
  }
}
