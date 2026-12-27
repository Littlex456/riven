import * as admin from 'firebase-admin';
import { getFirestore } from 'firebase-admin/firestore';

if (admin.apps.length === 0) {
  admin.initializeApp();
}

export const FIRESTORE_DATABASE_ID =
  process.env.FIRESTORE_DATABASE_ID || 'ai-studio-riven-80efe1b3-0875-4df1-9e12-cc3a8131e69f';

export const db = getFirestore(admin.app(), FIRESTORE_DATABASE_ID);
export const storageBucket = admin.storage().bucket();
export const FieldValue = admin.firestore.FieldValue;
export const Timestamp = admin.firestore.Timestamp;
