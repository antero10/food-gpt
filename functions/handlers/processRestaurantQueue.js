import { onMessagePublished } from 'firebase-functions/v2/pubsub';
import { TOPIC_RESTAURANT_JOBS } from '../pubsub/publisher.js';
import { logger } from '../utils/logger.js';

export function runProcessRestaurantQueue() {
  return onMessagePublished(TOPIC_RESTAURANT_JOBS, (event) => {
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

      if (!job || typeof job.location !== 'string') {
        logger.warn({ step: 'invalid_job', job }, 'Invalid restaurant job');
        return;
      }

      logger.info({
        step: 'job_ready',
        userId: job.userId,
        location: job.location,
        reservationWhen: job.reservationWhen,
        partySize: job.partySize,
      }, 'Restaurant job decoded');
      // Worker: search venues, availability, create reservation, notify user, etc.
      logger.info({ step: 'worker_stub' }, 'No downstream worker steps yet');
    } catch (err) {
      logger.error({ err, step: 'error' }, 'Restaurant queue handler failed');
    }
  });
}
