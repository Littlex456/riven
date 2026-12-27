/// <reference types="vite/client" />

declare module 'virtual:riven-firebase-config' {
  export interface AppletFirebaseConfigFallback {
    projectId?: string;
    appId?: string;
    apiKey?: string;
    authDomain?: string;
    firestoreDatabaseId?: string;
    storageBucket?: string;
    messagingSenderId?: string;
  }
  const config: AppletFirebaseConfigFallback | null;
  export default config;
}

interface ImportMetaEnv {
  readonly VITE_FIREBASE_API_KEY?: string;
  readonly VITE_FIREBASE_AUTH_DOMAIN?: string;
  readonly VITE_FIREBASE_PROJECT_ID?: string;
  readonly VITE_FIREBASE_STORAGE_BUCKET?: string;
  readonly VITE_FIREBASE_MESSAGING_SENDER_ID?: string;
  readonly VITE_FIREBASE_APP_ID?: string;
  readonly VITE_FIREBASE_FIRESTORE_DATABASE_ID?: string;
  readonly VITE_FIREBASE_DATABASE_URL?: string;
  readonly VITE_FIREBASE_APP_CHECK_SITE_KEY?: string;
  readonly VITE_FIREBASE_VAPID_KEY?: string;
  readonly VITE_ENABLE_FIREBASE_STORAGE?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
