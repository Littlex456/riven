import type { Response } from 'express';
import { z } from 'zod';
import type { AuthenticatedRequest } from '../middleware/auth.ts';
import { firestoreCommitWrites, firestoreGetDoc } from '../services/firestoreRest.ts';

const ID_REGEX = /^[a-zA-Z0-9_-]+$/;
const HEX_COLOR_REGEX = /^#[0-9a-fA-F]{6}$/;

const safeHex = z
  .string()
  .refine((v) => v === '' || HEX_COLOR_REGEX.test(v), 'Invalid hex color')
  .default('');

const groupAtmosphereSchema = z.object({
  presetId: z.string().max(64).nullable().default(null),
  backgroundId: z.string().max(64).default('default'),
  backgroundCategory: z
    .enum([
      'minimal',
      'nature',
      'abstract',
      'dark',
      'light',
      'colorful',
      'soft',
      'futuristic',
      'artistic',
      'custom',
    ])
    .default('minimal'),
  backgroundColor: safeHex,
  animatedBg: z.boolean().default(false),
  sentBubbleColor: safeHex,
  receivedBubbleColor: safeHex,
  accentColor: safeHex,
  bubbleShape: z.enum(['rounded', 'soft', 'sharp', 'pill']).default('rounded'),
  bubbleBorder: z.enum(['subtle', 'solid', 'none']).default('subtle'),
  bubbleOpacity: z.number().finite().min(0.72).max(1).default(1),
  density: z.enum(['compact', 'comfortable', 'spacious']).default('comfortable'),
  ambientEffect: z.enum(['none', 'particles', 'drift', 'light_sweep', 'depth']).default('none'),
  sounds: z
    .object({
      enabled: z.boolean().default(false),
      incoming: z.enum(['none', 'chime', 'pop', 'soft', 'pulse']).default('soft'),
      sent: z.enum(['none', 'tick', 'soft', 'pop']).default('tick'),
      muteAll: z.boolean().default(false),
    })
    .default({ enabled: false, incoming: 'soft', sent: 'tick', muteAll: false }),
});

const postBodySchema = z.object({
  conversationId: z.string().min(1).max(128).regex(ID_REGEX),
  config: groupAtmosphereSchema.nullable(),
});

function groupDocPath(conversationId: string): string {
  return `sharedAtmospheres/grp_${conversationId}`;
}

export async function getGroupAtmosphereHandler(
  req: AuthenticatedRequest,
  res: Response
): Promise<void> {
  const caller = req.caller;
  if (!caller) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }

  const conversationId =
    typeof req.query.conversationId === 'string' ? req.query.conversationId.trim() : '';
  if (!conversationId || !ID_REGEX.test(conversationId)) {
    res.status(400).json({ error: 'Valid conversation ID required.' });
    return;
  }

  try {
    const member = await firestoreGetDoc(
      `conversations/${conversationId}/members/${caller.uid}`,
      caller.idToken
    ).catch(() => null);
    if (!member || member.membershipStatus !== 'active') {
      res.status(403).json({ error: 'Active group membership required.' });
      return;
    }

    const doc = await firestoreGetDoc(groupDocPath(conversationId), caller.idToken).catch(
      () => null
    );
    if (!doc || !doc.config || typeof doc.config !== 'object') {
      res.status(200).json({ config: null });
      return;
    }
    res.status(200).json({ config: doc.config });
  } catch (err) {
    console.error('getGroupAtmosphereHandler error:', err);
    res.status(500).json({ error: 'Unable to load shared group atmosphere.' });
  }
}

export async function setGroupAtmosphereHandler(
  req: AuthenticatedRequest,
  res: Response
): Promise<void> {
  const caller = req.caller;
  if (!caller) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }

  const parsed = postBodySchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid group atmosphere settings.' });
    return;
  }

  const { conversationId, config } = parsed.data;
  try {
    const [convDoc, member] = await Promise.all([
      firestoreGetDoc(`conversations/${conversationId}`, caller.idToken).catch(() => null),
      firestoreGetDoc(`conversations/${conversationId}/members/${caller.uid}`, caller.idToken).catch(
        () => null
      ),
    ]);

    if (!convDoc || convDoc.type !== 'group' || convDoc.status !== 'active') {
      res.status(404).json({ error: 'Group conversation not found.' });
      return;
    }

    const role = String(member?.role ?? '');
    if (!member || member.membershipStatus !== 'active' || (role !== 'owner' && role !== 'admin')) {
      res.status(403).json({
        error: 'Only group owners and administrators can change the shared group atmosphere.',
      });
      return;
    }

    const path = groupDocPath(conversationId);
    if (!config) {
      await firestoreCommitWrites([{ type: 'delete', docPath: path }], caller.idToken).catch(
        () => undefined
      );
      res.status(200).json({ config: null });
      return;
    }

    // Never allow private uploaded image URLs or storage paths inside a shared group config
    const sanitized = {
      ...config,
      backgroundId: config.backgroundId === 'custom_upload' ? 'default' : config.backgroundId,
      backgroundImageUrl: '',
      backgroundStoragePath: '',
      backgroundCrop: { x: 50, y: 50, zoom: 1, blur: 0, dim: 0.16 },
      updatedAt: Date.now(),
    };

    await firestoreCommitWrites(
      [
        {
          type: 'set',
          docPath: path,
          data: {
            shareId: `grp_${conversationId}`,
            ownerUid: caller.uid,
            name: String(convDoc.title ?? 'Group Atmosphere').slice(0, 48),
            config: sanitized,
            createdAt: Date.now(),
          },
        },
      ],
      caller.idToken
    );

    res.status(200).json({ config: sanitized });
  } catch (err) {
    console.error('setGroupAtmosphereHandler error:', err);
    res.status(500).json({ error: 'Unable to save shared group atmosphere.' });
  }
}
