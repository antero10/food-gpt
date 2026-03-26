import { createHash } from 'crypto';
import { FieldValue } from 'firebase-admin/firestore';
import { CHROME_RESERVATION_QUEUE_COLLECTION } from '../constants.js';
import { db } from './firebase.js';
import { logger } from './logger.js';

const FIELD_SEP = '\x1e';

export function chromeReservationQueueDocId(
  tripAdvisorLocationId,
  sourceUrl,
  reservationId,
) {
  const raw = [
    String(tripAdvisorLocationId || ''),
    String(sourceUrl || ''),
    String(reservationId || ''),
  ].join(FIELD_SEP);
  return createHash('sha256').update(raw, 'utf8').digest('hex');
}

/**
 * @param {{ tripAdvisorLocationId: string, sourceUrl: string, reservationId?: string, email?: string }} input
 * @returns {Promise<{ docId: string, created: boolean }>}
 */
export async function enqueueChromeReservationQueueDocIfNew({
  tripAdvisorLocationId,
  sourceUrl,
  reservationId,
  email,
}) {
  const docId = chromeReservationQueueDocId(
    tripAdvisorLocationId,
    sourceUrl,
    reservationId,
  );
  const ref = db.collection(CHROME_RESERVATION_QUEUE_COLLECTION).doc(docId);
  const data = {
    tripAdvisorLocationId: String(tripAdvisorLocationId),
    sourceUrl: String(sourceUrl),
    detectedProvider: 'Tock',
    reservationType: 'direct',
    email: email != null ? String(email).trim() : undefined,
    status: 'pending',
    ...(reservationId ? { reservationId: String(reservationId) } : {}),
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
      { step: 'chrome_reservation_queue_enqueued', docId, tripAdvisorLocationId },
      'Chrome reservation queue doc created',
    );
  } else {
    logger.info(
      { step: 'chrome_reservation_queue_duplicate', docId, tripAdvisorLocationId },
      'Chrome reservation queue doc already exists',
    );
  }

  return { docId, created };
}
