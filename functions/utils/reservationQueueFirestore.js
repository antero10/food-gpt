import { createHash } from 'crypto';
import { FieldValue } from 'firebase-admin/firestore';
import {
  RESERVATION_QUEUE_COLLECTION,
  RESERVATION_QUEUE_TERMINAL_STATUSES,
} from '../constants.js';
import { db } from './firebase.js';
import { logger } from './logger.js';

const FIELD_SEP = '\x1e';

function isReservationQueueTerminalStatus(status) {
  return RESERVATION_QUEUE_TERMINAL_STATUSES.has(
    String(status || '').trim().toLowerCase(),
  );
}

/**
 * Stable id from userId + email + restaurantName + reservationWhen.
 * Always re-derivable from those four values alone.
 * @param {string} userId
 * @param {string} email
 * @param {string} restaurantName
 * @param {string} reservationWhen
 */
export function reservationQueueDocId(userId, email, restaurantName, reservationWhen) {
  const raw = [
    String(userId || ''),
    String(email || '').trim().toLowerCase(),
    String(restaurantName || '').trim().toLowerCase(),
    String(reservationWhen || ''),
  ].join(FIELD_SEP);
  return createHash('sha256').update(raw, 'utf8').digest('hex');
}

/**
 * Create a reservation queue doc only if missing (transaction).
 * If the doc exists and status is not terminal, merge latest fields and set `reopened` so callers can re-run follow-up.
 *
 * @param {{ userId: string, reservation: Record<string, unknown>, tripAdvisorSummary: unknown }} input
 * @returns {Promise<{ docId: string, created: boolean, reopened: boolean }>}
 */
export async function enqueueReservationQueueDocIfNew({
  userId,
  reservation,
  tripAdvisorSummary,
}) {
  const docId = reservationQueueDocId(
    userId,
    reservation.email,
    reservation.restaurantName,
    reservation.reservationWhen,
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

  let created = false;
  let reopened = false;

  await db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) {
      tx.create(ref, payload);
      created = true;
      return;
    }

    const existing = snap.data() || {};
    const status = existing.status;
    if (isReservationQueueTerminalStatus(status)) {
      return;
    }

    reopened = true;
    const mergeFields = JSON.parse(JSON.stringify(data));
    delete mergeFields.status;
    delete mergeFields.createdAt;
    tx.set(
      ref,
      {
        ...mergeFields,
        lastReservationRequestAt: FieldValue.serverTimestamp(),
        reservationResendCount: FieldValue.increment(1),
      },
      { merge: true },
    );
  });

  if (created) {
    logger.info(
      { step: 'reservation_queue_enqueued', docId, userId },
      'Reservation written to Firestore queue',
    );
  } else if (reopened) {
    logger.info(
      { step: 'reservation_queue_reopened', docId, userId },
      'Reservation queue doc already pending — merged update and caller should re-dispatch follow-up',
    );
  } else {
    logger.warn(
      { step: 'reservation_queue_duplicate', docId, userId },
      'Reservation queue doc already exists in a terminal state; skipping merge',
    );
  }

  return { docId, created, reopened };
}
