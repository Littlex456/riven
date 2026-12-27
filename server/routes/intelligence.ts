import type { Response } from 'express';
import {
  actionExtractSchema,
  aiAssistantStreamSchema,
  aiInsightsSchema,
  smartSearchSchema,
} from '../../src/lib/validation/primitives.ts';
import type { AuthenticatedRequest } from '../middleware/auth.ts';
import { AiQuotaError, getAiUsageSummary } from '../services/aiUsageService.ts';
import { GeminiConfigError, GeminiUpstreamError } from '../services/geminiClient.ts';
import {
  extractConversationActions,
  generateConversationInsights,
  smartSearchConversations,
  streamAssistantReply,
} from '../services/intelligenceService.ts';
import { MemoryAccessError } from '../services/memoryEngine.ts';

function handleAiError(res: Response, err: unknown): void {
  if (err instanceof AiQuotaError) {
    res.status(err.statusCode).json({ error: err.message, kind: err.kind, limit: err.limit });
    return;
  }
  if (err instanceof MemoryAccessError || err instanceof GeminiConfigError || err instanceof GeminiUpstreamError) {
    res.status(err.statusCode).json({ error: err.message });
    return;
  }
  console.error('Intelligence API error:', err);
  res.status(500).json({ error: err instanceof Error ? err.message : 'AI service error.' });
}

function writeSse(res: Response, event: string, data: unknown): void {
  res.write(`event: ${event}\n`);
  res.write(`data: ${JSON.stringify(data)}\n\n`);
}

export async function aiAssistantStreamHandler(
  req: AuthenticatedRequest,
  res: Response
): Promise<void> {
  if (!req.caller) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  const parsed = aiAssistantStreamSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid assistant request.' });
    return;
  }

  const abortController = new AbortController();
  req.on('close', () => {
    abortController.abort();
  });

  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders();

  try {
    await streamAssistantReply(
      req.caller,
      {
        aiConversationId: parsed.data.aiConversationId || undefined,
        prompt: parsed.data.prompt,
        useMemories: parsed.data.useMemories,
        useConversations: parsed.data.useConversations,
        conversationId: parsed.data.conversationId || undefined,
        scope: parsed.data.scope,
        skipUserMessageSave: parsed.data.skipUserMessageSave,
      },
      {
        signal: abortController.signal,
        onMeta: (meta) => writeSse(res, 'meta', meta),
        onDelta: (chunk) => writeSse(res, 'delta', { text: chunk }),
        onDone: (done) => writeSse(res, 'done', done),
      }
    );
  } catch (err) {
    const message =
      err instanceof AiQuotaError ||
      err instanceof MemoryAccessError ||
      err instanceof GeminiConfigError ||
      err instanceof GeminiUpstreamError
        ? err.message
        : err instanceof Error
          ? err.message
          : 'Assistant streaming failed.';
    writeSse(res, 'error', { error: message });
  } finally {
    res.end();
  }
}

export async function aiSmartSearchHandler(
  req: AuthenticatedRequest,
  res: Response
): Promise<void> {
  if (!req.caller) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  const parsed = smartSearchSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid search payload.' });
    return;
  }
  try {
    const result = await smartSearchConversations(req.caller, {
      query: parsed.data.query,
      mode: parsed.data.mode,
      conversationId: parsed.data.conversationId || undefined,
      communityId: parsed.data.communityId || undefined,
      senderUid: parsed.data.senderUid || undefined,
      dateFrom: parsed.data.dateFrom || undefined,
      dateTo: parsed.data.dateTo || undefined,
      contentType: parsed.data.contentType,
      limit: parsed.data.limit,
    });
    res.status(200).json(result);
  } catch (err) {
    handleAiError(res, err);
  }
}

export async function aiActionExtractHandler(
  req: AuthenticatedRequest,
  res: Response
): Promise<void> {
  if (!req.caller) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  const parsed = actionExtractSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid extraction payload.' });
    return;
  }
  try {
    const result = await extractConversationActions(req.caller, parsed.data);
    res.status(200).json(result);
  } catch (err) {
    handleAiError(res, err);
  }
}

export async function aiInsightsHandler(
  req: AuthenticatedRequest,
  res: Response
): Promise<void> {
  if (!req.caller) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  const parsed = aiInsightsSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid insights request.' });
    return;
  }
  try {
    const result = await generateConversationInsights(req.caller, {
      forceRefresh: parsed.data.forceRefresh,
      dismissKey: parsed.data.dismissKey || undefined,
    });
    res.status(200).json(result);
  } catch (err) {
    handleAiError(res, err);
  }
}

export async function aiUsageHandler(
  req: AuthenticatedRequest,
  res: Response
): Promise<void> {
  if (!req.caller) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  try {
    const usage = await getAiUsageSummary(req.caller);
    res.status(200).json({ usage });
  } catch (err) {
    handleAiError(res, err);
  }
}
