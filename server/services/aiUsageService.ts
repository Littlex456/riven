import type { AuthenticatedCaller } from '../middleware/auth.ts';
import type { AiUsageSummary } from '../../src/types/domain.ts';
import { firestoreCommitWrites, firestoreGetDoc, SERVER_TIMESTAMP } from './firestoreRest.ts';

export type AiUsageKind =
  | 'assistant'
  | 'search'
  | 'recap'
  | 'actions'
  | 'insights'
  | 'embedding'
  | 'translation'
  | 'transcription';

function envInt(name: string, fallback: number): number {
  const raw = process.env[name];
  if (!raw) return fallback;
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

export const AI_DAILY_LIMITS: Record<AiUsageKind, number> = {
  assistant: envInt('AI_LIMIT_ASSISTANT_DAILY', 60),
  search: envInt('AI_LIMIT_SEARCH_DAILY', 120),
  recap: envInt('AI_LIMIT_RECAP_DAILY', 30),
  actions: envInt('AI_LIMIT_ACTIONS_DAILY', 30),
  insights: envInt('AI_LIMIT_INSIGHTS_DAILY', 15),
  embedding: envInt('AI_LIMIT_EMBEDDING_DAILY', 200),
  translation: envInt('AI_LIMIT_TRANSLATION_DAILY', 100),
  transcription: envInt('AI_LIMIT_TRANSCRIPTION_DAILY', 40),
};

export class AiQuotaError extends Error {
  readonly statusCode = 429;
  readonly kind: AiUsageKind;
  readonly limit: number;
  constructor(kind: AiUsageKind, limit: number) {
    super(`Daily AI limit reached for ${kind} (${limit}/day). Try again after UTC midnight.`);
    this.name = 'AiQuotaError';
    this.kind = kind;
    this.limit = limit;
  }
}

interface UsageCounts {
  assistant: number;
  search: number;
  recap: number;
  actions: number;
  insights: number;
  embedding: number;
  translation: number;
  transcription: number;
  tokensIn: number;
  tokensOut: number;
}

function emptyCounts(): UsageCounts {
  return {
    assistant: 0,
    search: 0,
    recap: 0,
    actions: 0,
    insights: 0,
    embedding: 0,
    translation: 0,
    transcription: 0,
    tokensIn: 0,
    tokensOut: 0,
  };
}

// Fast in-memory cache per (uid, dateKey) to avoid race spikes within a single server process.
const memoryUsageCache = new Map<string, UsageCounts>();

function utcDateKey(date = new Date()): string {
  return date.toISOString().slice(0, 10).replace(/-/g, '');
}

function usageDocId(uid: string, dateKey: string): string {
  return `${uid}_${dateKey}`;
}

function parseCountsFromDoc(doc: Record<string, unknown> | null): UsageCounts {
  if (!doc) return emptyCounts();
  const num = (k: string) => {
    const v = doc[k];
    return typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.floor(v) : 0;
  };
  return {
    assistant: num('assistant'),
    search: num('search'),
    recap: num('recap'),
    actions: num('actions'),
    insights: num('insights'),
    embedding: num('embedding'),
    translation: num('translation'),
    transcription: num('transcription'),
    tokensIn: num('estimatedInputTokens'),
    tokensOut: num('estimatedOutputTokens'),
  };
}

function mergeCounts(a: UsageCounts, b: UsageCounts): UsageCounts {
  return {
    assistant: Math.max(a.assistant, b.assistant),
    search: Math.max(a.search, b.search),
    recap: Math.max(a.recap, b.recap),
    actions: Math.max(a.actions, b.actions),
    insights: Math.max(a.insights, b.insights),
    embedding: Math.max(a.embedding, b.embedding),
    translation: Math.max(a.translation, b.translation),
    transcription: Math.max(a.transcription, b.transcription),
    tokensIn: Math.max(a.tokensIn, b.tokensIn),
    tokensOut: Math.max(a.tokensOut, b.tokensOut),
  };
}

function estimateCostUsd(tokensIn: number, tokensOut: number): number {
  // Conservative blended estimate purely for user awareness; actual billing depends on provider plan.
  const cost = (tokensIn / 1_000_000) * 0.35 + (tokensOut / 1_000_000) * 1.4;
  return Number(cost.toFixed(5));
}

async function loadCounts(caller: AuthenticatedCaller, dateKey: string): Promise<UsageCounts> {
  const docId = usageDocId(caller.uid, dateKey);
  const cached = memoryUsageCache.get(docId) ?? emptyCounts();
  const doc = await firestoreGetDoc(`aiUsage/${docId}`, caller.idToken).catch(() => null);
  const merged = mergeCounts(cached, parseCountsFromDoc(doc));
  memoryUsageCache.set(docId, merged);
  return merged;
}

export async function assertAiQuota(
  caller: AuthenticatedCaller,
  kind: AiUsageKind
): Promise<void> {
  const dateKey = utcDateKey();
  const counts = await loadCounts(caller, dateKey);
  const limit = AI_DAILY_LIMITS[kind];
  if (counts[kind] >= limit) {
    throw new AiQuotaError(kind, limit);
  }
}

export async function recordAiUsage(
  caller: AuthenticatedCaller,
  kind: AiUsageKind,
  tokensIn = 0,
  tokensOut = 0
): Promise<void> {
  const dateKey = utcDateKey();
  const docId = usageDocId(caller.uid, dateKey);
  const counts = await loadCounts(caller, dateKey);
  const updated: UsageCounts = {
    ...counts,
    [kind]: counts[kind] + 1,
    tokensIn: counts.tokensIn + Math.max(0, Math.floor(tokensIn)),
    tokensOut: counts.tokensOut + Math.max(0, Math.floor(tokensOut)),
  };
  memoryUsageCache.set(docId, updated);

  await firestoreCommitWrites(
    [
      {
        type: 'set',
        docPath: `aiUsage/${docId}`,
        data: {
          id: docId,
          ownerUid: caller.uid,
          dateKey,
          assistant: updated.assistant,
          search: updated.search,
          recap: updated.recap,
          actions: updated.actions,
          insights: updated.insights,
          embedding: updated.embedding,
          translation: updated.translation,
          transcription: updated.transcription,
          estimatedInputTokens: updated.tokensIn,
          estimatedOutputTokens: updated.tokensOut,
          updatedAt: SERVER_TIMESTAMP,
        },
      },
    ],
    caller.idToken
  );
}

export function recordAiUsageBestEffort(
  caller: AuthenticatedCaller,
  kind: AiUsageKind,
  tokensIn = 0,
  tokensOut = 0
): void {
  void recordAiUsage(caller, kind, tokensIn, tokensOut).catch(() => undefined);
}

export async function assertAndTrackAiUsage(
  caller: AuthenticatedCaller,
  kind: AiUsageKind,
  tokensIn = 0,
  tokensOut = 0
): Promise<void> {
  await assertAiQuota(caller, kind);
  await recordAiUsage(caller, kind, tokensIn, tokensOut).catch(() => undefined);
}

export async function getAiUsageSummary(caller: AuthenticatedCaller): Promise<AiUsageSummary> {
  const dateKey = utcDateKey();
  const counts = await loadCounts(caller, dateKey);
  const resetDate = new Date();
  resetDate.setUTCHours(24, 0, 0, 0);

  return {
    dateKey,
    counts: {
      assistant: counts.assistant,
      search: counts.search,
      recap: counts.recap,
      actions: counts.actions,
      insights: counts.insights,
      embedding: counts.embedding,
      translation: counts.translation,
      transcription: counts.transcription,
    },
    limits: { ...AI_DAILY_LIMITS },
    estimatedTokensIn: counts.tokensIn,
    estimatedTokensOut: counts.tokensOut,
    estimatedCostUsd: estimateCostUsd(counts.tokensIn, counts.tokensOut),
    resetAtUtc: resetDate.toISOString(),
  };
}
