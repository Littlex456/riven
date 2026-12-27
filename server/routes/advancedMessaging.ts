import type { Response } from 'express';
import type { AuthenticatedRequest } from '../middleware/auth.ts';
import {
  disappearingSweepSchema,
  messageTranscribeSchema,
  messageTranslateSchema,
  revealOpenSchema,
  scheduledMessageDeliverSchema,
  whisperCleanupSchema,
  whisperOpenSchema,
} from '../../src/lib/validation/primitives.ts';
import {
  AdvancedMessagingError,
  cleanupWhisperMessages,
  deliverDueScheduledMessagesForCaller,
  openRevealMessage,
  openWhisperMessage,
  sweepExpiredMessagesForConversation,
  transcribeVoiceMessage,
  translateConversationMessage,
} from '../services/advancedMessagingService.ts';
import { z } from 'zod';
import {
  estimateTokens,
  GeminiConfigError,
  GeminiUpstreamError,
  isGeminiConfigured,
  summarizeTranscriptWithGemini,
} from '../services/geminiClient.ts';
import { assertAiQuota, recordAiUsageBestEffort } from '../services/aiUsageService.ts';

const summarizeTranscriptSchema = z.object({
  transcript: z.string().trim().min(1).max(8000),
});

function handleRouteError(res: Response, err: unknown, fallbackMessage: string): void {
  if (err instanceof AdvancedMessagingError) {
    res.status(err.statusCode).json({ error: err.message });
    return;
  }
  if (err instanceof GeminiConfigError || err instanceof GeminiUpstreamError) {
    res.status(err.statusCode).json({ error: err.message });
    return;
  }
  console.error(fallbackMessage, err);
  res.status(500).json({ error: fallbackMessage });
}

export async function translateMessageHandler(
  req: AuthenticatedRequest,
  res: Response
): Promise<void> {
  if (!req.caller) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  const parsed = messageTranslateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid translation request.' });
    return;
  }
  try {
    const result = await translateConversationMessage(req.caller, parsed.data);
    res.status(200).json(result);
  } catch (err) {
    handleRouteError(res, err, 'Failed to translate message.');
  }
}

export async function transcribeMessageHandler(
  req: AuthenticatedRequest,
  res: Response
): Promise<void> {
  if (!req.caller) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  const parsed = messageTranscribeSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid transcription request.' });
    return;
  }
  try {
    const result = await transcribeVoiceMessage(req.caller, parsed.data);
    res.status(200).json(result);
  } catch (err) {
    handleRouteError(res, err, 'Failed to transcribe voice message.');
  }
}

export async function sweepDisappearingHandler(
  req: AuthenticatedRequest,
  res: Response
): Promise<void> {
  if (!req.caller) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  const parsed = disappearingSweepSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid conversation ID.' });
    return;
  }
  try {
    const result = await sweepExpiredMessagesForConversation(req.caller, parsed.data.conversationId);
    res.status(200).json(result);
  } catch (err) {
    handleRouteError(res, err, 'Failed to sweep expired messages.');
  }
}

export async function deliverScheduledMessagesHandler(
  req: AuthenticatedRequest,
  res: Response
): Promise<void> {
  if (!req.caller) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  const parsed = scheduledMessageDeliverSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid delivery request.' });
    return;
  }
  try {
    const result = await deliverDueScheduledMessagesForCaller(req.caller, parsed.data.scheduledId);
    res.status(200).json(result);
  } catch (err) {
    handleRouteError(res, err, 'Failed to process scheduled messages.');
  }
}

export async function openWhisperHandler(
  req: AuthenticatedRequest,
  res: Response
): Promise<void> {
  if (!req.caller) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  const parsed = whisperOpenSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid whisper request.' });
    return;
  }
  try {
    const result = await openWhisperMessage(req.caller, parsed.data);
    res.status(200).json(result);
  } catch (err) {
    handleRouteError(res, err, 'Could not open this Whisper message.');
  }
}

export async function cleanupWhisperHandler(
  req: AuthenticatedRequest,
  res: Response
): Promise<void> {
  if (!req.caller) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  const parsed = whisperCleanupSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid cleanup request.' });
    return;
  }
  try {
    const result = await cleanupWhisperMessages(req.caller, parsed.data);
    res.status(200).json(result);
  } catch (err) {
    handleRouteError(res, err, 'Could not clean up Whisper messages.');
  }
}

export async function openRevealHandler(
  req: AuthenticatedRequest,
  res: Response
): Promise<void> {
  if (!req.caller) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  const parsed = revealOpenSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid reveal request.' });
    return;
  }
  try {
    const result = await openRevealMessage(req.caller, parsed.data);
    res.status(200).json(result);
  } catch (err) {
    handleRouteError(res, err, 'Could not reveal this message.');
  }
}

export async function summarizeTranscriptHandler(
  req: AuthenticatedRequest,
  res: Response
): Promise<void> {
  if (!req.caller) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  const parsed = summarizeTranscriptSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Valid transcript text is required.' });
    return;
  }
  if (!isGeminiConfigured()) {
    res.status(503).json({ error: 'AI summary is temporarily unavailable.' });
    return;
  }
  try {
    await assertAiQuota(req.caller, 'transcription');
    const result = await summarizeTranscriptWithGemini({ transcript: parsed.data.transcript });
    recordAiUsageBestEffort(
      req.caller,
      'transcription',
      estimateTokens(parsed.data.transcript),
      estimateTokens(result.summary + ' ' + result.keyPoints.join(' '))
    );
    res.status(200).json(result);
  } catch (err) {
    handleRouteError(res, err, 'Could not summarize this voice note.');
  }
}
