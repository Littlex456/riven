import crypto from 'node:crypto';
import type { Response } from 'express';
import { z } from 'zod';
import type { AuthenticatedRequest } from '../middleware/auth.ts';
import { firestoreGetDoc } from '../services/firestoreRest.ts';
import {
  generateSecureInviteToken,
  hashInviteToken,
  safeHexCompare,
} from '../services/identityPolicy.ts';

const createInviteBodySchema = z.object({
  type: z.enum(['profile', 'community', 'group']),
  targetId: z.string().min(1).max(128).regex(/^[a-zA-Z0-9_-]+$/),
  maxUses: z.number().int().min(1).max(1000).default(25),
  expiresInHours: z.number().int().min(1).max(720).default(168),
});

const verifyInviteBodySchema = z.object({
  invitationId: z.string().min(1).max(128).regex(/^[a-zA-Z0-9_-]+$/),
  token: z.string().min(10).max(128),
});

export async function createInvitationTokenHandler(
  req: AuthenticatedRequest,
  res: Response
): Promise<void> {
  const caller = req.caller;
  if (!caller) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }

  const parsed = createInviteBodySchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid invitation parameters.' });
    return;
  }

  const { type, targetId, expiresInHours } = parsed.data;

  try {
    const callerDoc = await firestoreGetDoc(`users/${caller.uid}`, caller.idToken);
    if (!callerDoc || callerDoc.accountStatus !== 'active') {
      res.status(403).json({ error: 'Your account is not active for creating invitations.' });
      return;
    }

    // Verify caller authorization on target
    if (type === 'profile' && targetId !== caller.uid) {
      res.status(403).json({ error: 'You can only create profile invitations for your own account.' });
      return;
    }

    if (type === 'community') {
      const membership = await firestoreGetDoc(
        `communities/${targetId}/members/${caller.uid}`,
        caller.idToken
      );
      if (
        !membership ||
        (membership.role !== 'owner' && membership.role !== 'admin' && membership.role !== 'moderator')
      ) {
        res.status(403).json({ error: 'Only community owners, admins, or moderators can create invitations.' });
        return;
      }
    }

    if (type === 'group') {
      const [groupDoc, groupMember] = await Promise.all([
        firestoreGetDoc(`conversations/${targetId}`, caller.idToken),
        firestoreGetDoc(`conversationMembers/${targetId}_${caller.uid}`, caller.idToken),
      ]);
      if (
        !groupDoc ||
        groupDoc.type !== 'group' ||
        groupDoc.status !== 'active' ||
        !groupMember ||
        groupMember.membershipStatus !== 'active'
      ) {
        res.status(403).json({ error: 'Active group membership is required to create group invitations.' });
        return;
      }
      const isPrivileged = groupMember.role === 'owner' || groupMember.role === 'admin';
      if (groupDoc.onlyAdminsCanInvite === true && !isPrivileged) {
        res.status(403).json({ error: 'Only group owners or administrators can invite members.' });
        return;
      }
    }

    const invitationId = `inv_${crypto.randomBytes(10).toString('hex')}`;
    const { token, tokenHash } = generateSecureInviteToken();
    const expiresAt = new Date(Date.now() + expiresInHours * 3600 * 1000).toISOString();

    res.status(200).json({
      invitationId,
      token,
      tokenHash,
      expiresAt,
      maxUses: parsed.data.maxUses,
    });
  } catch (err) {
    console.error('createInvitationTokenHandler error:', err);
    res.status(500).json({ error: 'Failed to prepare secure invitation.' });
  }
}

export async function verifyInvitationHandler(
  req: AuthenticatedRequest,
  res: Response
): Promise<void> {
  const caller = req.caller;
  if (!caller) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }

  const parsed = verifyInviteBodySchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ valid: false, error: 'Invalid invitation link parameters.' });
    return;
  }

  const { invitationId, token } = parsed.data;

  try {
    const [callerDoc, invite] = await Promise.all([
      firestoreGetDoc(`users/${caller.uid}`, caller.idToken),
      firestoreGetDoc(`invitations/${invitationId}`, caller.idToken),
    ]);
    if (!callerDoc || callerDoc.accountStatus !== 'active') {
      res.status(403).json({ valid: false, error: 'Active account required to verify invitations.' });
      return;
    }
    if (!invite) {
      res.status(404).json({ valid: false, error: 'Invitation not found or no longer active.' });
      return;
    }

    if (invite.revoked === true) {
      res.status(410).json({ valid: false, error: 'This invitation has been revoked.' });
      return;
    }

    const expiresAt = typeof invite.expiresAt === 'string' ? Date.parse(invite.expiresAt) : 0;
    if (!expiresAt || expiresAt <= Date.now()) {
      res.status(410).json({ valid: false, error: 'This invitation has expired.' });
      return;
    }

    const usageCount = typeof invite.usageCount === 'number' ? invite.usageCount : 0;
    const maxUses = typeof invite.maxUses === 'number' ? invite.maxUses : 1;
    if (usageCount >= maxUses) {
      res.status(410).json({ valid: false, error: 'This invitation has reached its maximum uses.' });
      return;
    }

    const expectedHash = typeof invite.tokenHash === 'string' ? invite.tokenHash : '';
    const actualHash = hashInviteToken(token);
    if (!expectedHash || !safeHexCompare(actualHash, expectedHash)) {
      res.status(403).json({ valid: false, error: 'Invalid invitation token.' });
      return;
    }

    const recipientUid = typeof invite.recipientUid === 'string' ? invite.recipientUid : '';
    if (recipientUid && recipientUid !== caller.uid) {
      res.status(403).json({ valid: false, error: 'This invitation was issued to another RIVEN account.' });
      return;
    }

    const creatorUid = String(invite.creatorUid ?? '');
    const [blockedByCreator, blockedCreator] = await Promise.all([
      firestoreGetDoc(`blocks/${creatorUid}_${caller.uid}`, caller.idToken),
      firestoreGetDoc(`blocks/${caller.uid}_${creatorUid}`, caller.idToken),
    ]);
    if (blockedByCreator || blockedCreator) {
      res.status(403).json({ valid: false, error: 'You cannot accept this invitation.' });
      return;
    }

    if (invite.type === 'community') {
      const banDoc = await firestoreGetDoc(
        `communities/${String(invite.targetId ?? '')}/bans/${caller.uid}`,
        caller.idToken
      );
      if (banDoc && banDoc.status === 'banned') {
        res.status(403).json({ valid: false, error: 'You are banned from this community.' });
        return;
      }
    }

    const existingClaim = await firestoreGetDoc(
      `invitationClaims/${invitationId}_${caller.uid}`,
      caller.idToken
    );

    res.status(200).json({
      valid: true,
      alreadyClaimed: Boolean(existingClaim),
      invitationId,
      type: invite.type,
      targetId: invite.targetId,
      targetLabel: invite.targetLabel,
      creatorUid,
      expiresAt: invite.expiresAt,
      remainingUses: Math.max(0, maxUses - usageCount),
    });
  } catch (err) {
    console.error('verifyInvitationHandler error:', err);
    res.status(500).json({ valid: false, error: 'Unable to verify invitation right now.' });
  }
}
