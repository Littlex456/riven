import type { NextFunction, Request, Response } from 'express';
import type { AuthenticatedRequest } from './auth.ts';

interface WindowEntry {
  timestamps: number[];
  windowMs: number;
}

const MAX_BUCKETS = 5000;
const CLEANUP_INTERVAL_MS = 5 * 60_000;
const buckets = new Map<string, WindowEntry>();

function pruneExpiredBuckets(now = Date.now()): void {
  for (const [key, entry] of buckets.entries()) {
    const cutoff = now - entry.windowMs;
    const active = entry.timestamps.filter((t) => t > cutoff);
    if (active.length === 0) {
      buckets.delete(key);
    } else if (active.length !== entry.timestamps.length) {
      entry.timestamps = active;
    }
  }
}

const cleanupTimer = setInterval(() => {
  pruneExpiredBuckets();
}, CLEANUP_INTERVAL_MS);
cleanupTimer.unref?.();

export function checkRateLimit(
  key: string,
  maxRequests: number,
  windowMs: number
): { allowed: boolean; retryAfterSec: number } {
  const now = Date.now();
  if (buckets.size >= MAX_BUCKETS && !buckets.has(key)) {
    pruneExpiredBuckets(now);
    if (buckets.size >= MAX_BUCKETS) {
      const oldestKey = buckets.keys().next().value;
      if (oldestKey) buckets.delete(oldestKey);
    }
  }

  const cutoff = now - windowMs;
  const entry = buckets.get(key) ?? { timestamps: [], windowMs };
  entry.windowMs = Math.max(entry.windowMs, windowMs);
  entry.timestamps = entry.timestamps.filter((t) => t > cutoff);

  if (entry.timestamps.length >= maxRequests) {
    const oldest = entry.timestamps[0] ?? now;
    const retryAfterSec = Math.max(1, Math.ceil((oldest + windowMs - now) / 1000));
    buckets.set(key, entry);
    return { allowed: false, retryAfterSec };
  }

  entry.timestamps.push(now);
  buckets.set(key, entry);
  return { allowed: true, retryAfterSec: 0 };
}

export function rateLimitMiddleware(scope: string, maxRequests: number, windowMs: number) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const authReq = req as AuthenticatedRequest;
    const identity = authReq.caller?.uid || req.ip || 'anonymous';
    const result = checkRateLimit(`${scope}:${identity}`, maxRequests, windowMs);
    if (!result.allowed) {
      res.setHeader('Retry-After', String(result.retryAfterSec));
      res.status(429).json({
        error: `Too many requests. Please wait ${result.retryAfterSec}s before trying again.`,
      });
      return;
    }
    next();
  };
}
