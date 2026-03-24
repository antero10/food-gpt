import { PubSub } from '@google-cloud/pubsub';
import { TRIPADVISOR_SEARCH_RETRIES_REMAINING_INITIAL } from '../constants.js';
import { logger } from '../utils/logger.js';
import { deriveAddressString, deriveSearchTerm } from '../utils/restaurantQueuePayload.js';

const pubsub = new PubSub();

export const TOPIC_RESTAURANT_JOBS = 'restaurant-jobs';

function publishToRestaurantTopic(buffer) {
  return pubsub.topic(TOPIC_RESTAURANT_JOBS).publishMessage({ data: buffer });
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
 * @param {{ userId: string, restaurantName: string, restaurantCity: string, reservationWhen: string, partySize: number, address_string?: string, location?: string, notes?: string, tripAdvisorUrl?: string, tripAdvisorLocationId?: string }} payload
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
  }, 'Restaurant reservation job published');
}
