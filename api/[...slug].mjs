let cachedAppPromise = null;

async function loadApiApp() {
  if (!cachedAppPromise) {
    cachedAppPromise = import('./_server-app.mjs')
      .then((mod) => mod.createApiApp())
      .catch((err) => {
        cachedAppPromise = null;
        throw err;
      });
  }
  return cachedAppPromise;
}

function getSafeErrorMeta(err) {
  if (err && typeof err === 'object') {
    const rec = err;
    return {
      errorName: typeof rec.name === 'string' ? rec.name : 'Error',
      errorCode:
        typeof rec.code === 'string' || typeof rec.code === 'number'
          ? String(rec.code)
          : undefined,
    };
  }
  return { errorName: 'Error' };
}

export default async function handler(req, res) {
  try {
    const app = await loadApiApp();
    await new Promise((resolve, reject) => {
      res.once('finish', () => resolve());
      res.once('close', () => resolve());
      res.once('error', (err) => reject(err));
      app(req, res, (nextErr) => {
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
