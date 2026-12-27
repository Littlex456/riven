import crypto from 'node:crypto';
import type { AuthenticatedCaller } from '../middleware/auth.ts';
import type { DataExportCategoryId, DataExportFormat } from '../../src/types/domain.ts';
import {
  firestoreCommitWrites,
  firestoreGetDoc,
  firestoreRunQuery,
  SERVER_TIMESTAMP,
} from './firestoreRest.ts';
import {
  buildZipBuffer,
  cleanupExpiredExportArchives,
  deleteExportArchive,
  EXPORT_TTL_MS,
  renderReadableExportHtml,
  saveExportArchive,
  signExportDownloadToken,
} from './privacyArchive.ts';

const activeJobs = new Set<string>();

function sanitizeRecord<T>(raw: T): T {
  if (raw === null || raw === undefined) return raw;
  if (Array.isArray(raw)) {
    return raw.map((item) => sanitizeRecord(item)) as unknown as T;
  }
  if (typeof raw === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
      if (
        k === 'embedding' ||
        k === 'tokenRef' ||
        k === 'password' ||
        k === 'passwordHash' ||
        k === 'idToken' ||
        k === 'refreshToken' ||
        k === 'secret' ||
        k === 'fcmToken'
      ) {
        continue;
      }
      out[k] = sanitizeRecord(v);
    }
    return out as T;
  }
  return raw;
}

function isFutureIsoOrTimestamp(val: unknown): boolean {
  if (typeof val === 'string') {
    const ms = Date.parse(val);
    return Number.isFinite(ms) && ms > Date.now();
  }
  return false;
}

async function safeQuery(
  structuredQuery: Record<string, unknown>,
  idToken: string,
  parentSubPath = ''
): Promise<Array<Record<string, unknown>>> {
  try {
    return await firestoreRunQuery(structuredQuery, idToken, parentSubPath);
  } catch {
    return [];
  }
}

async function updateExportJob(
  jobId: string,
  idToken: string,
  patch: Record<string, unknown>
): Promise<void> {
  await firestoreCommitWrites(
    [
      {
        type: 'update',
        docPath: `dataExportJobs/${jobId}`,
        data: { ...patch, updatedAt: SERVER_TIMESTAMP },
      },
    ],
    idToken
  );
}

async function notifyExportReady(caller: AuthenticatedCaller, jobId: string): Promise<void> {
  const settings = await firestoreGetDoc(`userSettings/${caller.uid}`, caller.idToken).catch(() => null);
  if (settings && settings.notify_in_app === false) return;
  const notifId = `ntf_exp_${jobId.slice(-10)}`;
  await firestoreCommitWrites(
    [
      {
        type: 'set',
        docPath: `users/${caller.uid}/notifications/${notifId}`,
        data: {
          id: notifId,
          recipientUid: caller.uid,
          senderUid: caller.uid,
          type: 'ai_update',
          title: 'Data export ready',
          body: 'Your requested RIVEN data archive is ready to download for 24 hours.',
          conversationId: '',
          referenceId: jobId,
          read: false,
          createdAt: SERVER_TIMESTAMP,
        },
      },
    ],
    caller.idToken
  ).catch(() => undefined);
}

export async function createAndQueueDataExport(params: {
  caller: AuthenticatedCaller;
  selectedCategories: DataExportCategoryId[];
  format: DataExportFormat;
}): Promise<Record<string, unknown>> {
  cleanupExpiredExportArchives();
  const { caller, selectedCategories, format } = params;
  const jobId = `exp_${crypto.randomBytes(8).toString('hex')}`;
  const expiresAtIso = new Date(Date.now() + EXPORT_TTL_MS).toISOString();

  const jobDoc = {
    id: jobId,
    ownerUid: caller.uid,
    selectedCategories,
    format,
    status: 'requested',
    progress: 5,
    statusMessage: 'Queued for privacy-filtered collection...',
    fileSizeBytes: 0,
    storageRefKey: '',
    errorCode: '',
    errorMessage: '',
    expiresAt: expiresAtIso,
    createdAt: SERVER_TIMESTAMP,
    updatedAt: SERVER_TIMESTAMP,
  };

  await firestoreCommitWrites(
    [{ type: 'set', docPath: `dataExportJobs/${jobId}`, data: jobDoc }],
    caller.idToken
  );

  // Process asynchronously without blocking HTTP response
  setImmediate(() => {
    void processDataExportJob(caller, jobId, selectedCategories, format);
  });

  return {
    ...jobDoc,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
}

export async function processDataExportJob(
  caller: AuthenticatedCaller,
  jobId: string,
  categories: DataExportCategoryId[],
  format: DataExportFormat
): Promise<void> {
  if (activeJobs.has(jobId)) return;
  activeJobs.add(jobId);

  try {
    const existing = await firestoreGetDoc(`dataExportJobs/${jobId}`, caller.idToken);
    if (!existing || existing.status === 'cancelled') return;

    await updateExportJob(jobId, caller.idToken, {
      status: 'processing',
      progress: 12,
      statusMessage: 'Collecting authorized personal records...',
    });

    const catSet = new Set(categories);
    const sections: Record<string, unknown> = {};
    const stepSize = Math.max(5, Math.floor(72 / Math.max(1, catSet.size)));
    let progress = 12;

    if (catSet.has('identity_profile')) {
      const [publicProfile, privateInfo, privateProfile] = await Promise.all([
        firestoreGetDoc(`users/${caller.uid}`, caller.idToken).catch(() => null),
        firestoreGetDoc(`users/${caller.uid}/private/info`, caller.idToken).catch(() => null),
        firestoreGetDoc(`users/${caller.uid}/private/profile`, caller.idToken).catch(() => null),
      ]);
      sections.identity_profile = sanitizeRecord({
        uid: caller.uid,
        verifiedEmail: caller.email,
        publicProfile,
        privateAccountInfo: privateInfo,
        privateProfileDraft: privateProfile,
      });
      progress = Math.min(86, progress + stepSize);
      await updateExportJob(jobId, caller.idToken, { progress, statusMessage: 'Exported identity & profile...' });
    }

    if (catSet.has('settings_privacy')) {
      const settings = await firestoreGetDoc(`userSettings/${caller.uid}`, caller.idToken).catch(() => null);
      sections.settings_privacy = sanitizeRecord(settings ?? {});
      progress = Math.min(86, progress + stepSize);
    }

    if (catSet.has('interests')) {
      const interests = await safeQuery(
        { from: [{ collectionId: 'items' }], limit: 100 },
        caller.idToken,
        `userInterests/${caller.uid}`
      );
      sections.interests = sanitizeRecord(interests);
      progress = Math.min(86, progress + stepSize);
    }

    if (catSet.has('conversations_messages') || catSet.has('attachments_voice') || catSet.has('reactions_bookmarks_folders')) {
      const memberships = await safeQuery(
        {
          from: [{ collectionId: 'conversationMembers' }],
          where: { fieldFilter: { field: { fieldPath: 'userId' }, op: 'EQUAL', value: { stringValue: caller.uid } } },
          limit: 60,
        },
        caller.idToken
      );

      if (catSet.has('conversations_messages')) {
        const ownMessages: Array<Record<string, unknown>> = [];
        const convMeta: Array<Record<string, unknown>> = [];
        for (const m of memberships.slice(0, 25)) {
          const cid = typeof m.conversationId === 'string' ? m.conversationId : '';
          if (!cid) continue;
          const conv = await firestoreGetDoc(`conversations/${cid}`, caller.idToken).catch(() => null);
          if (conv) {
            convMeta.push({
              id: cid,
              type: conv.type,
              title: conv.title || 'Direct conversation',
              role: m.role,
              membershipStatus: m.membershipStatus,
              joinedAt: m.joinedAt,
            });
          }
          // Privacy policy: export only messages authored by this user (exclude other participants' private records)
          const msgs = await safeQuery(
            {
              from: [{ collectionId: 'messages' }],
              where: { fieldFilter: { field: { fieldPath: 'senderId' }, op: 'EQUAL', value: { stringValue: caller.uid } } },
              limit: 120,
            },
            caller.idToken,
            `conversations/${cid}`
          );
          for (const msg of msgs) {
            if (msg.deleted === true || msg.isWhisper === true) continue;
            ownMessages.push({
              conversationId: cid,
              id: msg.id ?? msg._id,
              type: msg.type,
              text: msg.text,
              createdAt: msg.createdAt,
              edited: Boolean(msg.edited),
              transcriptionText: msg.transcriptionText || undefined,
            });
          }
        }
        sections.conversations_messages = sanitizeRecord({
          conversations: convMeta,
          authoredMessages: ownMessages,
          privacyNotice: 'In shared conversations, only your participation metadata and messages you authored are exported.',
        });
      }

      if (catSet.has('attachments_voice')) {
        const attachmentMeta: Array<Record<string, unknown>> = [];
        for (const m of memberships.slice(0, 25)) {
          const cid = typeof m.conversationId === 'string' ? m.conversationId : '';
          if (!cid) continue;
          const atts = await safeQuery(
            {
              from: [{ collectionId: 'attachments' }],
              where: { fieldFilter: { field: { fieldPath: 'uploaderUid' }, op: 'EQUAL', value: { stringValue: caller.uid } } },
              limit: 100,
            },
            caller.idToken,
            `conversations/${cid}`
          );
          for (const att of atts) {
            attachmentMeta.push({
              conversationId: cid,
              fileName: att.fileName,
              mimeType: att.mimeType,
              sizeBytes: att.sizeBytes,
              createdAt: att.createdAt,
            });
          }
        }
        sections.attachments_voice = sanitizeRecord(attachmentMeta);
      }

      if (catSet.has('reactions_bookmarks_folders')) {
        const [bookmarks, folders, labels, assignments] = await Promise.all([
          safeQuery({ from: [{ collectionId: 'bookmarks' }], limit: 200 }, caller.idToken, `users/${caller.uid}`),
          safeQuery({ from: [{ collectionId: 'folders' }], limit: 50 }, caller.idToken, `userFolders/${caller.uid}`),
          safeQuery({ from: [{ collectionId: 'labels' }], limit: 50 }, caller.idToken, `userFolders/${caller.uid}`),
          safeQuery({ from: [{ collectionId: 'assignments' }], limit: 200 }, caller.idToken, `userFolders/${caller.uid}`),
        ]);
        sections.reactions_bookmarks_folders = sanitizeRecord({
          bookmarks,
          folders,
          labels,
          assignments,
        });
      }
      progress = Math.min(86, progress + stepSize);
      await updateExportJob(jobId, caller.idToken, { progress, statusMessage: 'Exported messaging & organization data...' });
    }

    if (catSet.has('communities')) {
      const memberships = await safeQuery(
        {
          from: [{ collectionId: 'userCommunities' }],
          where: { fieldFilter: { field: { fieldPath: 'uid' }, op: 'EQUAL', value: { stringValue: caller.uid } } },
          limit: 100,
        },
        caller.idToken
      );
      sections.communities = sanitizeRecord(memberships);
      progress = Math.min(86, progress + stepSize);
    }

    if (catSet.has('moments_active')) {
      const moments = await safeQuery(
        {
          from: [{ collectionId: 'moments' }],
          where: { fieldFilter: { field: { fieldPath: 'ownerUid' }, op: 'EQUAL', value: { stringValue: caller.uid } } },
          limit: 50,
        },
        caller.idToken
      );
      // Exclude expired or deleted Moments
      const activeOnly = moments.filter((m) => m.status === 'active' && isFutureIsoOrTimestamp(m.expiresAt));
      sections.moments_active = sanitizeRecord({
        note: 'Only currently active Moments within their 24-hour window are included.',
        activeMoments: activeOnly,
      });
      progress = Math.min(86, progress + stepSize);
    }

    if (catSet.has('ai_memory')) {
      const [memories, memorySources, recaps, aiConvs, aiInsights] = await Promise.all([
        safeQuery(
          {
            from: [{ collectionId: 'memories' }],
            where: { fieldFilter: { field: { fieldPath: 'ownerId' }, op: 'EQUAL', value: { stringValue: caller.uid } } },
            limit: 200,
          },
          caller.idToken
        ),
        safeQuery(
          {
            from: [{ collectionId: 'memorySources' }],
            where: { fieldFilter: { field: { fieldPath: 'ownerId' }, op: 'EQUAL', value: { stringValue: caller.uid } } },
            limit: 200,
          },
          caller.idToken
        ),
        safeQuery(
          {
            from: [{ collectionId: 'memoryRecaps' }],
            where: { fieldFilter: { field: { fieldPath: 'ownerId' }, op: 'EQUAL', value: { stringValue: caller.uid } } },
            limit: 50,
          },
          caller.idToken
        ),
        safeQuery(
          {
            from: [{ collectionId: 'aiConversations' }],
            where: { fieldFilter: { field: { fieldPath: 'ownerUid' }, op: 'EQUAL', value: { stringValue: caller.uid } } },
            limit: 50,
          },
          caller.idToken
        ),
        firestoreGetDoc(`aiInsights/${caller.uid}`, caller.idToken).catch(() => null),
      ]);
      sections.ai_memory = sanitizeRecord({
        personalMemories: memories.filter((m) => m.scope === 'personal' || m.ownerId === caller.uid),
        memorySources,
        recaps,
        aiConversations: aiConvs,
        insights: aiInsights,
      });
      progress = Math.min(86, progress + stepSize);
      await updateExportJob(jobId, caller.idToken, { progress, statusMessage: 'Exported AI & Conversation Memory...' });
    }

    if (catSet.has('tasks_scheduled')) {
      const scheduled = await safeQuery(
        {
          from: [{ collectionId: 'scheduledMessages' }],
          where: { fieldFilter: { field: { fieldPath: 'ownerUid' }, op: 'EQUAL', value: { stringValue: caller.uid } } },
          limit: 100,
        },
        caller.idToken
      );
      sections.tasks_scheduled = sanitizeRecord(scheduled);
      progress = Math.min(86, progress + stepSize);
    }

    if (catSet.has('calls')) {
      const history = await safeQuery(
        { from: [{ collectionId: 'items' }], limit: 150 },
        caller.idToken,
        `userCallHistory/${caller.uid}`
      );
      sections.calls = sanitizeRecord(history);
      progress = Math.min(86, progress + stepSize);
    }

    if (catSet.has('notifications_devices')) {
      const [notifications, devices] = await Promise.all([
        safeQuery({ from: [{ collectionId: 'notifications' }], limit: 150 }, caller.idToken, `users/${caller.uid}`),
        safeQuery({ from: [{ collectionId: 'devices' }], limit: 30 }, caller.idToken, `users/${caller.uid}`),
      ]);
      sections.notifications_devices = sanitizeRecord({ notifications, devices });
      progress = Math.min(86, progress + stepSize);
    }

    // Check cancellation before packaging
    const prePack = await firestoreGetDoc(`dataExportJobs/${jobId}`, caller.idToken);
    if (!prePack || prePack.status === 'cancelled') return;

    const generatedAtIso = new Date().toISOString();
    const expiresAtMs = Date.now() + EXPORT_TTL_MS;
    const expiresAtIso = new Date(expiresAtMs).toISOString();

    const jsonBundle = JSON.stringify(
      {
        exportId: jobId,
        accountUid: caller.uid,
        generatedAt: generatedAtIso,
        expiresAt: expiresAtIso,
        categories,
        privacyPolicyNotice: 'Excluded passwords, auth tokens, raw push tokens, other users’ private info, internal moderation logs, and expired Moments.',
        data: sections,
      },
      null,
      2
    );

    const htmlReport = renderReadableExportHtml({
      ownerUid: caller.uid,
      generatedAtIso,
      expiresAtIso,
      sections,
    });

    const ext = format === 'json' ? 'json' : format === 'html' ? 'html' : 'zip';
    const fileName = `riven-export-${jobId}.${ext}`;
    const payloadBuf =
      format === 'json'
        ? Buffer.from(jsonBundle, 'utf8')
        : format === 'html'
          ? Buffer.from(htmlReport, 'utf8')
          : buildZipBuffer([
              { name: 'README.txt', data: Buffer.from(`RIVEN Personal Data Export (${jobId})\nGenerated: ${generatedAtIso}\nExpires: ${expiresAtIso}\nContents: data.json (machine-readable) and report.html (human-readable).\n`, 'utf8') },
              { name: 'data.json', data: Buffer.from(jsonBundle, 'utf8') },
              { name: 'report.html', data: Buffer.from(htmlReport, 'utf8') },
            ]);

    const fileSizeBytes = saveExportArchive(fileName, payloadBuf);
    const downloadToken = signExportDownloadToken({ jobId, ownerUid: caller.uid, expiresAtMs });

    await updateExportJob(jobId, caller.idToken, {
      status: 'ready',
      progress: 100,
      statusMessage: 'Archive ready for secure download.',
      fileSizeBytes,
      storageRefKey: fileName,
      downloadToken,
      completedAt: generatedAtIso,
      expiresAt: expiresAtIso,
      errorCode: '',
      errorMessage: '',
    });

    await notifyExportReady(caller, jobId);
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Unable to generate data export.';
    await updateExportJob(jobId, caller.idToken, {
      status: 'failed',
      progress: 0,
      statusMessage: 'Export failed. You can safely retry.',
      errorCode: 'EXPORT_FAILED',
      errorMessage: msg.slice(0, 240),
    }).catch(() => undefined);
  } finally {
    activeJobs.delete(jobId);
  }
}

export async function listCallerDataExports(caller: AuthenticatedCaller): Promise<Array<Record<string, unknown>>> {
  cleanupExpiredExportArchives();
  const rows = await safeQuery(
    {
      from: [{ collectionId: 'dataExportJobs' }],
      where: { fieldFilter: { field: { fieldPath: 'ownerUid' }, op: 'EQUAL', value: { stringValue: caller.uid } } },
      limit: 25,
    },
    caller.idToken
  );

  // Mark expired jobs accurately
  const now = Date.now();
  const processed: Array<Record<string, unknown>> = [];
  for (const row of rows) {
    const expiresMs = typeof row.expiresAt === 'string' ? Date.parse(row.expiresAt) : 0;
    if (row.status === 'ready' && expiresMs > 0 && now > expiresMs) {
      const storageKey = typeof row.storageRefKey === 'string' ? row.storageRefKey : '';
      deleteExportArchive(storageKey);
      const jobId = String(row.id ?? row._id ?? '');
      if (jobId) {
        await updateExportJob(jobId, caller.idToken, {
          status: 'expired',
          statusMessage: 'Download expired and archive file removed.',
          downloadToken: '',
          storageRefKey: '',
        }).catch(() => undefined);
      }
      processed.push({ ...row, status: 'expired', downloadToken: '', storageRefKey: '' });
    } else {
      processed.push(row);
    }
  }

  return processed.sort((a, b) => {
    const am = typeof a.createdAt === 'string' ? Date.parse(a.createdAt) : 0;
    const bm = typeof b.createdAt === 'string' ? Date.parse(b.createdAt) : 0;
    return bm - am;
  });
}

export async function cancelOrDeleteExportJob(caller: AuthenticatedCaller, jobId: string): Promise<void> {
  const existing = await firestoreGetDoc(`dataExportJobs/${jobId}`, caller.idToken);
  if (!existing || existing.ownerUid !== caller.uid) {
    throw new Error('Export job not found.');
  }
  const storageKey = typeof existing.storageRefKey === 'string' ? existing.storageRefKey : '';
  deleteExportArchive(storageKey);
  if (existing.status === 'requested' || existing.status === 'processing') {
    await updateExportJob(jobId, caller.idToken, {
      status: 'cancelled',
      statusMessage: 'Cancelled by user.',
      downloadToken: '',
      storageRefKey: '',
    });
  } else {
    await firestoreCommitWrites([{ type: 'delete', docPath: `dataExportJobs/${jobId}` }], caller.idToken);
  }
}
