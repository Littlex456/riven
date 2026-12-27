import type { Response } from 'express';
import { z } from 'zod';
import type { AuthenticatedRequest } from '../middleware/auth.ts';
import type { DataExportCategoryId, DataExportFormat } from '../../src/types/domain.ts';
import {
  cancelOrDeleteExportJob,
  createAndQueueDataExport,
  listCallerDataExports,
} from '../services/privacyExportService.ts';
import {
  findOwnedCommunityBlockers,
  getLatestDeletionJob,
  runAccountDeletionOrchestrator,
} from '../services/privacyDeletionService.ts';
import {
  readExportArchive,
  verifyExportDownloadToken,
} from '../services/privacyArchive.ts';
import { firestoreGetDoc } from '../services/firestoreRest.ts';

const RECENT_AUTH_WINDOW_SEC = 10 * 60; // 10 minutes
const ID_REGEX = /^[a-zA-Z0-9_-]{3,128}$/;

const EXPORT_CATEGORIES = [
  'identity_profile',
  'settings_privacy',
  'interests',
  'conversations_messages',
  'reactions_bookmarks_folders',
  'communities',
  'moments_active',
  'attachments_voice',
  'ai_memory',
  'tasks_scheduled',
  'calls',
  'notifications_devices',
] as const;

const createExportSchema = z.object({
  selectedCategories: z.array(z.enum(EXPORT_CATEGORIES)).min(1).max(16),
  format: z.enum(['zip', 'json', 'html']).default('zip'),
});

const deletionRequestSchema = z.object({
  confirmationText: z.literal('DELETE'),
});

function hasRecentAuth(authTimeSec: number): boolean {
  if (!authTimeSec || authTimeSec <= 0) return false;
  const nowSec = Math.floor(Date.now() / 1000);
  return nowSec - authTimeSec <= RECENT_AUTH_WINDOW_SEC;
}

export async function getPrivacySummaryHandler(req: AuthenticatedRequest, res: Response): Promise<void> {
  const caller = req.caller;
  if (!caller) { res.status(401).json({ error: 'Authentication required.' }); return; }
  try {
    const [ownedCommunities, exportsList, deletionJob] = await Promise.all([
      findOwnedCommunityBlockers(caller),
      listCallerDataExports(caller),
      getLatestDeletionJob(caller),
    ]);
    res.json({
      recentAuthValid: hasRecentAuth(caller.authTime),
      authTime: caller.authTime,
      ownedCommunities,
      exportCount: exportsList.length,
      activeExportCount: exportsList.filter((e) => e.status === 'requested' || e.status === 'processing').length,
      latestDeletionJob: deletionJob,
    });
  } catch (err) {
    console.error('getPrivacySummaryHandler error:', err);
    res.status(500).json({ error: 'Unable to load privacy summary.' });
  }
}

export async function listExportsHandler(req: AuthenticatedRequest, res: Response): Promise<void> {
  const caller = req.caller;
  if (!caller) { res.status(401).json({ error: 'Authentication required.' }); return; }
  try {
    const exportsList = await listCallerDataExports(caller);
    res.json({ exports: exportsList });
  } catch (err) {
    console.error('listExportsHandler error:', err);
    res.status(500).json({ error: 'Unable to load export history.' });
  }
}

export async function createExportHandler(req: AuthenticatedRequest, res: Response): Promise<void> {
  const caller = req.caller;
  if (!caller) { res.status(401).json({ error: 'Authentication required.' }); return; }

  if (!hasRecentAuth(caller.authTime)) {
    res.status(403).json({
      error: 'Please re-authenticate to confirm your identity before requesting a data export.',
      code: 'REAUTH_REQUIRED',
    });
    return;
  }

  const parsed = createExportSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Select at least one data category.' });
    return;
  }

  try {
    const existing = await listCallerDataExports(caller);
    const active = existing.filter((j) => j.status === 'requested' || j.status === 'processing');
    if (active.length >= 2) {
      res.status(429).json({ error: 'You already have active exports processing. Wait for them to finish or cancel one.' });
      return;
    }

    const job = await createAndQueueDataExport({
      caller,
      selectedCategories: parsed.data.selectedCategories as DataExportCategoryId[],
      format: parsed.data.format as DataExportFormat,
    });
    res.status(202).json({ job });
  } catch (err) {
    console.error('createExportHandler error:', err);
    res.status(500).json({ error: 'Unable to start data export.' });
  }
}

export async function downloadExportHandler(req: AuthenticatedRequest, res: Response): Promise<void> {
  const caller = req.caller;
  if (!caller) { res.status(401).json({ error: 'Authentication required.' }); return; }

  const jobId = String(req.params.jobId || '');
  const token = String(req.query.token || '');
  if (!ID_REGEX.test(jobId) || !token) {
    res.status(400).json({ error: 'Invalid download request.' });
    return;
  }

  const verified = verifyExportDownloadToken({ token, jobId, ownerUid: caller.uid });
  if (verified.expired) {
    res.status(410).json({ error: 'This export download link has expired. Request a new export.' });
    return;
  }
  if (!verified.valid) {
    res.status(403).json({ error: 'Unauthorized or invalid download token.' });
    return;
  }

  try {
    const job = await firestoreGetDoc(`dataExportJobs/${jobId}`, caller.idToken);
    if (!job || job.ownerUid !== caller.uid) {
      res.status(404).json({ error: 'Export job not found.' });
      return;
    }
    if (job.status !== 'ready') {
      res.status(409).json({ error: 'This export archive is no longer available.' });
      return;
    }
    const expiresMs = typeof job.expiresAt === 'string' ? Date.parse(job.expiresAt) : 0;
    if (expiresMs > 0 && Date.now() > expiresMs) {
      res.status(410).json({ error: 'This export archive has expired.' });
      return;
    }
    const fileName = typeof job.storageRefKey === 'string' ? job.storageRefKey : '';
    const buf = readExportArchive(fileName);
    if (!buf) {
      res.status(404).json({ error: 'Archive file is no longer present on server storage. Please request a new export.' });
      return;
    }

    const contentType =
      fileName.endsWith('.json')
        ? 'application/json; charset=utf-8'
        : fileName.endsWith('.html')
          ? 'text/html; charset=utf-8'
          : 'application/zip';

    res.setHeader('Content-Type', contentType);
    res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'no-store, private');
    res.send(buf);
  } catch (err) {
    console.error('downloadExportHandler error:', err);
    res.status(500).json({ error: 'Unable to stream export archive.' });
  }
}

export async function deleteExportHandler(req: AuthenticatedRequest, res: Response): Promise<void> {
  const caller = req.caller;
  if (!caller) { res.status(401).json({ error: 'Authentication required.' }); return; }

  const jobId = String(req.params.jobId || '');
  if (!ID_REGEX.test(jobId)) {
    res.status(400).json({ error: 'Invalid export job ID.' });
    return;
  }
  try {
    await cancelOrDeleteExportJob(caller, jobId);
    res.json({ ok: true, id: jobId });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unable to cancel or delete export.';
    res.status(404).json({ error: message });
  }
}

export async function getDeletionStatusHandler(req: AuthenticatedRequest, res: Response): Promise<void> {
  const caller = req.caller;
  if (!caller) { res.status(401).json({ error: 'Authentication required.' }); return; }
  try {
    const [job, ownedCommunities] = await Promise.all([
      getLatestDeletionJob(caller),
      findOwnedCommunityBlockers(caller),
    ]);
    res.json({
      recentAuthValid: hasRecentAuth(caller.authTime),
      ownedCommunities,
      job,
    });
  } catch (err) {
    console.error('getDeletionStatusHandler error:', err);
    res.status(500).json({ error: 'Unable to load deletion status.' });
  }
}

export async function requestAccountDeletionHandler(req: AuthenticatedRequest, res: Response): Promise<void> {
  const caller = req.caller;
  if (!caller) { res.status(401).json({ error: 'Authentication required.' }); return; }

  if (!hasRecentAuth(caller.authTime)) {
    res.status(403).json({
      error: 'Please re-authenticate before deleting your account.',
      code: 'REAUTH_REQUIRED',
    });
    return;
  }

  const parsed = deletionRequestSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Type DELETE exactly to confirm account deletion.' });
    return;
  }

  try {
    const result = await runAccountDeletionOrchestrator({ caller });
    if (!result.readyForAuthDeletion) {
      res.status(409).json({
        error: 'Transfer ownership or archive your owned communities before deleting your account.',
        ...result,
      });
      return;
    }
    res.status(200).json(result);
  } catch (err) {
    console.error('requestAccountDeletionHandler error:', err);
    res.status(500).json({ error: 'Unable to process account deletion.' });
  }
}

export async function retryAccountDeletionHandler(req: AuthenticatedRequest, res: Response): Promise<void> {
  const caller = req.caller;
  if (!caller) { res.status(401).json({ error: 'Authentication required.' }); return; }

  if (!hasRecentAuth(caller.authTime)) {
    res.status(403).json({
      error: 'Please re-authenticate before retrying account deletion.',
      code: 'REAUTH_REQUIRED',
    });
    return;
  }

  const jobId = String(req.params.jobId || '');
  if (!ID_REGEX.test(jobId)) {
    res.status(400).json({ error: 'Invalid deletion job ID.' });
    return;
  }

  try {
    const existing = await firestoreGetDoc(`accountDeletionJobs/${jobId}`, caller.idToken);
    if (!existing || existing.ownerUid !== caller.uid) {
      res.status(404).json({ error: 'Deletion job not found.' });
      return;
    }
    const prevRetries = typeof existing.retryCount === 'number' ? existing.retryCount : 0;
    const result = await runAccountDeletionOrchestrator({
      caller,
      existingJobId: jobId,
      retryCount: prevRetries + 1,
    });
    res.status(200).json(result);
  } catch (err) {
    console.error('retryAccountDeletionHandler error:', err);
    res.status(500).json({ error: 'Unable to retry account deletion.' });
  }
}
