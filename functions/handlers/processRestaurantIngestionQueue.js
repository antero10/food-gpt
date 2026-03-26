import { onMessagePublished } from 'firebase-functions/v2/pubsub';
import { TOPIC_RESTAURANT_INGESTION_JOBS } from '../pubsub/publisher.js';
import { handleRestaurantIngestionJob } from '../services/restaurantIngestion/handleRestaurantIngestionJob.js';
import { logger } from '../utils/logger.js';

export function runProcessRestaurantIngestionQueue() {
  return onMessagePublished(
    { topic: TOPIC_RESTAURANT_INGESTION_JOBS, timeoutSeconds: 120 },
    async (event) => {
      try {
        logger.info(
          {
            step: 'pubsub_receive',
            topic: TOPIC_RESTAURANT_INGESTION_JOBS,
            messageId: event.data?.message?.messageId,
          },
          'Restaurant ingestion message received',
        );

        const messageBuffer = event.data?.message?.data;
        if (!messageBuffer) {
          logger.error({ step: 'invalid_payload' }, 'No message data in ingestion event');
          return;
        }

        const jsonString = Buffer.from(messageBuffer, 'base64').toString('utf-8');
        const job = JSON.parse(jsonString);
        if (job.type !== 'ingestion' || !job.tripAdvisorLocationId) {
          logger.warn({ step: 'invalid_job', job }, 'Ingestion job missing type or location id');
          return;
        }

        await handleRestaurantIngestionJob(job);
      } catch (err) {
        logger.error({ err, step: 'error' }, 'Restaurant ingestion handler failed');
        throw err;
      }
    },
  );
}
