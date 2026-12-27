import crypto from 'node:crypto';

export const USERNAME_REGEX = /^[a-z0-9_]{3,24}$/;
export const PUBLIC_ID_REGEX = /^RVN-[A-Z0-9]{6,12}$/;

const ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';

export const RESERVED_USERNAMES = new Set<string>([
  'admin',
  'administrator',
  'riven',
  'rivenapp',
  'support',
  'help',
  'system',
  'mod',
  'moderator',
  'staff',
  'official',
  'security',
  'privacy',
  'terms',
  'api',
  'app',
  'auth',
  'login',
  'logout',
  'signup',
  'register',
  'onboarding',
  'settings',
  'discover',
  'memory',
  'chats',
  'home',
  'you',
  'null',
  'undefined',
  'root',
  'owner',
  'bot',
  'verified',
  'everyone',
  'nobody',
]);

export function normalizeUsername(raw: string): string {
  return raw.trim().toLowerCase();
}

export function validateUsernamePolicy(raw: string): {
  valid: boolean;
  normalized: string;
  reason?: string;
} {
  const normalized = normalizeUsername(raw);
  if (normalized.length < 3 || normalized.length > 24) {
    return { valid: false, normalized, reason: 'Username must be between 3 and 24 characters.' };
  }
  if (!USERNAME_REGEX.test(normalized)) {
    return {
      valid: false,
      normalized,
      reason: 'Use lowercase letters, numbers, and underscores only (no spaces).',
    };
  }
  if (RESERVED_USERNAMES.has(normalized)) {
    return { valid: false, normalized, reason: 'That username is reserved.' };
  }
  return { valid: true, normalized };
}

export function generateRandomPublicId(): string {
  let code = '';
  for (let i = 0; i < 6; i += 1) {
    code += ALPHABET[crypto.randomInt(0, ALPHABET.length)];
  }
  return `RVN-${code}`;
}

export function generateSecureInviteToken(): { token: string; tokenHash: string } {
  const token = crypto.randomBytes(24).toString('base64url');
  const tokenHash = hashInviteToken(token);
  return { token, tokenHash };
}

export function hashInviteToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

export function safeHexCompare(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(Buffer.from(a, 'utf8'), Buffer.from(b, 'utf8'));
}
