import type { Response } from 'express';
import { z } from 'zod';
import type { AuthenticatedRequest } from '../middleware/auth.ts';
import { firestoreGetDoc } from '../services/firestoreRest.ts';
import {
  generateRandomPublicId,
  validateUsernamePolicy,
} from '../services/identityPolicy.ts';

const checkUsernameBodySchema = z.object({
  username: z.string().min(1).max(40),
});

export async function generatePublicIdHandler(
  req: AuthenticatedRequest,
  res: Response
): Promise<void> {
  const caller = req.caller;
  if (!caller) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }

  try {
    // Reuse caller's existing permanent ID if profile already created
    const existingUser = await firestoreGetDoc(`users/${caller.uid}`, caller.idToken);
    if (existingUser && typeof existingUser.publicId === 'string') {
      res.status(200).json({ publicId: existingUser.publicId, existing: true });
      return;
    }

    for (let attempt = 0; attempt < 6; attempt += 1) {
      const candidate = generateRandomPublicId();
      const collision = await firestoreGetDoc(`publicIds/${candidate}`, caller.idToken);
      if (!collision) {
        res.status(200).json({ publicId: candidate, existing: false });
        return;
      }
    }

    res.status(503).json({ error: 'Unable to allocate unique public ID. Please retry.' });
  } catch (err) {
    console.error('generatePublicIdHandler error:', err);
    res.status(500).json({ error: 'Failed to generate permanent user ID.' });
  }
}

export async function checkUsernameHandler(
  req: AuthenticatedRequest,
  res: Response
): Promise<void> {
  const caller = req.caller;
  if (!caller) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }

  const parsed = checkUsernameBodySchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ available: false, reason: 'Invalid username input.' });
    return;
  }

  const policy = validateUsernamePolicy(parsed.data.username);
  if (!policy.valid) {
    res.status(200).json({
      available: false,
      normalized: policy.normalized,
      reason: policy.reason,
    });
    return;
  }

  try {
    const existing = await firestoreGetDoc(`usernames/${policy.normalized}`, caller.idToken);
    if (!existing) {
      res.status(200).json({
        available: true,
        normalized: policy.normalized,
        ownedByCaller: false,
      });
      return;
    }

    if (existing.uid === caller.uid && existing.status === 'active') {
      res.status(200).json({
        available: true,
        normalized: policy.normalized,
        ownedByCaller: true,
      });
      return;
    }

    if (
      existing.status === 'cooldown' &&
      typeof existing.reservedUntil === 'string' &&
      Date.parse(existing.reservedUntil) < Date.now()
    ) {
      res.status(200).json({
        available: true,
        normalized: policy.normalized,
        ownedByCaller: false,
      });
      return;
    }

    res.status(200).json({
      available: false,
      normalized: policy.normalized,
      reason:
        existing.status === 'cooldown'
          ? 'This username is temporarily reserved under anti-impersonation policy.'
          : 'This username is already claimed.',
    });
  } catch (err) {
    console.error('checkUsernameHandler error:', err);
    res.status(500).json({ available: false, reason: 'Unable to check username availability.' });
  }
}
