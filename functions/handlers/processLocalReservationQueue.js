import { onMessagePublished } from 'firebase-functions/v2/pubsub';
import { logger } from '../utils/logger.js';
import { handleLocalReservationJob } from '../services/localReservation/handleLocalReservationJob.js';
import { TOPIC_LOCAL_RESERVATION_JOBS } from '../pubsub/publisher.js';

export function runProcessLocalReservationQueue() {
  return onMessagePublished(
    TOPIC_LOCAL_RESERVATION_JOBS,
    async (event) => {
      try {
        logger.info(
          {
            step: 'pubsub_receive',
            topic: TOPIC_LOCAL_RESERVATION_JOBS,
            messageId: event.data?.message?.messageId,
          },
          'Local reservation message received',
        );

        const messageBuffer = event.data?.message?.data;
        if (!messageBuffer) {
          logger.error({ step: 'invalid_payload' }, 'No message data in local reservation event');
          return;
        }

        const jsonString = Buffer.from(messageBuffer, 'base64').toString('utf-8');
        const job = JSON.parse(jsonString);

        if (job.type !== 'local-reservation' || !job.reservationId) {
          logger.warn({ step: 'invalid_job', job }, 'Local reservation job missing type/reservationId');
          return;
        }

        await handleLocalReservationJob({
          reservationId: String(job.reservationId).trim(),
          userId: job.userId ? String(job.userId).trim() : '',
        });
      } catch (err) {
        logger.error({ err, step: 'error' }, 'Local reservation queue handler failed');
        throw err;
      }
    },
  );
}
