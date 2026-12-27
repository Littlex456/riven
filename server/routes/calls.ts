import type { Request, Response } from 'express';
import {
  callEndSchema,
  callInitiateSchema,
  callJoinSchema,
  callMediaStateSchema,
  callSignalSchema,
  idSchema,
} from '../../src/lib/validation/primitives.ts';
import { verifyBearerToken, type AuthenticatedRequest } from '../middleware/auth.ts';
import {
  CallServiceError,
  declineCallSession,
  endCallForAllSession,
  getActiveCallsForUser,
  getCallHistoryForUser,
  getCapabilitiesForClient,
  getIceServersForParticipant,
  heartbeatCallParticipant,
  hideCallHistoryEntryForUser,
  initiateCallSession,
  joinCallSession,
  leaveCallSession,
  relayCallSignal,
  sweepStaleCallsForUser,
  updateCallMediaState,
} from '../services/callService.ts';

function handleCallError(res: Response, err: unknown, fallback: string): void {
  if (err instanceof CallServiceError) {
    res.status(err.statusCode).json({ error: err.message, code: err.code });
    return;
  }
  console.error(fallback, err);
  res.status(500).json({ error: fallback });
}

export async function getCallCapabilitiesHandler(
  req: AuthenticatedRequest,
  res: Response
): Promise<void> {
  if (!req.caller) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  res.status(200).json({ capabilities: getCapabilitiesForClient() });
}

export async function getActiveCallsHandler(
  req: AuthenticatedRequest,
  res: Response
): Promise<void> {
  if (!req.caller) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  try {
    const result = await getActiveCallsForUser(req.caller);
    res.status(200).json(result);
  } catch (err) {
    handleCallError(res, err, 'Unable to load active calls.');
  }
}

export async function getCallHistoryHandler(
  req: AuthenticatedRequest,
  res: Response
): Promise<void> {
  if (!req.caller) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  try {
    const result = await getCallHistoryForUser(req.caller);
    res.status(200).json(result);
  } catch (err) {
    handleCallError(res, err, 'Unable to load call history.');
  }
}

export async function deleteCallHistoryEntryHandler(
  req: AuthenticatedRequest,
  res: Response
): Promise<void> {
  if (!req.caller) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  const parsedId = idSchema.safeParse(req.params.callId);
  if (!parsedId.success) {
    res.status(400).json({ error: 'Invalid call identifier.' });
    return;
  }
  try {
    await hideCallHistoryEntryForUser(req.caller, parsedId.data);
    res.status(200).json({ removed: true });
  } catch (err) {
    handleCallError(res, err, 'Unable to remove call history entry.');
  }
}

export async function initiateCallHandler(
  req: AuthenticatedRequest,
  res: Response
): Promise<void> {
  if (!req.caller) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  const parsed = callInitiateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid call request.' });
    return;
  }
  try {
    const result = await initiateCallSession(req.caller, parsed.data);
    res.status(200).json(result);
  } catch (err) {
    handleCallError(res, err, 'Unable to start call right now.');
  }
}

export async function joinCallHandler(
  req: AuthenticatedRequest,
  res: Response
): Promise<void> {
  if (!req.caller) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  const parsedId = idSchema.safeParse(req.params.callId);
  if (!parsedId.success) {
    res.status(400).json({ error: 'Invalid call identifier.' });
    return;
  }
  const parsedBody = callJoinSchema.safeParse(req.body ?? {});
  if (!parsedBody.success) {
    res.status(400).json({ error: 'Invalid join parameters.' });
    return;
  }
  try {
    const result = await joinCallSession(req.caller, parsedId.data, parsedBody.data);
    res.status(200).json(result);
  } catch (err) {
    handleCallError(res, err, 'Unable to join call.');
  }
}

export async function declineCallHandler(
  req: AuthenticatedRequest,
  res: Response
): Promise<void> {
  if (!req.caller) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  const parsedId = idSchema.safeParse(req.params.callId);
  if (!parsedId.success) {
    res.status(400).json({ error: 'Invalid call identifier.' });
    return;
  }
  try {
    const result = await declineCallSession(req.caller, parsedId.data);
    res.status(200).json(result);
  } catch (err) {
    handleCallError(res, err, 'Unable to decline call.');
  }
}

export async function leaveCallHandler(
  req: AuthenticatedRequest,
  res: Response
): Promise<void> {
  if (!req.caller) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  const parsedId = idSchema.safeParse(req.params.callId);
  if (!parsedId.success) {
    res.status(400).json({ error: 'Invalid call identifier.' });
    return;
  }
  const parsedBody = callEndSchema.safeParse(req.body ?? {});
  try {
    const result = await leaveCallSession(
      req.caller,
      parsedId.data,
      parsedBody.success ? parsedBody.data.reason : undefined
    );
    res.status(200).json(result);
  } catch (err) {
    handleCallError(res, err, 'Unable to leave call.');
  }
}

export async function leaveCallBeaconHandler(req: Request, res: Response): Promise<void> {
  const parsedId = idSchema.safeParse(req.params.callId);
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
    await leaveCallSession(caller, parsedId.data, 'Tab closed');
  } catch {
    // Ignore errors on unload beacons
  }
  res.status(204).end();
}

export async function endCallHandler(
  req: AuthenticatedRequest,
  res: Response
): Promise<void> {
  if (!req.caller) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  const parsedId = idSchema.safeParse(req.params.callId);
  if (!parsedId.success) {
    res.status(400).json({ error: 'Invalid call identifier.' });
    return;
  }
  const parsedBody = callEndSchema.safeParse(req.body ?? {});
  try {
    const result = await endCallForAllSession(
      req.caller,
      parsedId.data,
      parsedBody.success ? parsedBody.data.reason : undefined
    );
    res.status(200).json(result);
  } catch (err) {
    handleCallError(res, err, 'Unable to end call.');
  }
}

export async function signalCallHandler(
  req: AuthenticatedRequest,
  res: Response
): Promise<void> {
  if (!req.caller) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  const parsedId = idSchema.safeParse(req.params.callId);
  if (!parsedId.success) {
    res.status(400).json({ error: 'Invalid call identifier.' });
    return;
  }
  const parsed = callSignalSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid signal payload.' });
    return;
  }
  try {
    const result = await relayCallSignal(req.caller, parsedId.data, parsed.data);
    res.status(200).json(result);
  } catch (err) {
    handleCallError(res, err, 'Unable to relay call signaling packet.');
  }
}

export async function callMediaStateHandler(
  req: AuthenticatedRequest,
  res: Response
): Promise<void> {
  if (!req.caller) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  const parsedId = idSchema.safeParse(req.params.callId);
  if (!parsedId.success) {
    res.status(400).json({ error: 'Invalid call identifier.' });
    return;
  }
  const parsed = callMediaStateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid media state payload.' });
    return;
  }
  try {
    await updateCallMediaState(req.caller, parsedId.data, parsed.data);
    res.status(200).json({ ok: true });
  } catch (err) {
    handleCallError(res, err, 'Unable to update call media state.');
  }
}

export async function callHeartbeatHandler(
  req: AuthenticatedRequest,
  res: Response
): Promise<void> {
  if (!req.caller) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  const parsedId = idSchema.safeParse(req.params.callId);
  if (!parsedId.success) {
    res.status(400).json({ error: 'Invalid call identifier.' });
    return;
  }
  try {
    const result = await heartbeatCallParticipant(req.caller, parsedId.data);
    res.status(200).json(result);
  } catch (err) {
    handleCallError(res, err, 'Unable to process call heartbeat.');
  }
}

export async function callIceServersHandler(
  req: AuthenticatedRequest,
  res: Response
): Promise<void> {
  if (!req.caller) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  const parsedId = idSchema.safeParse(req.params.callId);
  if (!parsedId.success) {
    res.status(400).json({ error: 'Invalid call identifier.' });
    return;
  }
  try {
    const result = await getIceServersForParticipant(req.caller, parsedId.data);
    res.status(200).json(result);
  } catch (err) {
    handleCallError(res, err, 'Unable to load ICE configuration.');
  }
}

export async function sweepStaleCallsHandler(
  req: AuthenticatedRequest,
  res: Response
): Promise<void> {
  if (!req.caller) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  try {
    const result = await sweepStaleCallsForUser(req.caller);
    res.status(200).json({ cleanedCount: result.cleanedCount });
  } catch (err) {
    handleCallError(res, err, 'Unable to sweep stale calls.');
  }
}
