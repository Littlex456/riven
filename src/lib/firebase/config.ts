import appletFallbackConfig from 'virtual:riven-firebase-config';

export interface FirebaseWebConfig {
  apiKey: string;
  authDomain: string;
  projectId: string;
  storageBucket: string;
  messagingSenderId: string;
  appId: string;
  firestoreDatabaseId: string;
  databaseURL?: string;
}

const fallbackConfig = appletFallbackConfig ?? {};

function pick(envVal: string | undefined, fallbackVal: string | undefined): string {
  if (envVal && envVal.trim().length > 0) return envVal.trim();
  return fallbackVal?.trim() || '';
}

export const firebaseConfig: FirebaseWebConfig = {
  apiKey: pick(import.meta.env.VITE_FIREBASE_API_KEY, fallbackConfig.apiKey),
  authDomain: pick(import.meta.env.VITE_FIREBASE_AUTH_DOMAIN, fallbackConfig.authDomain),
  projectId: pick(import.meta.env.VITE_FIREBASE_PROJECT_ID, fallbackConfig.projectId),
  storageBucket: pick(import.meta.env.VITE_FIREBASE_STORAGE_BUCKET, fallbackConfig.storageBucket),
  messagingSenderId: pick(
    import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
    fallbackConfig.messagingSenderId
  ),
  appId: pick(import.meta.env.VITE_FIREBASE_APP_ID, fallbackConfig.appId),
  firestoreDatabaseId: pick(
    import.meta.env.VITE_FIREBASE_FIRESTORE_DATABASE_ID,
    fallbackConfig.firestoreDatabaseId
  ),
  databaseURL: import.meta.env.VITE_FIREBASE_DATABASE_URL?.trim() || undefined,
};

export interface FirebaseConfigSummary {
  configured: boolean;
  missingVars: string[];
  projectId: string;
  firestoreDatabaseId: string;
  authDomain: string;
  storageBucket: string;
  hasRealtimeDatabaseUrl: boolean;
  hasStorageBucket: boolean;
  hasAppCheckKey: boolean;
}

export function getMissingFirebaseEnvVars(): string[] {
  const missing: string[] = [];
  if (!firebaseConfig.apiKey) missing.push('VITE_FIREBASE_API_KEY');
  if (!firebaseConfig.authDomain) missing.push('VITE_FIREBASE_AUTH_DOMAIN');
  if (!firebaseConfig.projectId || firebaseConfig.projectId === 'remixed-project-id') {
    missing.push('VITE_FIREBASE_PROJECT_ID');
  }
  if (!firebaseConfig.appId) missing.push('VITE_FIREBASE_APP_ID');
  return missing;
}

export function getFirebaseConfigSummary(): FirebaseConfigSummary {
  const missingVars = getMissingFirebaseEnvVars();
  return {
    configured: missingVars.length === 0,
    missingVars,
    projectId: firebaseConfig.projectId,
    firestoreDatabaseId: firebaseConfig.firestoreDatabaseId || '(default)',
    authDomain: firebaseConfig.authDomain,
    storageBucket: firebaseConfig.storageBucket,
    hasRealtimeDatabaseUrl: Boolean(firebaseConfig.databaseURL),
    hasStorageBucket: Boolean(firebaseConfig.storageBucket),
    hasAppCheckKey: Boolean(import.meta.env.VITE_FIREBASE_APP_CHECK_SITE_KEY?.trim()),
  };
}
