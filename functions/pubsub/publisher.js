import { PubSub } from '@google-cloud/pubsub';
import { TRIPADVISOR_SEARCH_RETRIES_REMAINING_INITIAL } from '../constants.js';
import { logger } from '../utils/logger.js';
import { deriveAddressString, deriveSearchTerm } from '../utils/restaurantQueuePayload.js';

const pubsub = new PubSub();

export const TOPIC_RESTAURANT_JOBS = 'restaurant-jobs';

/** Scrape venue pages to detect third-party reservation widgets (OpenTable, Resy, …). */
export const TOPIC_RESTAURANT_INGESTION_JOBS = 'restaurant-ingestion-jobs';

/** Execute browser automation for reservations that require direct provider flows (e.g. Tock). */
export const TOPIC_CHROME_RESERVATION_JOBS = 'chrome-reservation-jobs';

/** Create a local reservation record and send confirmation back to the user. */
export const TOPIC_LOCAL_RESERVATION_JOBS = 'local-reservation-jobs';

function publishToRestaurantTopic(buffer) {
  return pubsub.topic(TOPIC_RESTAURANT_JOBS).publishMessage({ data: buffer });
}

function publishToRestaurantIngestionTopic(buffer) {
  return pubsub.topic(TOPIC_RESTAURANT_INGESTION_JOBS).publishMessage({ data: buffer });
}

function publishToChromeReservationTopic(buffer) {
  return pubsub.topic(TOPIC_CHROME_RESERVATION_JOBS).publishMessage({ data: buffer });
}

function publishToLocalReservationTopic(buffer) {
  return pubsub.topic(TOPIC_LOCAL_RESERVATION_JOBS).publishMessage({ data: buffer });
}

/**
 * Queue a search job: worker derives TripAdvisor-style venues and texts a list.
 * Pub/Sub JSON uses search_term + address_string for the search worker.
 * @param {{ userId: string, location: string, reservationWhen: string, partySize?: number, cuisine?: string, restaurantHint?: string, notes?: string, search_term?: string, address_string?: string, tripAdvisorRetriesRemaining?: number }} job
 */
export async function publishRestaurantJob(job) {
  const address_string = deriveAddressString(job);
  const search_term = String(job.search_term || deriveSearchTerm(job)).trim();
  const tripAdvisorRetriesRemaining =
    typeof job.tripAdvisorRetriesRemaining === 'number' ?
      job.tripAdvisorRetriesRemaining :
      TRIPADVISOR_SEARCH_RETRIES_REMAINING_INITIAL;

  const envelope = {
    type: 'search',
    userId: job.userId,
    search_term,
    address_string,
    reservationWhen: job.reservationWhen,
    partySize: job.partySize,
    cuisine: job.cuisine,
    restaurantHint: job.restaurantHint,
    notes: job.notes,
    tripAdvisorRetriesRemaining,
  };
  const dataBuffer = Buffer.from(JSON.stringify(envelope));
  await publishToRestaurantTopic(dataBuffer);
  logger.info({
    step: 'pubsub_published',
    topic: TOPIC_RESTAURANT_JOBS,
    jobType: envelope.type,
    userId: envelope.userId,
    search_term,
    address_string,
    reservationWhen: job.reservationWhen,
    tripAdvisorRetriesRemaining,
  }, 'Restaurant job published');
}

/**
 * Queue a reservation after the user selects a venue.
 * @param {{ userId: string, restaurantName: string, restaurantCity: string, reservationWhen: string, partySize: number, email: string, address_string?: string, location?: string, notes?: string, tripAdvisorUrl?: string, tripAdvisorLocationId?: string }} payload
 */
export async function publishRestaurantReservationJob(payload) {
  const envelope = {
    type: 'reservation',
    userId: payload.userId,
    restaurantName: payload.restaurantName,
    restaurantCity: String(payload.restaurantCity || '').trim(),
    address_string: String(
      payload.address_string || payload.location || '',
    ).trim(),
    reservationWhen: payload.reservationWhen,
    partySize: payload.partySize,
    email:
      payload.email != null ?
        String(payload.email).trim() :
        undefined,
    notes: payload.notes,
    tripAdvisorUrl: payload.tripAdvisorUrl,
    tripAdvisorLocationId:
      payload.tripAdvisorLocationId ?
        String(payload.tripAdvisorLocationId).trim() :
        undefined,
  };
  const dataBuffer = Buffer.from(JSON.stringify(envelope));
  await publishToRestaurantTopic(dataBuffer);
  logger.info({
    step: 'pubsub_published',
    topic: TOPIC_RESTAURANT_JOBS,
    jobType: envelope.type,
    userId: envelope.userId,
    restaurantName: envelope.restaurantName,
    restaurantCity: envelope.restaurantCity,
    partySize: envelope.partySize,
    reservationWhen: envelope.reservationWhen,
    tripAdvisorLocationId: envelope.tripAdvisorLocationId,
    email: envelope.email,
  }, 'Restaurant reservation job published');
}

/**
 * Queue HTML scrape to classify reservation provider for a TripAdvisor location.
 * @param {{ tripAdvisorLocationId: string, reservationId?: string }} payload
 */
export async function publishRestaurantIngestionJob(payload) {
  const tripAdvisorLocationId = String(payload.tripAdvisorLocationId || '').trim();
  if (!tripAdvisorLocationId) {
    logger.warn({ step: 'pubsub_skip', reason: 'no_location_id' }, 'Ingestion publish skipped');
    return;
  }
  const envelope = {
    type: 'ingestion',
    tripAdvisorLocationId,
    reservationId: payload.reservationId || undefined,
  };
  const dataBuffer = Buffer.from(JSON.stringify(envelope));
  await publishToRestaurantIngestionTopic(dataBuffer);
  logger.info(
    {
      step: 'pubsub_published',
      topic: TOPIC_RESTAURANT_INGESTION_JOBS,
      tripAdvisorLocationId,
      reservationId: envelope.reservationId,
    },
    'Restaurant ingestion job published',
  );
}

/**
 * Queue a local reservation job: create a confirmed record and send WhatsApp confirmation.
 * @param {{ reservationId: string, userId: string }} payload
 */
export async function publishLocalReservationJob(payload) {
  const reservationId = String(payload.reservationId || '').trim();
  if (!reservationId) {
    logger.warn({ step: 'pubsub_skip', reason: 'no_reservation_id' }, 'Local reservation publish skipped');
    return;
  }
  const envelope = {
    type: 'local-reservation',
    reservationId,
    userId: String(payload.userId || '').trim(),
  };
  const dataBuffer = Buffer.from(JSON.stringify(envelope));
  await publishToLocalReservationTopic(dataBuffer);
  logger.info(
    {
      step: 'pubsub_published',
      topic: TOPIC_LOCAL_RESERVATION_JOBS,
      reservationId,
      userId: envelope.userId,
    },
    'Local reservation job published',
  );
}

/**
 * Queue a Chrome/browser automation job.
 * @param {{ chromeReservationDocId: string }} payload
 */
export async function publishChromeReservationJob(payload) {
  const chromeReservationDocId = String(payload.chromeReservationDocId || '').trim();
  if (!chromeReservationDocId) {
    logger.warn({ step: 'pubsub_skip', reason: 'no_chrome_reservation_doc_id' }, 'Chrome job publish skipped');
    return;
  }

  const envelope = {
    type: 'chrome-reservation',
    chromeReservationDocId,
  };
  const dataBuffer = Buffer.from(JSON.stringify(envelope));
  await publishToChromeReservationTopic(dataBuffer);

  logger.info(
    {
      step: 'pubsub_published',
      topic: TOPIC_CHROME_RESERVATION_JOBS,
      jobType: envelope.type,
      chromeReservationDocId,
    },
    'Chrome reservation job published',
  );
}
