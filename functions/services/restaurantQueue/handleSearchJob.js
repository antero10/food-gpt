import {
  TRIPADVISOR_SEARCH_RETRIES_REMAINING_INITIAL,
} from '../../constants.js';
import { publishRestaurantJob } from '../../pubsub/publisher.js';
import { searchTripAdvisorRestaurants } from '../../utils/tripAdvisorSearch.js';
import { formatRestaurantListSms } from './formatRestaurantListSms.js';
import { addMessageToChat } from '../../utils/chatFirestore.js';
import { logger } from '../../utils/logger.js';
import { deriveAddressString, deriveSearchTerm } from '../../utils/restaurantQueuePayload.js';

function normalizeSearchJob(job) {
  const address_string = deriveAddressString(job);
  const search_term = String(job.search_term || deriveSearchTerm(job)).trim();
  return {
    ...job,
    address_string,
    search_term,
  };
}

export async function handleRestaurantSearchJob(rawJob) {
  const job = normalizeSearchJob(rawJob);
  if (!job.address_string) {
    logger.warn({ step: 'search_job_invalid', job: rawJob }, 'Missing address_string');
    return;
  }

  const retriesRemaining =
    typeof job.tripAdvisorRetriesRemaining === 'number' ?
      job.tripAdvisorRetriesRemaining :
      TRIPADVISOR_SEARCH_RETRIES_REMAINING_INITIAL;

  logger.info({
    step: 'search_job_start',
    userId: job.userId,
    search_term: job.search_term,
    address_string: job.address_string,
    tripAdvisorRetriesRemaining: retriesRemaining,
  }, 'Running TripAdvisor search');

  let venues;
  try {
    venues = await searchTripAdvisorRestaurants({
      search_term: job.search_term,
      address_string: job.address_string,
    });
  } catch (err) {
    if (retriesRemaining > 0) {
      const next = retriesRemaining - 1;
      logger.warn(
        {
          err,
          step: 'tripadvisor_retry_requeue',
          userId: job.userId,
          tripAdvisorRetriesRemaining: next,
        },
        'TripAdvisor error; re-queueing search (no user message)',
      );
      await publishRestaurantJob({
        userId: job.userId,
        location: job.address_string,
        reservationWhen: job.reservationWhen,
        partySize: job.partySize,
        cuisine: job.cuisine,
        restaurantHint: job.restaurantHint,
        notes: job.notes,
        search_term: job.search_term,
        address_string: job.address_string,
        tripAdvisorRetriesRemaining: next,
      });
      return;
    }

    logger.error(
      {
        err,
        step: 'tripadvisor_retries_exhausted',
        userId: job.userId,
      },
      'TripAdvisor search failed after retries',
    );
    throw err;
  }

  if (!venues.length) {
    const fallbackUrl =
      'https://www.tripadvisor.com/Search?q=' +
      encodeURIComponent(
        `${job.search_term} ${job.address_string}`.trim(),
      );
    logger.warn(
      { step: 'tripadvisor_zero_results', userId: job.userId },
      'No restaurant results from TripAdvisor',
    );
    await addMessageToChat(
      job.userId,
      'model',
      `No TripAdvisor restaurant matches for "${job.search_term}" near ${job.address_string}. ` +
        `Try a different neighborhood or cuisine. Browse: ${fallbackUrl}`,
    );
    return;
  }

  const sms = await formatRestaurantListSms({ job, venues });
  await addMessageToChat(job.userId, 'model', sms);

  logger.info({
    step: 'search_job_complete',
    userId: job.userId,
    venueCount: venues.length,
  }, 'Restaurant list sent to conversation');
}
