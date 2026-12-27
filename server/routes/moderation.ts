import crypto from 'node:crypto';
import type { Response } from 'express';
import { z } from 'zod';
import type { AuthenticatedRequest } from '../middleware/auth.ts';
import {
  firestoreCommitWrites,
  firestoreGetDoc,
  firestoreRunQuery,
  SERVER_TIMESTAMP,
} from '../services/firestoreRest.ts';

const safeIdSchema = z.string().regex(/^[a-zA-Z0-9_-]{1,128}$/);

const reportStatusUpdateSchema = z.object({
  status: z.enum(['open', 'reviewing', 'resolved', 'dismissed']),
  resolutionNote: z.string().trim().max(600).optional().default(''),
});

const userModerationActionSchema = z.object({
  action: z.enum(['warn', 'suspend', 'restore']),
  reason: z.string().trim().min(2).max(160),
  note: z.string().trim().max(600).optional().default(''),
  reportId: safeIdSchema.optional(),
});

const appealReviewSchema = z.object({
  status: z.enum(['approved', 'denied']),
  resolutionNote: z.string().trim().max(600).optional().default(''),
});

const appealCreateSchema = z.object({
  message: z.string().trim().min(10, 'Please explain why your account should be reviewed (at least 10 characters).').max(1000),
});

async function isCallerAdmin(uid: string, idToken: string): Promise<boolean> {
  if (!safeIdSchema.safeParse(uid).success) return false;
  const adminDoc = await firestoreGetDoc(`admins/${uid}`, idToken);
  return Boolean(adminDoc);
}

async function requireAdmin(req: AuthenticatedRequest, res: Response): Promise<{ uid: string; idToken: string } | null> {
  const caller = req.caller;
  if (!caller) {
    res.status(401).json({ error: 'Authentication required.' });
    return null;
  }
  const ok = await isCallerAdmin(caller.uid, caller.idToken);
  if (!ok) {
    res.status(403).json({ error: 'Platform administrator access required.' });
    return null;
  }
  return { uid: caller.uid, idToken: caller.idToken };
}

function makeAuditId(prefix: string): string {
  return `${prefix}_${crypto.randomBytes(10).toString('hex')}`;
}

export async function moderationStatusHandler(req: AuthenticatedRequest, res: Response): Promise<void> {
  try {
    const caller = req.caller;
    if (!caller) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    const isAdmin = await isCallerAdmin(caller.uid, caller.idToken);
    res.status(200).json({ isAdmin });
  } catch (err) {
    console.error('moderationStatusHandler error:', err);
    res.status(500).json({ error: 'Unable to verify administrator status.' });
  }
}

export async function moderationOverviewHandler(req: AuthenticatedRequest, res: Response): Promise<void> {
  try {
    const admin = await requireAdmin(req, res);
    if (!admin) return;

    const statusFilter = typeof req.query.status === 'string' ? req.query.status.trim() : '';
    const validStatus = ['open', 'reviewing', 'resolved', 'dismissed'].includes(statusFilter)
      ? statusFilter
      : null;

    const reportsQuery: Record<string, unknown> = {
      from: [{ collectionId: 'reports' }],
      orderBy: [{ field: { fieldPath: 'createdAt' }, direction: 'DESCENDING' }],
      limit: 50,
    };
    if (validStatus) {
      reportsQuery.where = {
        fieldFilter: {
          field: { fieldPath: 'status' },
          op: 'EQUAL',
          value: { stringValue: validStatus },
        },
      };
    }

    const appealsQuery: Record<string, unknown> = {
      from: [{ collectionId: 'moderationAppeals' }],
      orderBy: [{ field: { fieldPath: 'createdAt' }, direction: 'DESCENDING' }],
      limit: 50,
    };

    const actionsQuery: Record<string, unknown> = {
      from: [{ collectionId: 'moderationActions' }],
      orderBy: [{ field: { fieldPath: 'createdAt' }, direction: 'DESCENDING' }],
      limit: 50,
    };

    const [reports, appeals, actions] = await Promise.all([
      firestoreRunQuery(reportsQuery, admin.idToken),
      firestoreRunQuery(appealsQuery, admin.idToken),
      firestoreRunQuery(actionsQuery, admin.idToken),
    ]);

    res.status(200).json({
      reports: reports.map((r) => ({ ...r, id: r.id ?? r._id })),
      appeals: appeals.map((a) => ({ ...a, id: a.id ?? a._id })),
      actions: actions.map((act) => ({ ...act, id: act.id ?? act._id })),
    });
  } catch (err) {
    console.error('moderationOverviewHandler error:', err);
    res.status(500).json({ error: 'Unable to load moderation queue.' });
  }
}

export async function updateAdminReportHandler(req: AuthenticatedRequest, res: Response): Promise<void> {
  try {
    const admin = await requireAdmin(req, res);
    if (!admin) return;

    const reportIdParsed = safeIdSchema.safeParse(req.params.reportId);
    if (!reportIdParsed.success) {
      res.status(400).json({ error: 'Invalid report identifier.' });
      return;
    }

    const bodyParsed = reportStatusUpdateSchema.safeParse(req.body);
    if (!bodyParsed.success) {
      res.status(400).json({ error: bodyParsed.error.issues[0]?.message ?? 'Invalid report update.' });
      return;
    }

    const reportId = reportIdParsed.data;
    const existing = await firestoreGetDoc(`reports/${reportId}`, admin.idToken);
    if (!existing) {
      res.status(404).json({ error: 'Report not found.' });
      return;
    }

    const actionId = makeAuditId('act');
    const targetUid = typeof existing.reportedUid === 'string' ? existing.reportedUid : admin.uid;
    const auditAction =
      bodyParsed.data.status === 'dismissed' ? 'dismiss_report' : 'resolve_report';

    const ops = [
      {
        type: 'update' as const,
        docPath: `reports/${reportId}`,
        data: {
          status: bodyParsed.data.status,
          resolutionNote: bodyParsed.data.resolutionNote,
          resolvedBy: admin.uid,
          resolvedAt: SERVER_TIMESTAMP,
        },
      },
      ...(bodyParsed.data.status === 'resolved' || bodyParsed.data.status === 'dismissed'
        ? [
            {
              type: 'set' as const,
              docPath: `moderationActions/${actionId}`,
              data: {
                id: actionId,
                actorUid: admin.uid,
                targetUid,
                action: auditAction,
                reason: `Report marked ${bodyParsed.data.status}`,
                note: bodyParsed.data.resolutionNote,
                reportId,
                createdAt: SERVER_TIMESTAMP,
              },
            },
          ]
        : []),
    ];

    await firestoreCommitWrites(ops, admin.idToken);
    res.status(200).json({
      ok: true,
      reportId,
      status: bodyParsed.data.status,
    });
  } catch (err) {
    console.error('updateAdminReportHandler error:', err);
    res.status(500).json({ error: 'Unable to update report.' });
  }
}

export async function adminUserActionHandler(req: AuthenticatedRequest, res: Response): Promise<void> {
  try {
    const admin = await requireAdmin(req, res);
    if (!admin) return;

    const targetParsed = safeIdSchema.safeParse(req.params.targetUid);
    if (!targetParsed.success) {
      res.status(400).json({ error: 'Invalid user identifier.' });
      return;
    }

    const bodyParsed = userModerationActionSchema.safeParse(req.body);
    if (!bodyParsed.success) {
      res.status(400).json({ error: bodyParsed.error.issues[0]?.message ?? 'Invalid moderation action.' });
      return;
    }

    const targetUid = targetParsed.data;
    if (bodyParsed.data.action === 'suspend' && targetUid === admin.uid) {
      res.status(400).json({ error: 'You cannot suspend your own administrator account.' });
      return;
    }

    const targetUser = await firestoreGetDoc(`users/${targetUid}`, admin.idToken);
    if (!targetUser) {
      res.status(404).json({ error: 'User account not found.' });
      return;
    }

    if (
      bodyParsed.data.action !== 'warn' &&
      targetUser.accountStatus === 'deletion_pending'
    ) {
      res.status(409).json({ error: 'Cannot change account status while deletion is pending.' });
      return;
    }

    const actionId = makeAuditId('act');
    const ops: Array<{ type: 'set' | 'update'; docPath: string; data: Record<string, unknown> }> = [
      {
        type: 'set',
        docPath: `moderationActions/${actionId}`,
        data: {
          id: actionId,
          actorUid: admin.uid,
          targetUid,
          action: bodyParsed.data.action,
          reason: bodyParsed.data.reason,
          note: bodyParsed.data.note,
          reportId: bodyParsed.data.reportId ?? null,
          createdAt: SERVER_TIMESTAMP,
        },
      },
    ];

    if (bodyParsed.data.action === 'suspend') {
      ops.push({
        type: 'update',
        docPath: `users/${targetUid}`,
        data: {
          accountStatus: 'suspended',
          updatedAt: SERVER_TIMESTAMP,
        },
      });
    } else if (bodyParsed.data.action === 'restore') {
      ops.push({
        type: 'update',
        docPath: `users/${targetUid}`,
        data: {
          accountStatus: 'active',
          updatedAt: SERVER_TIMESTAMP,
        },
      });
    }

    await firestoreCommitWrites(ops, admin.idToken);
    res.status(200).json({
      ok: true,
      actionId,
      targetUid,
      action: bodyParsed.data.action,
      accountStatus:
        bodyParsed.data.action === 'suspend'
          ? 'suspended'
          : bodyParsed.data.action === 'restore'
            ? 'active'
            : targetUser.accountStatus,
    });
  } catch (err) {
    console.error('adminUserActionHandler error:', err);
    res.status(500).json({ error: 'Unable to apply moderation action.' });
  }
}

export async function reviewAppealHandler(req: AuthenticatedRequest, res: Response): Promise<void> {
  try {
    const admin = await requireAdmin(req, res);
    if (!admin) return;

    const appealIdParsed = safeIdSchema.safeParse(req.params.appealId);
    if (!appealIdParsed.success) {
      res.status(400).json({ error: 'Invalid appeal identifier.' });
      return;
    }

    const bodyParsed = appealReviewSchema.safeParse(req.body);
    if (!bodyParsed.success) {
      res.status(400).json({ error: bodyParsed.error.issues[0]?.message ?? 'Invalid appeal decision.' });
      return;
    }

    const appealId = appealIdParsed.data;
    const appeal = await firestoreGetDoc(`moderationAppeals/${appealId}`, admin.idToken);
    if (!appeal) {
      res.status(404).json({ error: 'Appeal not found.' });
      return;
    }

    const appellantUid = typeof appeal.appellantUid === 'string' ? appeal.appellantUid : '';
    if (!safeIdSchema.safeParse(appellantUid).success) {
      res.status(400).json({ error: 'Invalid appellant identifier on appeal record.' });
      return;
    }

    const actionId = makeAuditId('act');
    const ops: Array<{ type: 'set' | 'update'; docPath: string; data: Record<string, unknown> }> = [
      {
        type: 'update',
        docPath: `moderationAppeals/${appealId}`,
        data: {
          status: bodyParsed.data.status,
          resolutionNote: bodyParsed.data.resolutionNote,
          reviewedBy: admin.uid,
          updatedAt: SERVER_TIMESTAMP,
        },
      },
      {
        type: 'set',
        docPath: `moderationActions/${actionId}`,
        data: {
          id: actionId,
          actorUid: admin.uid,
          targetUid: appellantUid,
          action: bodyParsed.data.status === 'approved' ? 'approve_appeal' : 'deny_appeal',
          reason: `Appeal ${bodyParsed.data.status}`,
          note: bodyParsed.data.resolutionNote,
          appealId,
          createdAt: SERVER_TIMESTAMP,
        },
      },
    ];

    if (bodyParsed.data.status === 'approved') {
      const targetUser = await firestoreGetDoc(`users/${appellantUid}`, admin.idToken);
      if (targetUser && targetUser.accountStatus === 'suspended') {
        ops.push({
          type: 'update',
          docPath: `users/${appellantUid}`,
          data: {
            accountStatus: 'active',
            updatedAt: SERVER_TIMESTAMP,
          },
        });
      }
    }

    await firestoreCommitWrites(ops, admin.idToken);
    res.status(200).json({ ok: true, appealId, status: bodyParsed.data.status });
  } catch (err) {
    console.error('reviewAppealHandler error:', err);
    res.status(500).json({ error: 'Unable to review appeal.' });
  }
}

export async function listMyAppealsHandler(req: AuthenticatedRequest, res: Response): Promise<void> {
  try {
    const caller = req.caller;
    if (!caller) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    const appeals = await firestoreRunQuery(
      {
        from: [{ collectionId: 'moderationAppeals' }],
        where: {
          fieldFilter: {
            field: { fieldPath: 'appellantUid' },
            op: 'EQUAL',
            value: { stringValue: caller.uid },
          },
        },
        orderBy: [{ field: { fieldPath: 'createdAt' }, direction: 'DESCENDING' }],
        limit: 10,
      },
      caller.idToken
    );
    res.status(200).json({
      appeals: appeals.map((a) => ({ ...a, id: a.id ?? a._id })),
    });
  } catch (err) {
    console.error('listMyAppealsHandler error:', err);
    res.status(500).json({ error: 'Unable to load appeals.' });
  }
}

export async function submitAppealHandler(req: AuthenticatedRequest, res: Response): Promise<void> {
  try {
    const caller = req.caller;
    if (!caller) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }

    const bodyParsed = appealCreateSchema.safeParse(req.body);
    if (!bodyParsed.success) {
      res.status(400).json({ error: bodyParsed.error.issues[0]?.message ?? 'Invalid appeal message.' });
      return;
    }

    const existing = await firestoreRunQuery(
      {
        from: [{ collectionId: 'moderationAppeals' }],
        where: {
          compositeFilter: {
            op: 'AND',
            filters: [
              {
                fieldFilter: {
                  field: { fieldPath: 'appellantUid' },
                  op: 'EQUAL',
                  value: { stringValue: caller.uid },
                },
              },
              {
                fieldFilter: {
                  field: { fieldPath: 'status' },
                  op: 'EQUAL',
                  value: { stringValue: 'pending' },
                },
              },
            ],
          },
        },
        limit: 1,
      },
      caller.idToken
    );

    if (existing.length > 0) {
      res.status(409).json({ error: 'You already have a pending appeal under review.' });
      return;
    }

    const appealId = makeAuditId('apl');
    await firestoreCommitWrites(
      [
        {
          type: 'set',
          docPath: `moderationAppeals/${appealId}`,
          data: {
            id: appealId,
            appellantUid: caller.uid,
            message: bodyParsed.data.message,
            status: 'pending',
            createdAt: SERVER_TIMESTAMP,
            updatedAt: SERVER_TIMESTAMP,
          },
        },
      ],
      caller.idToken
    );

    res.status(201).json({
      ok: true,
      appeal: {
        id: appealId,
        appellantUid: caller.uid,
        message: bodyParsed.data.message,
        status: 'pending',
      },
    });
  } catch (err) {
    console.error('submitAppealHandler error:', err);
    res.status(500).json({ error: 'Unable to submit appeal.' });
  }
}
