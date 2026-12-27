import crypto from 'node:crypto';
import type { AuthenticatedCaller } from '../middleware/auth.ts';
import {
  DELETE_FIELD,
  firestoreCommitWrites,
  firestoreGetDoc,
  firestoreRunQuery,
  SERVER_TIMESTAMP,
  type FirestoreBatchOp,
} from './firestoreRest.ts';
import {
  estimateTokens,
  isGeminiConfigured,
  transcribeAudioWithGemini,
  translateMessageWithGemini,
} from './geminiClient.ts';
import { assertAiQuota, recordAiUsageBestEffort } from './aiUsageService.ts';
import { reconcileDeletedSources } from './memoryEngine.ts';
import {
  ALLOWED_DISAPPEARING_SECONDS,
  TRANSLATION_LANGUAGES,
} from '../../src/lib/validation/primitives.ts';

export class AdvancedMessagingError extends Error {
  readonly statusCode: number;
  constructor(message: string, statusCode = 400) {
    super(message);
    this.name = 'AdvancedMessagingError';
    this.statusCode = statusCode;
  }
}

const MAX_TRANSCRIBE_BYTES = 10 * 1024 * 1024;
const LANGUAGE_LABELS = new Map<string, string>(
  TRANSLATION_LANGUAGES.map((l) => [l.code, l.label])
);

function parseTimestampMs(raw: unknown): number {
  if (typeof raw === 'number' && Number.isFinite(raw)) return raw;
  if (typeof raw === 'string' && raw.trim()) {
    const parsed = Date.parse(raw);
    return Number.isFinite(parsed) ? parsed : 0;
  }
  return 0;
}

function isMessageExpired(msg: Record<string, unknown>, nowMs = Date.now()): boolean {
  const expiresMs = parseTimestampMs(msg.expiresAt);
  return expiresMs > 0 && nowMs >= expiresMs;
}

function makeMessageId(): string {
  return `msg_${crypto.randomBytes(8).toString('hex')}`;
}

async function assertActiveMembershipAndConv(
  caller: AuthenticatedCaller,
  conversationId: string
): Promise<{
  conv: Record<string, unknown>;
  membership: Record<string, unknown>;
  callerDoc: Record<string, unknown>;
}> {
  const [callerDoc, membership, conv] = await Promise.all([
    firestoreGetDoc(`users/${caller.uid}`, caller.idToken),
    firestoreGetDoc(`conversationMembers/${conversationId}_${caller.uid}`, caller.idToken),
    firestoreGetDoc(`conversations/${conversationId}`, caller.idToken),
  ]);

  if (!callerDoc || callerDoc.accountStatus !== 'active') {
    throw new AdvancedMessagingError('An active account is required.', 403);
  }
  if (!membership || membership.membershipStatus !== 'active') {
    throw new AdvancedMessagingError('You are not an active member of this conversation.', 403);
  }
  if (!conv || conv.status !== 'active') {
    throw new AdvancedMessagingError('This conversation is no longer active.', 404);
  }

  return { conv, membership, callerDoc };
}

function isAllowedFirebaseStorageUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return false;
    return (
      parsed.hostname === 'firebasestorage.googleapis.com' ||
      parsed.hostname.endsWith('.firebasestorage.app') ||
      parsed.hostname === 'storage.googleapis.com'
    );
  } catch {
    return false;
  }
}

export async function translateConversationMessage(
  caller: AuthenticatedCaller,
  params: {
    conversationId: string;
    messageId: string;
    targetLanguage: string;
    forceRefresh?: boolean;
  }
): Promise<{
  translation: {
    messageId: string;
    conversationId: string;
    targetLanguage: string;
    sourceLanguage: string;
    translatedText: string;
    alreadyInTarget: boolean;
    provider: 'gemini';
    cached: boolean;
  };
}> {
  const label = LANGUAGE_LABELS.get(params.targetLanguage);
  if (!label) {
    throw new AdvancedMessagingError('Unsupported target language.', 400);
  }

  await assertActiveMembershipAndConv(caller, params.conversationId);

  const msg = await firestoreGetDoc(
    `conversations/${params.conversationId}/messages/${params.messageId}`,
    caller.idToken
  );
  if (!msg) {
    throw new AdvancedMessagingError('Message not found.', 404);
  }
  if (msg.deleted || isMessageExpired(msg)) {
    throw new AdvancedMessagingError('Deleted or expired messages cannot be translated.', 410);
  }

  const deletedFor = Array.isArray(msg.deletedForUids) ? (msg.deletedForUids as string[]) : [];
  if (deletedFor.includes(caller.uid)) {
    throw new AdvancedMessagingError('Message is unavailable.', 404);
  }

  const originalText = String(msg.text || msg.transcriptionText || '').trim();
  if (!originalText) {
    throw new AdvancedMessagingError('This message has no text content to translate.', 400);
  }

  const cachePath = `conversations/${params.conversationId}/messages/${params.messageId}/translations/${params.targetLanguage}`;
  if (!params.forceRefresh) {
    const existing = await firestoreGetDoc(cachePath, caller.idToken).catch(() => null);
    if (existing && typeof existing.translatedText === 'string' && existing.translatedText.trim()) {
      return {
        translation: {
          messageId: params.messageId,
          conversationId: params.conversationId,
          targetLanguage: params.targetLanguage,
          sourceLanguage: String(existing.sourceLanguage || 'Unknown'),
          translatedText: existing.translatedText,
          alreadyInTarget: Boolean(existing.alreadyInTarget),
          provider: 'gemini',
          cached: true,
        },
      };
    }
  }

  if (!isGeminiConfigured()) {
    throw new AdvancedMessagingError(
      'Translation is temporarily unavailable. Please try again later.',
      503
    );
  }

  await assertAiQuota(caller, 'translation');

  const res = await translateMessageWithGemini({
    text: originalText,
    targetLanguageCode: params.targetLanguage,
    targetLanguageLabel: label,
  });

  recordAiUsageBestEffort(
    caller,
    'translation',
    estimateTokens(originalText),
    estimateTokens(res.translatedText)
  );

  // Cache translation separately so the original message is NEVER overwritten.
  await firestoreCommitWrites(
    [
      {
        type: 'set',
        docPath: cachePath,
        data: {
          messageId: params.messageId,
          conversationId: params.conversationId,
          targetLanguage: params.targetLanguage,
          sourceLanguage: res.sourceLanguage,
          translatedText: res.translatedText,
          alreadyInTarget: res.alreadyInTarget,
          provider: 'gemini',
          translatedByUid: caller.uid,
          updatedAt: SERVER_TIMESTAMP,
        },
      },
    ],
    caller.idToken
  ).catch(() => undefined);

  return {
    translation: {
      messageId: params.messageId,
      conversationId: params.conversationId,
      targetLanguage: params.targetLanguage,
      sourceLanguage: res.sourceLanguage,
      translatedText: res.translatedText,
      alreadyInTarget: res.alreadyInTarget,
      provider: 'gemini',
      cached: false,
    },
  };
}

export async function transcribeVoiceMessage(
  caller: AuthenticatedCaller,
  params: {
    conversationId: string;
    messageId: string;
    forceRetry?: boolean;
  }
): Promise<{
  status: 'completed' | 'failed';
  transcriptionText: string;
  transcriptionLanguage: string;
  cached: boolean;
}> {
  await assertActiveMembershipAndConv(caller, params.conversationId);

  const msgPath = `conversations/${params.conversationId}/messages/${params.messageId}`;
  const msg = await firestoreGetDoc(msgPath, caller.idToken);
  if (!msg) {
    throw new AdvancedMessagingError('Message not found.', 404);
  }
  if (msg.deleted || isMessageExpired(msg)) {
    throw new AdvancedMessagingError('Deleted or expired voice notes cannot be transcribed.', 410);
  }
  if (msg.type !== 'voice' && msg.type !== 'audio') {
    throw new AdvancedMessagingError('Only voice notes and audio messages can be transcribed.', 400);
  }

  if (
    !params.forceRetry &&
    msg.transcriptionStatus === 'completed' &&
    typeof msg.transcriptionText === 'string' &&
    msg.transcriptionText.trim()
  ) {
    return {
      status: 'completed',
      transcriptionText: msg.transcriptionText,
      transcriptionLanguage: String(msg.transcriptionLanguage || 'Auto-detected'),
      cached: true,
    };
  }

  if (!isGeminiConfigured()) {
    throw new AdvancedMessagingError(
      'Voice transcription is temporarily unavailable. Please try again later.',
      503
    );
  }

  const attachment = msg.attachment as Record<string, unknown> | undefined;
  const attachmentId = typeof attachment?.attachmentId === 'string' ? attachment.attachmentId : '';
  if (!attachmentId) {
    throw new AdvancedMessagingError('Audio attachment reference is missing.', 400);
  }

  const attDoc = await firestoreGetDoc(
    `conversations/${params.conversationId}/attachments/${attachmentId}`,
    caller.idToken
  );
  if (!attDoc) {
    throw new AdvancedMessagingError('Audio attachment payload could not be loaded.', 404);
  }

  // Mark processing state
  await firestoreCommitWrites(
    [
      {
        type: 'update',
        docPath: msgPath,
        data: {
          transcriptionStatus: 'processing',
          transcriptionError: '',
          transcriptionUpdatedAt: SERVER_TIMESTAMP,
          updatedAt: SERVER_TIMESTAMP,
        },
      },
    ],
    caller.idToken
  ).catch(() => undefined);

  try {
    let base64Audio = '';
    let mimeType = String(attDoc.mimeType || attachment?.mimeType || 'audio/webm');

    if (typeof attDoc.dataUrl === 'string' && attDoc.dataUrl.startsWith('data:')) {
      const commaIdx = attDoc.dataUrl.indexOf(',');
      if (commaIdx === -1) throw new Error('Malformed encoded audio payload.');
      const header = attDoc.dataUrl.slice(5, commaIdx);
      const parsedMime = header.split(';')[0].trim().toLowerCase();
      if (parsedMime) mimeType = parsedMime;
      base64Audio = attDoc.dataUrl.slice(commaIdx + 1);
    } else if (typeof attDoc.downloadUrl === 'string' && isAllowedFirebaseStorageUrl(attDoc.downloadUrl)) {
      const resp = await fetch(attDoc.downloadUrl, {
        signal: AbortSignal.timeout(15_000),
      });
      if (!resp.ok) throw new Error(`Unable to fetch stored audio (${resp.status}).`);
      const buf = Buffer.from(await resp.arrayBuffer());
      if (buf.byteLength > MAX_TRANSCRIBE_BYTES) {
        throw new Error('Audio exceeds 10 MB transcription limit.');
      }
      base64Audio = buf.toString('base64');
    } else {
      throw new Error('Audio payload is not accessible for transcription.');
    }

    if (!base64Audio) {
      throw new Error('Audio payload is empty.');
    }

    await assertAiQuota(caller, 'transcription');
    const result = await transcribeAudioWithGemini({ base64Audio, mimeType });
    recordAiUsageBestEffort(
      caller,
      'transcription',
      Math.max(100, Math.ceil(base64Audio.length / 400)),
      estimateTokens(result.text)
    );

    await firestoreCommitWrites(
      [
        {
          type: 'update',
          docPath: msgPath,
          data: {
            transcriptionStatus: 'completed',
            transcriptionText: result.text.slice(0, 8000),
            transcriptionLanguage: result.language.slice(0, 32),
            transcriptionError: '',
            transcriptionUpdatedAt: SERVER_TIMESTAMP,
            updatedAt: SERVER_TIMESTAMP,
          },
        },
      ],
      caller.idToken
    );

    return {
      status: 'completed',
      transcriptionText: result.text,
      transcriptionLanguage: result.language,
      cached: false,
    };
  } catch (err) {
    const errMsg = (err instanceof Error ? err.message : 'Transcription failed.').slice(0, 280);
    await firestoreCommitWrites(
      [
        {
          type: 'update',
          docPath: msgPath,
          data: {
            transcriptionStatus: 'failed',
            transcriptionError: errMsg,
            transcriptionUpdatedAt: SERVER_TIMESTAMP,
            updatedAt: SERVER_TIMESTAMP,
          },
        },
      ],
      caller.idToken
    ).catch(() => undefined);

    throw new AdvancedMessagingError(errMsg, 502);
  }
}

export async function sweepExpiredMessagesForConversation(
  caller: AuthenticatedCaller,
  conversationId: string
): Promise<{ expiredCount: number; cleanedMessageIds: string[] }> {
  await assertActiveMembershipAndConv(caller, conversationId);

  const rows = await firestoreRunQuery(
    {
      from: [{ collectionId: 'messages' }],
      orderBy: [{ field: { fieldPath: 'createdAt' }, direction: 'DESCENDING' }],
      limit: 120,
    },
    caller.idToken,
    `conversations/${conversationId}`
  );

  const nowMs = Date.now();
  const expiredMsgs = rows.filter((m) => !m.deleted && isMessageExpired(m, nowMs));
  if (expiredMsgs.length === 0) {
    return { expiredCount: 0, cleanedMessageIds: [] };
  }

  const ops: FirestoreBatchOp[] = [];
  const cleanedIds: string[] = [];

  for (const msg of expiredMsgs.slice(0, 40)) {
    const msgId = String(msg.id ?? msg._id ?? '');
    if (!msgId) continue;
    cleanedIds.push(msgId);

    // Clear message content, attachment ref, link preview, reply snippet, pin & transcription.
    ops.push({
      type: 'update',
      docPath: `conversations/${conversationId}/messages/${msgId}`,
      data: {
        text: '',
        attachment: DELETE_FIELD,
        linkPreview: DELETE_FIELD,
        replyPreview: DELETE_FIELD,
        transcriptionText: DELETE_FIELD,
        transcriptionLanguage: DELETE_FIELD,
        transcriptionStatus: DELETE_FIELD,
        transcriptionError: DELETE_FIELD,
        transcriptionUpdatedAt: DELETE_FIELD,
        pinned: false,
        pinnedAt: DELETE_FIELD,
        pinnedBy: '',
        deleted: true,
        deletionType: 'expired',
        deletedAt: SERVER_TIMESTAMP,
        memoryInvalidated: true,
        updatedAt: SERVER_TIMESTAMP,
      },
    });

    // If caller uploaded the attachment payload in Firestore, delete its document too
    const att = msg.attachment as Record<string, unknown> | undefined;
    const attId = typeof att?.attachmentId === 'string' ? att.attachmentId : '';
    if (attId && msg.senderId === caller.uid) {
      ops.push({
        type: 'delete',
        docPath: `conversations/${conversationId}/attachments/${attId}`,
      });
    }
  }

  if (ops.length > 0) {
    await firestoreCommitWrites(ops, caller.idToken);
    // Invalidate/review any Conversation Memory entries that cited expired messages
    void reconcileDeletedSources(caller, {
      conversationId,
      messageIds: cleanedIds,
    }).catch(() => undefined);
  }

  return { expiredCount: cleanedIds.length, cleanedMessageIds: cleanedIds };
}

export async function deliverDueScheduledMessagesForCaller(
  caller: AuthenticatedCaller,
  targetScheduledId?: string
): Promise<{
  delivered: Array<{ scheduledId: string; messageId: string; status: 'sent' | 'failed'; error?: string }>;
}> {
  const rows = await firestoreRunQuery(
    {
      from: [{ collectionId: 'scheduledMessages' }],
      where: {
        fieldFilter: {
          field: { fieldPath: 'ownerUid' },
          op: 'EQUAL',
          value: { stringValue: caller.uid },
        },
      },
      limit: 40,
    },
    caller.idToken
  );

  const nowMs = Date.now();
  const due = rows.filter((row) => {
    const id = String(row.id ?? row._id ?? '');
    if (targetScheduledId && id !== targetScheduledId) return false;
    const status = String(row.status ?? '');
    const attempts = typeof row.attempts === 'number' ? row.attempts : 0;
    if (status === 'sent' || status === 'cancelled' || status === 'sending') return false;
    if (status === 'failed' && attempts >= 3 && !targetScheduledId) return false;
    const scheduledMs = parseTimestampMs(row.scheduledAtUtc);
    return scheduledMs > 0 && scheduledMs <= nowMs;
  });

  const results: Array<{
    scheduledId: string;
    messageId: string;
    status: 'sent' | 'failed';
    error?: string;
  }> = [];

  for (const job of due.slice(0, 10)) {
    const scheduledId = String(job.id ?? job._id ?? '');
    const convId = String(job.conversationId ?? '');
    const text = String(job.text ?? '').trim();
    const idempotencyKey = String(job.idempotencyKey ?? '');
    const attempts = typeof job.attempts === 'number' ? job.attempts : 0;
    const jobPath = `scheduledMessages/${scheduledId}`;

    if (!scheduledId || !convId || !text) continue;

    // Deterministic message ID from idempotencyKey guarantees duplicate prevention on retry
    const deterministicMsgId =
      idempotencyKey.length >= 8
        ? `msg_sch_${crypto.createHash('sha256').update(idempotencyKey).digest('hex').slice(0, 16)}`
        : makeMessageId();

    try {
      // Transition to sending first
      await firestoreCommitWrites(
        [
          {
            type: 'update',
            docPath: jobPath,
            data: {
              status: 'sending',
              attempts: attempts + 1,
              updatedAt: SERVER_TIMESTAMP,
            },
          },
        ],
        caller.idToken
      );

      // Re-verify active conversation membership, block status & group posting permission at delivery time
      const { conv, membership } = await assertActiveMembershipAndConv(caller, convId);
      if (conv.type === 'direct') {
        const peerA = String(conv.participantA ?? '');
        const peerB = String(conv.participantB ?? '');
        const [b1, b2] = await Promise.all([
          firestoreGetDoc(`blocks/${peerA}_${peerB}`, caller.idToken).catch(() => null),
          firestoreGetDoc(`blocks/${peerB}_${peerA}`, caller.idToken).catch(() => null),
        ]);
        if (b1 || b2) {
          throw new Error('Cannot deliver scheduled message because a block is active.');
        }
      } else if (
        conv.onlyAdminsCanPost === true &&
        membership.role !== 'owner' &&
        membership.role !== 'admin'
      ) {
        throw new Error('Only group owners and administrators can currently post in this group.');
      }

      // Check idempotency: if message already exists, just finalize job as sent
      const existingMsg = await firestoreGetDoc(
        `conversations/${convId}/messages/${deterministicMsgId}`,
        caller.idToken
      ).catch(() => null);

      const disappearingSec =
        typeof conv.disappearingDurationSec === 'number' &&
        ALLOWED_DISAPPEARING_SECONDS.has(conv.disappearingDurationSec)
          ? conv.disappearingDurationSec
          : null;

      if (!existingMsg) {
        const msgData: Record<string, unknown> = {
          id: deterministicMsgId,
          conversationId: convId,
          senderId: caller.uid,
          type: 'text',
          text: text.slice(0, 4000),
          edited: false,
          deleted: false,
          deletedForUids: [],
          memoryInvalidated: false,
          createdAt: SERVER_TIMESTAMP,
          updatedAt: SERVER_TIMESTAMP,
        };
        if (disappearingSec) {
          msgData.disappearingDurationSec = disappearingSec;
          msgData.expiresAt = new Date(Date.now() + disappearingSec * 1000);
        }

        await firestoreCommitWrites(
          [
            {
              type: 'set',
              docPath: `conversations/${convId}/messages/${deterministicMsgId}`,
              data: msgData,
            },
            {
              type: 'update',
              docPath: `conversations/${convId}`,
              data: {
                lastMessageId: deterministicMsgId,
                lastMessagePreview: text.slice(0, 240),
                lastMessageSenderId: caller.uid,
                lastMessageAt: SERVER_TIMESTAMP,
                updatedAt: SERVER_TIMESTAMP,
              },
            },
            {
              type: 'update',
              docPath: jobPath,
              data: {
                status: 'sent',
                sentMessageId: deterministicMsgId,
                lastError: '',
                updatedAt: SERVER_TIMESTAMP,
              },
            },
          ],
          caller.idToken
        );
      } else {
        await firestoreCommitWrites(
          [
            {
              type: 'update',
              docPath: jobPath,
              data: {
                status: 'sent',
                sentMessageId: deterministicMsgId,
                lastError: '',
                updatedAt: SERVER_TIMESTAMP,
              },
            },
          ],
          caller.idToken
        );
      }

      results.push({ scheduledId, messageId: deterministicMsgId, status: 'sent' });
    } catch (err) {
      const errMsg = (err instanceof Error ? err.message : 'Scheduled delivery failed.').slice(0, 280);
      await firestoreCommitWrites(
        [
          {
            type: 'update',
            docPath: jobPath,
            data: {
              status: 'failed',
              lastError: errMsg,
              updatedAt: SERVER_TIMESTAMP,
            },
          },
        ],
        caller.idToken
      ).catch(() => undefined);

      results.push({ scheduledId, messageId: '', status: 'failed', error: errMsg });
    }
  }

  return { delivered: results };
}

export interface WhisperOpenResult {
  messageId: string;
  conversationId: string;
  policy: 'once' | 'timed' | 'expiry';
  text: string;
  attachment?: {
    attachmentId: string;
    kind: string;
    fileName: string;
    mimeType: string;
    sizeBytes: number;
    downloadUrl?: string;
    thumbnailDataUrl?: string;
  };
  viewSeconds?: number;
  remainingSeconds?: number;
  consumedNow: boolean;
  isSender: boolean;
}

function buildExpiredWhisperCleanupOp(
  conversationId: string,
  messageId: string,
  msg: Record<string, unknown>,
  nextOpenedUids?: string[]
): FirestoreBatchOp[] {
  const ops: FirestoreBatchOp[] = [
    {
      type: 'update',
      docPath: `conversations/${conversationId}/messages/${messageId}`,
      data: {
        text: '',
        attachment: DELETE_FIELD,
        linkPreview: DELETE_FIELD,
        replyPreview: DELETE_FIELD,
        transcriptionText: DELETE_FIELD,
        transcriptionLanguage: DELETE_FIELD,
        transcriptionStatus: DELETE_FIELD,
        transcriptionError: DELETE_FIELD,
        transcriptionUpdatedAt: DELETE_FIELD,
        pinned: false,
        pinnedAt: DELETE_FIELD,
        pinnedBy: '',
        ...(nextOpenedUids ? { whisperOpenedByUids: nextOpenedUids } : {}),
        deleted: true,
        deletionType: 'expired',
        deletedAt: SERVER_TIMESTAMP,
        memoryInvalidated: true,
        updatedAt: SERVER_TIMESTAMP,
      },
    },
  ];
  const att = msg.attachment as Record<string, unknown> | undefined;
  const attId = typeof att?.attachmentId === 'string' ? att.attachmentId : '';
  if (attId) {
    ops.push({
      type: 'delete',
      docPath: `conversations/${conversationId}/attachments/${attId}`,
    });
  }
  return ops;
}

export async function openWhisperMessage(
  caller: AuthenticatedCaller,
  params: { conversationId: string; messageId: string }
): Promise<WhisperOpenResult> {
  const { conv } = await assertActiveMembershipAndConv(caller, params.conversationId);

  if (conv.type === 'direct') {
    const pA = String(conv.participantA ?? '');
    const pB = String(conv.participantB ?? '');
    const peerUid = pA === caller.uid ? pB : pA;
    if (peerUid) {
      const [b1, b2] = await Promise.all([
        firestoreGetDoc(`blocks/${caller.uid}_${peerUid}`, caller.idToken).catch(() => null),
        firestoreGetDoc(`blocks/${peerUid}_${caller.uid}`, caller.idToken).catch(() => null),
      ]);
      if (b1 || b2) {
        throw new AdvancedMessagingError('This message is not available.', 403);
      }
    }
  }

  const msgPath = `conversations/${params.conversationId}/messages/${params.messageId}`;
  const msg = await firestoreGetDoc(msgPath, caller.idToken);
  if (!msg || msg.deleted === true) {
    throw new AdvancedMessagingError('This Whisper message has expired and is no longer available.', 410);
  }
  if (msg.isWhisper !== true) {
    throw new AdvancedMessagingError('Message is not a Whisper message.', 400);
  }

  const nowMs = Date.now();
  if (isMessageExpired(msg, nowMs)) {
    const cleanupOps = buildExpiredWhisperCleanupOp(params.conversationId, params.messageId, msg);
    await firestoreCommitWrites(cleanupOps, caller.idToken).catch(() => undefined);
    throw new AdvancedMessagingError('This Whisper message has expired.', 410);
  }

  const senderId = String(msg.senderId ?? '');
  const isSender = senderId === caller.uid;
  const rawPolicy = String(msg.whisperPolicy ?? 'once');
  const policy: 'once' | 'timed' | 'expiry' =
    rawPolicy === 'timed' || rawPolicy === 'expiry' ? rawPolicy : 'once';
  const openedBy = Array.isArray(msg.whisperOpenedByUids)
    ? (msg.whisperOpenedByUids.filter((u) => typeof u === 'string') as string[])
    : [];
  const rawViewSec = Number(msg.whisperViewSeconds ?? 10);
  const viewSeconds = Math.max(3, Math.min(60, Number.isFinite(rawViewSec) ? Math.round(rawViewSec) : 10));

  const nextOpened = openedBy.includes(caller.uid) ? openedBy : [...openedBy, caller.uid];

  if (!isSender && policy === 'once' && openedBy.length > 0 && openedBy.includes(caller.uid)) {
    throw new AdvancedMessagingError('This Whisper message was already opened and cleared.', 410);
  }
  if (!isSender && policy === 'timed' && openedBy.includes(caller.uid)) {
    throw new AdvancedMessagingError('This timed Whisper message has already been viewed.', 410);
  }

  const att =
    msg.attachment && typeof msg.attachment === 'object'
      ? (msg.attachment as Record<string, unknown>)
      : null;

  let resolvedDownloadUrl: string | undefined =
    typeof att?.downloadUrl === 'string' && att.downloadUrl ? att.downloadUrl : undefined;
  const attId = typeof att?.attachmentId === 'string' ? att.attachmentId : '';
  if (att && !resolvedDownloadUrl && attId) {
    const attDoc = await firestoreGetDoc(
      `conversations/${params.conversationId}/attachments/${attId}`,
      caller.idToken
    ).catch(() => null);
    if (attDoc && typeof attDoc.downloadUrl === 'string' && attDoc.downloadUrl) {
      resolvedDownloadUrl = attDoc.downloadUrl;
    } else if (attDoc && typeof attDoc.dataUrl === 'string' && attDoc.dataUrl) {
      resolvedDownloadUrl = attDoc.dataUrl;
    }
  }

  const payload: WhisperOpenResult = {
    messageId: params.messageId,
    conversationId: params.conversationId,
    policy,
    text: String(msg.text ?? ''),
    ...(att
      ? {
          attachment: {
            attachmentId: attId,
            kind: String(att.kind ?? 'image'),
            fileName: String(att.fileName ?? 'image'),
            mimeType: String(att.mimeType ?? 'image/jpeg'),
            sizeBytes: Number(att.sizeBytes ?? 0),
            ...(resolvedDownloadUrl ? { downloadUrl: resolvedDownloadUrl } : {}),
            ...(typeof att.thumbnailDataUrl === 'string'
              ? { thumbnailDataUrl: att.thumbnailDataUrl }
              : {}),
          },
        }
      : {}),
    ...(policy === 'timed' ? { viewSeconds } : {}),
    ...(policy === 'expiry' && msg.expiresAt
      ? { remainingSeconds: Math.max(1, Math.ceil((parseTimestampMs(msg.expiresAt) - nowMs) / 1000)) }
      : {}),
    consumedNow: false,
    isSender,
  };

  if (!isSender) {
    if (policy === 'once') {
      // First record open (so rules Action 2b verifies whisperOpenedByUids.size() > 0), then clear content
      await firestoreCommitWrites(
        [
          {
            type: 'update',
            docPath: msgPath,
            data: {
              whisperOpenedByUids: nextOpened,
              updatedAt: SERVER_TIMESTAMP,
            },
          },
        ],
        caller.idToken
      );
      await firestoreCommitWrites(
        buildExpiredWhisperCleanupOp(params.conversationId, params.messageId, msg, nextOpened),
        caller.idToken
      ).catch(() => undefined);
      payload.consumedNow = true;
    } else {
      await firestoreCommitWrites(
        [
          {
            type: 'update',
            docPath: msgPath,
            data: {
              whisperOpenedByUids: nextOpened,
              updatedAt: SERVER_TIMESTAMP,
            },
          },
        ],
        caller.idToken
      );
    }
  }

  return payload;
}

export async function cleanupWhisperMessages(
  caller: AuthenticatedCaller,
  params: { conversationId: string; messageId?: string }
): Promise<{ cleanedCount: number; cleanedMessageIds: string[] }> {
  await assertActiveMembershipAndConv(caller, params.conversationId);
  const nowMs = Date.now();

  if (params.messageId) {
    const msg = await firestoreGetDoc(
      `conversations/${params.conversationId}/messages/${params.messageId}`,
      caller.idToken
    );
    if (!msg || msg.deleted === true || msg.isWhisper !== true) {
      return { cleanedCount: 0, cleanedMessageIds: [] };
    }
    const openedBy = Array.isArray(msg.whisperOpenedByUids) ? msg.whisperOpenedByUids : [];
    const policy = String(msg.whisperPolicy ?? 'once');
    const shouldExpire =
      isMessageExpired(msg, nowMs) ||
      ((policy === 'once' || policy === 'timed') && openedBy.length > 0);
    if (!shouldExpire) {
      return { cleanedCount: 0, cleanedMessageIds: [] };
    }
    await firestoreCommitWrites(
      buildExpiredWhisperCleanupOp(params.conversationId, params.messageId, msg),
      caller.idToken
    );
    return { cleanedCount: 1, cleanedMessageIds: [params.messageId] };
  }

  const rows = await firestoreRunQuery(
    {
      from: [{ collectionId: 'messages' }],
      orderBy: [{ field: { fieldPath: 'createdAt' }, direction: 'DESCENDING' }],
      limit: 120,
    },
    caller.idToken,
    `conversations/${params.conversationId}`
  );

  const ops: FirestoreBatchOp[] = [];
  const cleanedIds: string[] = [];
  for (const m of rows) {
    if (m.deleted === true || m.isWhisper !== true) continue;
    const msgId = String(m.id ?? m._id ?? '');
    if (!msgId) continue;
    const openedBy = Array.isArray(m.whisperOpenedByUids) ? m.whisperOpenedByUids : [];
    const policy = String(m.whisperPolicy ?? 'once');
    if (
      isMessageExpired(m, nowMs) ||
      ((policy === 'once' || policy === 'timed') && openedBy.length > 0)
    ) {
      cleanedIds.push(msgId);
      ops.push(...buildExpiredWhisperCleanupOp(params.conversationId, msgId, m));
    }
  }

  if (ops.length > 0) {
    await firestoreCommitWrites(ops.slice(0, 60), caller.idToken);
  }
  return { cleanedCount: cleanedIds.length, cleanedMessageIds: cleanedIds };
}

export async function openRevealMessage(
  caller: AuthenticatedCaller,
  params: { conversationId: string; messageId: string }
): Promise<{ messageId: string; text: string; revealOnce: boolean; revealedBefore: boolean }> {
  await assertActiveMembershipAndConv(caller, params.conversationId);
  const msgPath = `conversations/${params.conversationId}/messages/${params.messageId}`;
  const msg = await firestoreGetDoc(msgPath, caller.idToken);
  if (!msg || msg.deleted === true) {
    throw new AdvancedMessagingError('This message is no longer available.', 410);
  }
  if (msg.isReveal !== true) {
    throw new AdvancedMessagingError('Message is not a reveal message.', 400);
  }
  if (isMessageExpired(msg, Date.now())) {
    throw new AdvancedMessagingError('This message has expired.', 410);
  }

  const isSender = String(msg.senderId ?? '') === caller.uid;
  const revealOnce = msg.revealOnce === true;
  const openedBy = Array.isArray(msg.revealOpenedByUids)
    ? (msg.revealOpenedByUids.filter((u) => typeof u === 'string') as string[])
    : [];
  const revealedBefore = openedBy.includes(caller.uid);

  if (!isSender && revealOnce && revealedBefore) {
    throw new AdvancedMessagingError('This hidden message could only be revealed once.', 410);
  }

  if (!revealedBefore) {
    await firestoreCommitWrites(
      [
        {
          type: 'update',
          docPath: msgPath,
          data: {
            revealOpenedByUids: [...openedBy, caller.uid],
            updatedAt: SERVER_TIMESTAMP,
          },
        },
      ],
      caller.idToken
    ).catch(() => undefined);
  }

  return {
    messageId: params.messageId,
    text: String(msg.text ?? ''),
    revealOnce,
    revealedBefore,
  };
}
