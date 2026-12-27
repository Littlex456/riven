import fs from 'node:fs';
import path from 'node:path';
import { getApp, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import type { NextFunction, Request, Response } from 'express';

interface AppletConfigPartial {
  projectId?: string;
  firestoreDatabaseId?: string;
}

function resolveProjectConfig(): { projectId: string; databaseId: string } {
  let fileConfig: AppletConfigPartial = {};
  try {
    const configPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
    if (fs.existsSync(configPath)) {
      fileConfig = JSON.parse(fs.readFileSync(configPath, 'utf8')) as AppletConfigPartial;
    }
  } catch {
    // Ignore read errors
  }
  const projectId = process.env.VITE_FIREBASE_PROJECT_ID || fileConfig.projectId || '';
  const databaseId =
    process.env.VITE_FIREBASE_FIRESTORE_DATABASE_ID || fileConfig.firestoreDatabaseId || '(default)';
  return { projectId, databaseId };
}

export function getFirebaseRuntimeIds(): { projectId: string; databaseId: string } {
  return resolveProjectConfig();
}

class ServerConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ServerConfigError';
  }
}

function getAdminAuth() {
  const { projectId } = resolveProjectConfig();
  if (!projectId) {
    throw new ServerConfigError('Firebase projectId is not configured.');
  }
  const app = getApps().length ? getApp() : initializeApp({ projectId });
  return getAuth(app);
}

export interface AuthenticatedCaller {
  uid: string;
  email: string | null;
  emailVerified: boolean;
  authTime: number;
  idToken: string;
}

export interface AuthenticatedRequest extends Request {
  caller?: AuthenticatedCaller;
}

export async function verifyBearerToken(authHeader: string | undefined): Promise<AuthenticatedCaller> {
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    throw new Error('Missing Authorization Bearer token.');
  }
  const idToken = authHeader.slice('Bearer '.length).trim();
  if (!idToken) {
    throw new Error('Empty Bearer token.');
  }
  const decoded = await getAdminAuth().verifyIdToken(idToken);
  return {
    uid: decoded.uid,
    email: decoded.email ?? null,
    emailVerified: Boolean(decoded.email_verified),
    authTime: typeof decoded.auth_time === 'number' ? decoded.auth_time : 0,
    idToken,
  };
}

function isServerConfigError(err: unknown): boolean {
  return err instanceof ServerConfigError;
}

export async function requireAuth(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    req.caller = await verifyBearerToken(req.headers.authorization);
    next();
  } catch (err) {
    if (isServerConfigError(err)) {
      res.status(503).json({
        error: 'Server configuration is incomplete. Set VITE_FIREBASE_PROJECT_ID and redeploy.',
      });
      return;
    }
    res.status(401).json({ error: 'Authentication required. Please sign in again.' });
  }
}

export async function requireVerifiedAuth(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const caller = await verifyBearerToken(req.headers.authorization);
    if (!caller.emailVerified) {
      res.status(403).json({ error: 'Verify your email address before continuing.' });
      return;
    }
    req.caller = caller;
    next();
  } catch (err) {
    if (isServerConfigError(err)) {
      res.status(503).json({
        error: 'Server configuration is incomplete. Set VITE_FIREBASE_PROJECT_ID and redeploy.',
      });
      return;
    }
    res.status(401).json({ error: 'Authentication required. Please sign in again.' });
  }
}
