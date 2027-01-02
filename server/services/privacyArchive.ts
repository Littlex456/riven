import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';

const IS_SERVERLESS = Boolean(process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME);
const EXPORT_DIR = IS_SERVERLESS
  ? path.join(os.tmpdir(), '.riven-exports')
  : path.resolve(process.cwd(), '.riven-exports');
const EPHEMERAL_SIGNING_KEY = crypto.randomBytes(32).toString('hex');
export const EXPORT_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours

function getSigningSecret(): string {
  return process.env.EXPORT_SIGNING_SECRET?.trim() || EPHEMERAL_SIGNING_KEY;
}

function ensureExportDir(): void {
  if (!fs.existsSync(EXPORT_DIR)) {
    fs.mkdirSync(EXPORT_DIR, { recursive: true, mode: 0o700 });
  }
}

export function resolveSafeExportFilePath(fileName: string): string {
  const safeName = path.basename(fileName);
  if (!/^[a-zA-Z0-9._-]{8,128}$/.test(safeName)) {
    throw new Error('Invalid archive file identifier.');
  }
  const resolved = path.resolve(EXPORT_DIR, safeName);
  if (!resolved.startsWith(EXPORT_DIR + path.sep)) {
    throw new Error('Archive path escaped protected export directory.');
  }
  return resolved;
}

export function saveExportArchive(fileName: string, content: Buffer): number {
  ensureExportDir();
  const target = resolveSafeExportFilePath(fileName);
  fs.writeFileSync(target, content, { mode: 0o600 });
  return content.length;
}

export function readExportArchive(fileName: string): Buffer | null {
  try {
    const target = resolveSafeExportFilePath(fileName);
    if (!fs.existsSync(target)) return null;
    return fs.readFileSync(target);
  } catch {
    return null;
  }
}

export function deleteExportArchive(fileName: string): void {
  if (!fileName) return;
  try {
    const target = resolveSafeExportFilePath(fileName);
    if (fs.existsSync(target)) {
      fs.unlinkSync(target);
    }
  } catch {
    // Ignore missing archive
  }
}

export function cleanupExpiredExportArchives(): number {
  ensureExportDir();
  let removed = 0;
  const cutoff = Date.now() - EXPORT_TTL_MS;
  try {
    const entries = fs.readdirSync(EXPORT_DIR);
    for (const entry of entries) {
      try {
        const full = resolveSafeExportFilePath(entry);
        const stat = fs.statSync(full);
        if (stat.isFile() && stat.mtimeMs < cutoff) {
          fs.unlinkSync(full);
          removed += 1;
        }
      } catch {
        // Ignore individual entry error
      }
    }
  } catch {
    // Ignore directory read error
  }
  return removed;
}

export function signExportDownloadToken(params: {
  jobId: string;
  ownerUid: string;
  expiresAtMs: number;
}): string {
  const payload = `${params.jobId}.${params.ownerUid}.${params.expiresAtMs}`;
  const sig = crypto
    .createHmac('sha256', getSigningSecret())
    .update(payload)
    .digest('base64url');
  return `${params.expiresAtMs}.${sig}`;
}

export function verifyExportDownloadToken(params: {
  token: string;
  jobId: string;
  ownerUid: string;
}): { valid: boolean; expired: boolean } {
  const parts = params.token.split('.');
  if (parts.length !== 2) return { valid: false, expired: false };
  const expiresAtMs = Number(parts[0]);
  if (!Number.isFinite(expiresAtMs) || expiresAtMs <= 0) return { valid: false, expired: false };
  if (Date.now() > expiresAtMs) return { valid: false, expired: true };

  const expected = crypto
    .createHmac('sha256', getSigningSecret())
    .update(`${params.jobId}.${params.ownerUid}.${expiresAtMs}`)
    .digest('base64url');

  const actualBuf = Buffer.from(parts[1]);
  const expectedBuf = Buffer.from(expected);
  if (actualBuf.length !== expectedBuf.length) return { valid: false, expired: false };
  return { valid: crypto.timingSafeEqual(actualBuf, expectedBuf), expired: false };
}

// Pure Node.js CRC-32 + ZIP writer (zero external dependencies)
const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let j = 0; j < 8; j++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

export function buildZipBuffer(files: Array<{ name: string; data: Buffer }>): Buffer {
  const localParts: Buffer[] = [];
  const centralParts: Buffer[] = [];
  let offset = 0;

  for (const file of files) {
    const cleanName = file.name.replace(/^\/+/, '').replace(/\.\./g, '');
    const nameBuf = Buffer.from(cleanName, 'utf8');
    const uncompressed = file.data;
    const crc = crc32(uncompressed);
    const compressed = zlib.deflateRawSync(uncompressed, { level: 6 });

    // Local file header (30 bytes + name)
    const local = Buffer.alloc(30 + nameBuf.length);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4); // version needed
    local.writeUInt16LE(0, 6); // flags
    local.writeUInt16LE(8, 8); // deflate
    local.writeUInt16LE(0, 10); // mod time
    local.writeUInt16LE(0x5421, 12); // mod date
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(compressed.length, 18);
    local.writeUInt32LE(uncompressed.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    local.writeUInt16LE(0, 28);
    nameBuf.copy(local, 30);

    localParts.push(local, compressed);

    // Central directory header (46 bytes + name)
    const central = Buffer.alloc(46 + nameBuf.length);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4); // version made by
    central.writeUInt16LE(20, 6); // version needed
    central.writeUInt16LE(0, 8);
    central.writeUInt16LE(8, 10); // deflate
    central.writeUInt16LE(0, 12);
    central.writeUInt16LE(0x5421, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(compressed.length, 20);
    central.writeUInt32LE(uncompressed.length, 24);
    central.writeUInt16LE(nameBuf.length, 28);
    central.writeUInt16LE(0, 30);
    central.writeUInt16LE(0, 32);
    central.writeUInt16LE(0, 34);
    central.writeUInt16LE(0, 36);
    central.writeUInt32LE(0, 38);
    central.writeUInt32LE(offset, 42);
    nameBuf.copy(central, 46);

    centralParts.push(central);
    offset += local.length + compressed.length;
  }

  const centralBuf = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(files.length, 8);
  eocd.writeUInt16LE(files.length, 10);
  eocd.writeUInt32LE(centralBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...localParts, centralBuf, eocd]);
}

function escapeHtml(val: unknown): string {
  const s = typeof val === 'string' ? val : JSON.stringify(val, null, 2) ?? '';
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function renderReadableExportHtml(params: {
  ownerUid: string;
  generatedAtIso: string;
  expiresAtIso: string;
  sections: Record<string, unknown>;
}): string {
  const sectionBlocks = Object.entries(params.sections)
    .map(([key, value]) => {
      const title = escapeHtml(key.replace(/_/g, ' ').replace(/\b\w/g, (m) => m.toUpperCase()));
      const count = Array.isArray(value)
        ? `${value.length} record${value.length === 1 ? '' : 's'}`
        : value && typeof value === 'object'
          ? 'structured object'
          : 'value';
      const jsonPretty = escapeHtml(JSON.stringify(value, null, 2));
      return `<section class="card">
        <div class="card-head">
          <h2>${title}</h2>
          <span class="meta">${escapeHtml(count)}</span>
        </div>
        <pre>${jsonPretty}</pre>
      </section>`;
    })
    .join('\n');

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>RIVEN Personal Data Export</title>
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; background: #f6f7f6; color: #161c1a; margin: 0; padding: 32px 16px; line-height: 1.5; }
    .wrap { max-width: 960px; margin: 0 auto; }
    header { background: #ffffff; border: 1px solid #d9e0dd; border-radius: 12px; padding: 24px; margin-bottom: 20px; }
    h1 { margin: 0 0 8px; font-size: 24px; letter-spacing: -0.02em; }
    .sub { color: #52605b; font-size: 13px; margin: 0; }
    .card { background: #ffffff; border: 1px solid #d9e0dd; border-radius: 12px; padding: 20px; margin-bottom: 16px; }
    .card-head { display: flex; justify-content: space-between; align-items: baseline; gap: 12px; border-bottom: 1px solid #e7ecea; padding-bottom: 10px; margin-bottom: 12px; }
    h2 { margin: 0; font-size: 16px; }
    .meta { font-family: ui-monospace, SFMono-Regular, monospace; font-size: 12px; color: #0f6b5c; }
    pre { margin: 0; padding: 14px; background: #f1f4f2; border-radius: 8px; overflow-x: auto; font-size: 12px; font-family: ui-monospace, SFMono-Regular, monospace; color: #1f2a26; white-space: pre-wrap; word-break: break-word; }
    footer { font-size: 12px; color: #64736e; text-align: center; margin-top: 24px; }
  </style>
</head>
<body>
  <div class="wrap">
    <header>
      <h1>RIVEN Personal Data Export</h1>
      <p class="sub">Account ID: ${escapeHtml(params.ownerUid)} · Generated: ${escapeHtml(params.generatedAtIso)} · Archive expires: ${escapeHtml(params.expiresAtIso)}</p>
      <p class="sub" style="margin-top:8px;">Excluded for your safety: passwords, authentication tokens, other users’ private information, internal moderation logs, and expired Moments.</p>
    </header>
    ${sectionBlocks || '<section class="card"><p>No records were matched for the selected categories.</p></section>'}
    <footer>Generated by RIVEN Privacy &amp; Data Management. Keep this file private.</footer>
  </div>
</body>
</html>`;
}
