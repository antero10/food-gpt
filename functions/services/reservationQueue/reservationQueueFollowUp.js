import { FieldValue } from 'firebase-admin/firestore';
import {
  CHROME_RESERVATION_QUEUE_COLLECTION,
  TRIPADVISOR_LOCATION_COLLECTION,
} from '../../constants.js';
import { CHROME_RESERVATION_TYPES } from '../../constants/restaurantBookingProviders.js';
import {
  publishChromeReservationJob,
  publishLocalReservationJob,
  publishRestaurantIngestionJob,
} from '../../pubsub/publisher.js';
import {
  enqueueChromeReservationQueueDocIfNew,
} from '../../utils/chromeReservationQueueFirestore.js';
import { db } from '../../utils/firebase.js';
import { logger } from '../../utils/logger.js';
import { resolveTripAdvisorLocationSourceUrl } from '../../utils/tripAdvisorLocationSourceUrl.js';

/** @param {Record<string, unknown> | undefined} row */
function needsReservationTypeIngestion(row) {
  if (!row || typeof row !== 'object') return true;
  const t = row.reservation_type;
  return t == null || (typeof t === 'string' && t.trim() === '');
}

function locationNeedsChrome(locRow) {
  const t = String(locRow?.reservation_type || '').trim();
  return CHROME_RESERVATION_TYPES.has(t);
}

function chromeAutomationInProgress(status) {
  const s = String(status || '').trim().toLowerCase();
  return s === 'agent_requested' || s === 'agent_created';
}

/**
 * When the venue is classified as a chrome type, re-kick the Chrome queue if nothing is
 * actively running. Failed runs go back to pending.
 *
 * @param {string} reservationId reservation_queue doc id
 * @param {string} tripAdvisorLocationId
 * @param {Record<string, unknown> | undefined} locRow
 * @param {unknown} email
 */
async function ensureChromePipelineKicked(
  reservationId,
  tripAdvisorLocationId,
  locRow,
  email,
) {
  const sourceUrl = await resolveTripAdvisorLocationSourceUrl(
    locRow,
    tripAdvisorLocationId,
  );
  if (!sourceUrl) {
    logger.warn(
      {
        step: 'reservation_follow_up_chrome_no_source_url',
        reservationId,
        tripAdvisorLocationId,
      },
      'Chrome-type venue has no source URL; cannot enqueue chrome reservation job',
    );
    return;
  }

  const emailStr = email != null ? String(email).trim() : undefined;
  const chromeQueueResult = await enqueueChromeReservationQueueDocIfNew({
    tripAdvisorLocationId,
    sourceUrl,
    reservationId,
    email: emailStr,
  });
  const chromeRef = db
    .collection(CHROME_RESERVATION_QUEUE_COLLECTION)
    .doc(chromeQueueResult.docId);
  const chromeSnap = await chromeRef.get();
  const chromeStatus = chromeSnap.exists ?
    String(chromeSnap.data()?.status || '') :
    '';

  if (chromeAutomationInProgress(chromeStatus)) {
    logger.info(
      {
        step: 'reservation_follow_up_chrome_in_progress',
        reservationId,
        tripAdvisorLocationId,
        chromeReservationDocId: chromeQueueResult.docId,
        chromeStatus,
      },
      'Skip chrome republish; automation already in progress',
    );
    return;
  }

  if (String(chromeStatus).toLowerCase() === 'agent_failed') {
    await chromeRef.set(
      {
        status: 'pending',
        agentFailedAt: FieldValue.delete(),
        browserUseTaskId: FieldValue.delete(),
        browserUseSessionId: FieldValue.delete(),
        agentRequestedAt: FieldValue.delete(),
        agentCreatedAt: FieldValue.delete(),
        ...(emailStr ? { email: emailStr } : {}),
      },
      { merge: true },
    );
  } else if (emailStr) {
    await chromeRef.set({ email: emailStr }, { merge: true });
  }

  await publishChromeReservationJob({
    chromeReservationDocId: chromeQueueResult.docId,
  });
  logger.info(
    {
      step: 'reservation_follow_up_chrome_job_published',
      reservationId,
      tripAdvisorLocationId,
      chromeReservationDocId: chromeQueueResult.docId,
      priorChromeStatus: chromeStatus || '(new)',
    },
    'Published chrome reservation job from reservation follow-up',
  );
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

  if (needsReservationTypeIngestion(locRow)) {
    await publishRestaurantIngestionJob({
      tripAdvisorLocationId,
      reservationId,
    });
    logger.info(
      {
        step: 'reservation_follow_up_ingestion_published',
        reservationId,
        tripAdvisorLocationId,
      },
      'Queued restaurant ingestion (location not yet classified)',
    );
    return;
  }

  if (locationNeedsChrome(locRow)) {
    await ensureChromePipelineKicked(
      reservationId,
      tripAdvisorLocationId,
      locRow,
      data?.email,
    );
  } else {
    // Already classified as non-chrome → route to local reservation
    await publishLocalReservationJob({ reservationId, userId: String(data?.userId || '') });
    logger.info(
      {
        step: 'reservation_follow_up_local_published',
        reservationId,
        tripAdvisorLocationId,
        reservation_type: locRow?.reservation_type,
        reservationBookingProvider: locRow?.reservationBookingProvider,
      },
      'Location already classified as non-chrome; routed to local reservation',
    );
  }
}
