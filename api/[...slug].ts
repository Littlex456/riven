import type { Express, Request, Response } from 'express';

let cachedAppPromise: Promise<Express> | null = null;

async function loadApiApp(): Promise<Express> {
  if (!cachedAppPromise) {
    cachedAppPromise = import('../server/app.ts')
      .then((mod) => mod.createApiApp())
      .catch((err) => {
        cachedAppPromise = null;
        throw err;
      });
  }
  return cachedAppPromise;
}

function getSafeErrorMeta(err: unknown): { errorName: string; errorCode?: string } {
  if (err && typeof err === 'object') {
    const rec = err as { name?: unknown; code?: unknown };
    return {
      errorName: typeof rec.name === 'string' ? rec.name : 'Error',
      errorCode: typeof rec.code === 'string' || typeof rec.code === 'number' ? String(rec.code) : undefined,
    };
  }
  return { errorName: 'Error' };
}

export default async function handler(req: Request, res: Response): Promise<void> {
  try {
    const app = await loadApiApp();
    await new Promise<void>((resolve, reject) => {
      res.once('finish', () => resolve());
      res.once('close', () => resolve());
      res.once('error', (err) => reject(err));
      app(req, res, (nextErr?: unknown) => {
        if (nextErr) reject(nextErr);
        else resolve();
      });
    });
  } catch (err) {
    console.error('[riven-api serverless error]', err);
    if (!res.headersSent) {
      const meta = getSafeErrorMeta(err);
      res.status(500).json({
        error: 'The RIVEN API server could not start. Check Vercel Function Logs for details.',
        errorName: meta.errorName,
        ...(meta.errorCode ? { errorCode: meta.errorCode } : {}),
      });
    }
  }
}
