import { TRIPADVISOR_LOCATION_COLLECTION } from '../../constants.js';
import { publishRestaurantIngestionJob } from '../../pubsub/publisher.js';
import { db } from '../../utils/firebase.js';
import { logger } from '../../utils/logger.js';

/** @param {Record<string, unknown> | undefined} row */
function needsReservationTypeIngestion(row) {
  if (!row || typeof row !== 'object') return true;
  const t = row.reservation_type;
  return t == null || (typeof t === 'string' && t.trim() === '');
}

/**
 * Side effects after a reservation queue doc is new or re-requested while still in flight.
 * (onCreate covers the first write; duplicate pending docs must call this explicitly.)
 *
 * @param {string} reservationId Firestore document id
 * @param {Record<string, unknown>} data Document fields
 */
export async function runReservationQueueFollowUp(reservationId, data) {
  const tripAdvisorLocationId =
    data?.tripAdvisorLocationId != null ?
      String(data.tripAdvisorLocationId).trim() :
      '';
  if (!tripAdvisorLocationId) {
    logger.info(
      {
        step: 'ingestion_skip',
        reservationId,
        reason: 'no_tripadvisor_location_id',
      },
      'Skip restaurant ingestion queue (no TripAdvisor location id on reservation)',
    );
    return;
  }

  const locSnap = await db
    .collection(TRIPADVISOR_LOCATION_COLLECTION)
    .doc(tripAdvisorLocationId)
    .get();
  const locRow = locSnap.exists ? locSnap.data() : undefined;
  if (!needsReservationTypeIngestion(locRow)) {
    logger.info(
      {
        step: 'ingestion_skip',
        reservationId,
        tripAdvisorLocationId,
        reservation_type: locRow?.reservation_type,
      },
      'TripAdvisor location already has reservation_type',
    );
    return;
  }

  await publishRestaurantIngestionJob({
    tripAdvisorLocationId,
    reservationId,
  });
}
