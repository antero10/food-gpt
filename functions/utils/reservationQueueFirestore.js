import { createHash } from 'crypto';
import { FieldValue } from 'firebase-admin/firestore';
import { RESERVATION_QUEUE_COLLECTION } from '../constants.js';
import { db } from './firebase.js';
import { logger } from './logger.js';

const FIELD_SEP = '\x1e';

/**
 * Stable id from user + when + venue name (idempotent queue writes).
 * @param {string} userId
 * @param {string} reservationWhen
 * @param {string} restaurantName
 */
export function reservationQueueDocId(userId, reservationWhen, restaurantName) {
  const raw = [
    String(userId || ''),
    String(reservationWhen || ''),
    String(restaurantName || '').trim().toLowerCase(),
  ].join(FIELD_SEP);
  return createHash('sha256').update(raw, 'utf8').digest('hex');
}

/**
 * Create a reservation queue doc only if missing (transaction).
 * @param {{ userId: string, reservation: Record<string, unknown>, tripAdvisorSummary: unknown }} input
 * @returns {Promise<{ docId: string, created: boolean }>}
 */
export async function enqueueReservationQueueDocIfNew({
  userId,
  reservation,
  tripAdvisorSummary,
}) {
  const docId = reservationQueueDocId(
    userId,
    reservation.reservationWhen,
    reservation.restaurantName,
  );
  const ref = db.collection(RESERVATION_QUEUE_COLLECTION).doc(docId);
  const data = {
    userId,
    ...reservation,
    tripAdvisorSummary: tripAdvisorSummary ?? null,
    status: 'pending',
  };
  const payload = JSON.parse(JSON.stringify(data));
  payload.createdAt = FieldValue.serverTimestamp();

  const created = await db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (snap.exists) return false;
    tx.create(ref, payload);
    return true;
  });

  if (created) {
    logger.info(
      { step: 'reservation_queue_enqueued', docId, userId },
      'Reservation written to Firestore queue',
    );
  } else {
    logger.warn(
      { step: 'reservation_queue_duplicate', docId, userId },
      'Reservation queue doc already exists; skipping create',
    );
  }

  return { docId, created };
}
