import type { Response } from 'express';
import { z } from 'zod';
import { MEMORY_CATEGORIES } from '../../src/lib/validation/primitives.ts';
import type { AuthenticatedRequest } from '../middleware/auth.ts';
import { AiQuotaError } from '../services/aiUsageService.ts';
import { GeminiConfigError, GeminiUpstreamError } from '../services/geminiClient.ts';
import {
  askConversationsMemory,
  clearAllPersonalMemories,
  enqueueExtractionJob,
  generateConversationRecap,
  getMemoryStatusSummary,
  MemoryAccessError,
  processPendingJobsForCaller,
  reconcileDeletedSources,
} from '../services/memoryEngine.ts';

const safeIdRegex = /^[a-zA-Z0-9_-]{1,128}$/;

const enqueueBodySchema = z.object({
  conversationId: z.string().trim().regex(safeIdRegex, 'Invalid conversationId.'),
  scope: z.enum(['personal', 'shared']).default('personal'),
  triggerBackground: z.boolean().optional(),
});

const processPendingBodySchema = z.object({
  jobId: z.string().trim().regex(/^[a-zA-Z0-9_-]{1,160}$/).optional(),
});

const askBodySchema = z.object({
  question: z.string().trim().min(2, 'Enter a question.').max(500),
  scope: z.enum(['all', 'personal', 'shared']).default('all'),
  conversationId: z.string().trim().regex(safeIdRegex).optional().or(z.literal('')),
  category: z.enum(['all', ...MEMORY_CATEGORIES]).default('all'),
  dateFrom: z.string().trim().max(32).optional().or(z.literal('')),
  dateTo: z.string().trim().max(32).optional().or(z.literal('')),
});

const recapBodySchema = z.object({
  periodType: z.enum(['daily', 'weekly', 'conversation', 'group', 'unread', 'topic', 'community', 'range']),
  conversationId: z.string().trim().regex(safeIdRegex).optional().or(z.literal('')),
  communityId: z.string().trim().regex(safeIdRegex).optional().or(z.literal('')),
  topicFilter: z.string().trim().max(120).optional().or(z.literal('')),
  dateFrom: z.string().trim().max(32).optional().or(z.literal('')),
  dateTo: z.string().trim().max(32).optional().or(z.literal('')),
  scope: z.enum(['personal', 'shared']).default('personal'),
  forceRefresh: z.boolean().optional(),
});

const reconcileBodySchema = z.object({
  conversationId: z.string().trim().regex(safeIdRegex, 'Invalid conversationId.'),
  messageIds: z.array(z.string().trim().regex(safeIdRegex)).max(100).default([]),
  editedMessageIds: z.array(z.string().trim().regex(safeIdRegex)).max(50).optional(),
  conversationDeleted: z.boolean().optional(),
});

function handleMemoryError(res: Response, err: unknown): void {
  if (err instanceof AiQuotaError) {
    res.status(err.statusCode).json({ error: err.message });
    return;
  }
  if (err instanceof MemoryAccessError) {
    res.status(err.statusCode).json({ error: err.message });
    return;
  }
  if (err instanceof GeminiConfigError) {
    res.status(err.statusCode).json({ error: err.message });
    return;
  }
  if (err instanceof GeminiUpstreamError) {
    res.status(err.statusCode).json({ error: err.message });
    return;
  }
  console.error('Memory API error:', err);
  res.status(500).json({
    error: 'Memory service is temporarily unavailable. Please try again in a moment.',
  });
}

export async function memoryEnqueueHandler(
  req: AuthenticatedRequest,
  res: Response
): Promise<void> {
  if (!req.caller) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  const parsed = enqueueBodySchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid enqueue payload.' });
    return;
  }
  try {
    const result = await enqueueExtractionJob(req.caller, parsed.data);
    res.status(200).json(result);
  } catch (err) {
    handleMemoryError(res, err);
  }
}

export async function memoryProcessPendingHandler(
  req: AuthenticatedRequest,
  res: Response
): Promise<void> {
  if (!req.caller) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  const parsed = processPendingBodySchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid job payload.' });
    return;
  }
  try {
    const result = await processPendingJobsForCaller(req.caller, parsed.data.jobId);
    res.status(200).json(result);
  } catch (err) {
    handleMemoryError(res, err);
  }
}

export async function memoryAskHandler(
  req: AuthenticatedRequest,
  res: Response
): Promise<void> {
  if (!req.caller) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  const parsed = askBodySchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid question payload.' });
    return;
  }
  try {
    const result = await askConversationsMemory(req.caller, {
      question: parsed.data.question,
      scope: parsed.data.scope,
      conversationId: parsed.data.conversationId || undefined,
      category: parsed.data.category,
      dateFrom: parsed.data.dateFrom || undefined,
      dateTo: parsed.data.dateTo || undefined,
    });
    res.status(200).json(result);
  } catch (err) {
    handleMemoryError(res, err);
  }
}

export async function memoryRecapHandler(
  req: AuthenticatedRequest,
  res: Response
): Promise<void> {
  if (!req.caller) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  const parsed = recapBodySchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid recap request.' });
    return;
  }
  try {
    const result = await generateConversationRecap(req.caller, {
      periodType: parsed.data.periodType,
      conversationId: parsed.data.conversationId || undefined,
      communityId: parsed.data.communityId || undefined,
      topicFilter: parsed.data.topicFilter || undefined,
      dateFrom: parsed.data.dateFrom || undefined,
      dateTo: parsed.data.dateTo || undefined,
      scope: parsed.data.scope,
      forceRefresh: parsed.data.forceRefresh,
    });
    res.status(200).json(result);
  } catch (err) {
    handleMemoryError(res, err);
  }
}

export async function memoryReconcileDeletedHandler(
  req: AuthenticatedRequest,
  res: Response
): Promise<void> {
  if (!req.caller) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  const parsed = reconcileBodySchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid reconciliation payload.' });
    return;
  }
  try {
    const result = await reconcileDeletedSources(req.caller, parsed.data);
    res.status(200).json(result);
  } catch (err) {
    handleMemoryError(res, err);
  }
}

export async function memoryClearHandler(
  req: AuthenticatedRequest,
  res: Response
): Promise<void> {
  if (!req.caller) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  try {
    const result = await clearAllPersonalMemories(req.caller);
    res.status(200).json(result);
  } catch (err) {
    handleMemoryError(res, err);
  }
}

export async function memoryStatusHandler(
  req: AuthenticatedRequest,
  res: Response
): Promise<void> {
  if (!req.caller) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  try {
    const result = await getMemoryStatusSummary(req.caller);
    res.status(200).json(result);
  } catch (err) {
    handleMemoryError(res, err);
  }
}
