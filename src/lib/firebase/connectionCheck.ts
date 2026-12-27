import { doc, getDocFromServer } from 'firebase/firestore';
import { db } from './client';
import type { FirebaseConnectionStatus } from '../../types/domain';

export async function testFirestoreConnection(): Promise<FirebaseConnectionStatus> {
  const startedAt = performance.now();
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
    const latencyMs = Math.round(performance.now() - startedAt);
    return {
      state: 'connected',
      latencyMs,
      checkedAt: new Date().toISOString(),
      detail: 'Cloud Firestore reachable via live server check.',
    };
  } catch (error) {
    const latencyMs = Math.round(performance.now() - startedAt);
    const message = error instanceof Error ? error.message : String(error);
    if (message.includes('the client is offline')) {
      return {
        state: 'offline',
        latencyMs,
        checkedAt: new Date().toISOString(),
        detail: 'Client could not reach Firestore (offline or invalid configuration).',
      };
    }
    return {
      state: 'error',
      latencyMs,
      checkedAt: new Date().toISOString(),
      detail: message,
    };
  }
}
