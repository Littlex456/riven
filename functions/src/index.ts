import { onSchedule } from 'firebase-functions/v2/scheduler';
import * as logger from 'firebase-functions/logger';
import { db, FieldValue, storageBucket, Timestamp } from './shared/db';

const DEFAULT_REGION = 'europe-west3';
const BATCH_LIMIT = 150;

/**
 * Expires active 24-hour Moments whose expiresAt has passed and deletes their Storage media.
 */
export const sweepExpiredMoments = onSchedule(
  { schedule: 'every 15 minutes', region: DEFAULT_REGION, retryCount: 2 },
  async () => {
    const now = Timestamp.now();
    const snap = await db
      .collection('moments')
      .where('status', '==', 'active')
      .where('expiresAt', '<=', now)
      .limit(BATCH_LIMIT)
      .get();

    if (snap.empty) return;

    const batch = db.batch();
    let mediaDeleted = 0;

    for (const docSnap of snap.docs) {
      const data = docSnap.data();
      batch.update(docSnap.ref, {
        status: 'expired',
        updatedAt: FieldValue.serverTimestamp(),
      });

      const storagePath = typeof data.storagePath === 'string' ? data.storagePath : '';
      if (storagePath.startsWith('moment-media/')) {
        try {
          await storageBucket.file(storagePath).delete({ ignoreNotFound: true });
          mediaDeleted += 1;
        } catch (err) {
          logger.warn('Failed to delete expired moment media', { momentId: docSnap.id, err });
        }
      }
    }

    await batch.commit();
    logger.info('sweepExpiredMoments completed', {
      expiredCount: snap.size,
      mediaDeleted,
    });
  }
);

/**
 * Ends stale ringing or inactive calls so users do not remain stuck in orphaned call states.
 */
export const sweepStaleCalls = onSchedule(
  { schedule: 'every 10 minutes', region: DEFAULT_REGION, retryCount: 1 },
  async () => {
    const cutoff = Timestamp.fromMillis(Date.now() - 2 * 60 * 1000);
    const ringingSnap = await db
      .collection('calls')
      .where('status', '==', 'ringing')
      .where('createdAt', '<=', cutoff)
      .limit(BATCH_LIMIT)
      .get();

    if (ringingSnap.empty) return;

    const batch = db.batch();
    for (const docSnap of ringingSnap.docs) {
      batch.update(docSnap.ref, {
        status: 'missed',
        endedAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      });
    }
    await batch.commit();
    logger.info('sweepStaleCalls completed', { missedCount: ringingSnap.size });
  }
);

/**
 * Marks expired disappearing messages as deleted across conversations.
 */
export const sweepDisappearingMessages = onSchedule(
  { schedule: 'every 15 minutes', region: DEFAULT_REGION, retryCount: 1 },
  async () => {
    const now = Timestamp.now();
    const snap = await db
      .collectionGroup('messages')
      .where('expiresAt', '<=', now)
      .where('deleted', '==', false)
      .limit(BATCH_LIMIT)
      .get();

    if (snap.empty) return;

    const batch = db.batch();
    for (const docSnap of snap.docs) {
      batch.update(docSnap.ref, {
        deleted: true,
        text: '',
        attachments: [],
        updatedAt: FieldValue.serverTimestamp(),
      });
    }
    await batch.commit();
    logger.info('sweepDisappearingMessages completed', { cleanedCount: snap.size });
  }
);

/**
 * Dispatches due scheduled messages into their target conversations atomically.
 */
export const deliverScheduledMessages = onSchedule(
  { schedule: 'every 5 minutes', region: DEFAULT_REGION, retryCount: 2 },
  async () => {
    const now = Timestamp.now();
    const snap = await db
      .collectionGroup('scheduledMessages')
      .where('status', '==', 'scheduled')
      .where('scheduledFor', '<=', now)
      .limit(BATCH_LIMIT)
      .get();

    if (snap.empty) return;

    let delivered = 0;
    for (const docSnap of snap.docs) {
      const data = docSnap.data();
      const conversationId = typeof data.conversationId === 'string' ? data.conversationId : '';
      const senderId = typeof data.senderId === 'string' ? data.senderId : '';
      if (!conversationId || !senderId) continue;

      const messageRef = db.collection('conversations').doc(conversationId).collection('messages').doc();
      const batch = db.batch();
      batch.set(messageRef, {
        conversationId,
        senderId,
        senderName: typeof data.senderName === 'string' ? data.senderName : 'Member',
        text: typeof data.text === 'string' ? data.text : '',
        type: 'text',
        deleted: false,
        edited: false,
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      });
      batch.update(docSnap.ref, {
        status: 'sent',
        deliveredMessageId: messageRef.id,
        updatedAt: FieldValue.serverTimestamp(),
      });
      await batch.commit();
      delivered += 1;
    }

    logger.info('deliverScheduledMessages completed', { delivered });
  }
);

/**
 * Marks expired dataExportJobs as expired once their download window has passed.
 */
export const cleanupExpiredExportJobs = onSchedule(
  { schedule: 'every 6 hours', region: DEFAULT_REGION, retryCount: 1 },
  async () => {
    const now = Timestamp.now();
    const snap = await db
      .collection('dataExportJobs')
      .where('status', '==', 'ready')
      .where('expiresAt', '<=', now)
      .limit(BATCH_LIMIT)
      .get();

    if (snap.empty) return;

    const batch = db.batch();
    for (const docSnap of snap.docs) {
      batch.update(docSnap.ref, {
        status: 'expired',
        downloadToken: FieldValue.delete(),
        updatedAt: FieldValue.serverTimestamp(),
      });
    }
    await batch.commit();
    logger.info('cleanupExpiredExportJobs completed', { expiredJobs: snap.size });
  }
);
