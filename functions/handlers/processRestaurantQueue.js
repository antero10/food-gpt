import { onMessagePublished } from 'firebase-functions/v2/pubsub';
import { TOPIC_RESTAURANT_JOBS } from '../pubsub/publisher.js';
import { logger } from '../utils/logger.js';
import { handleRestaurantSearchJob } from '../services/restaurantQueue/handleSearchJob.js';
import { handleRestaurantReservationJob } from '../services/restaurantQueue/handleReservationJob.js';

export function runProcessRestaurantQueue() {
  return onMessagePublished(TOPIC_RESTAURANT_JOBS, async (event) => {
    try {
      logger.info({
        step: 'pubsub_receive',
        messageId: event.data?.message?.messageId,
        publishTime: event.data?.message?.publishTime,
      }, 'Pub/Sub message received');

      const messageBuffer = event.data?.message?.data;
      if (!messageBuffer) {
        logger.error({ step: 'invalid_payload' }, 'No message data in event');
        return;
      }

      const jsonString = Buffer.from(messageBuffer, 'base64').toString('utf-8');
      const job = JSON.parse(jsonString);
      const type = job.type || 'search';

      if (type === 'search') {
        if (!job.address_string && !job.location) {
          logger.warn({ step: 'invalid_job', job }, 'Search job missing address');
          return;
        }
        await handleRestaurantSearchJob(job);
        return;
      }

      if (type === 'reservation') {
        const partyOk =
          job.partySize == null ||
          (typeof job.partySize === 'number' && job.partySize > 0);
        if (
          !job.userId ||
          !job.restaurantName ||
          !job.restaurantCity ||
          !job.reservationWhen ||
          !job.email ||
          !partyOk
        ) {
          logger.warn({ step: 'invalid_job', job }, 'Reservation job missing fields');
          return;
        }
        const normalized = {
          ...job,
          partySize:
            typeof job.partySize === 'number' && job.partySize > 0 ?
              job.partySize :
              2,
        };
        await handleRestaurantReservationJob(normalized);
        return;
      }

      logger.warn({ step: 'unknown_job_type', type, job }, 'Unknown job type');
    } catch (err) {
      logger.error({ err, step: 'error' }, 'Restaurant queue handler failed');
    }
  });
}
