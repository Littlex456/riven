import fs from 'node:fs';
import path from 'node:path';
import type { Request, Response } from 'express';

export interface ServerHealthPayload {
  ok: boolean;
  service: 'riven-api';
  timestamp: string;
  capabilities: {
    geminiServerConfigured: boolean;
    firebaseAppletConfigPresent: boolean;
    firebaseProjectId: string | null;
    firestoreDatabaseId: string | null;
    realtimeDatabaseConfigured: boolean;
    appCheckConfigured: boolean;
    storageEnabled: boolean;
    livekitConfigured: boolean;
    turnConfigured: boolean;
    exportSigningSecretConfigured: boolean;
  };
}

interface AppletConfigPartial {
  projectId?: string;
  firestoreDatabaseId?: string;
}

function readAppletConfig(): AppletConfigPartial | null {
  try {
    const configPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
    if (!fs.existsSync(configPath)) return null;
    const raw = fs.readFileSync(configPath, 'utf8');
    return JSON.parse(raw) as AppletConfigPartial;
  } catch {
    return null;
  }
}

export function getServerHealthPayload(): ServerHealthPayload {
  const appletConfig = readAppletConfig();
  const geminiKey = process.env.GEMINI_API_KEY;
  const geminiConfigured = Boolean(geminiKey && geminiKey.trim() !== '' && geminiKey !== 'MY_GEMINI_API_KEY');

  const projectId = process.env.VITE_FIREBASE_PROJECT_ID || appletConfig?.projectId || null;
  const databaseId = process.env.VITE_FIREBASE_FIRESTORE_DATABASE_ID || appletConfig?.firestoreDatabaseId || null;
  const livekitConfigured = Boolean(
    process.env.LIVEKIT_URL?.trim() &&
      process.env.LIVEKIT_API_KEY?.trim() &&
      process.env.LIVEKIT_API_SECRET?.trim()
  );
  const turnConfigured = Boolean(
    process.env.TURN_SERVER_URLS?.trim() &&
      process.env.TURN_USERNAME?.trim() &&
      process.env.TURN_CREDENTIAL?.trim()
  );

  return {
    ok: true,
    service: 'riven-api',
    timestamp: new Date().toISOString(),
    capabilities: {
      geminiServerConfigured: geminiConfigured,
      firebaseAppletConfigPresent: Boolean(appletConfig?.projectId),
      firebaseProjectId: projectId,
      firestoreDatabaseId: databaseId,
      realtimeDatabaseConfigured: Boolean(process.env.VITE_FIREBASE_DATABASE_URL?.trim()),
      appCheckConfigured: Boolean(process.env.VITE_FIREBASE_APP_CHECK_SITE_KEY?.trim()),
      storageEnabled: process.env.VITE_ENABLE_FIREBASE_STORAGE === 'true',
      livekitConfigured,
      turnConfigured,
      exportSigningSecretConfigured: Boolean(process.env.EXPORT_SIGNING_SECRET?.trim()),
    },
  };
}

export function healthHandler(_req: Request, res: Response): void {
  res.status(200).json(getServerHealthPayload());
}
