import { onDocumentCreated } from 'firebase-functions/v2/firestore';
import { RESERVATION_QUEUE_COLLECTION } from '../constants.js';
import { runReservationQueueFollowUp } from '../services/reservationQueue/reservationQueueFollowUp.js';
import { logger } from '../utils/logger.js';

export function runOnReservationQueueCreate() {
  return onDocumentCreated(
    `${RESERVATION_QUEUE_COLLECTION}/{reservationId}`,
    async (event) => {
      const snap = event.data;
      if (!snap) {
        logger.warn({ step: 'reservation_queue_create_no_data' }, 'onCreate with no snapshot');
        return;
      }
      const reservationId = event.params.reservationId;
      const data = snap.data();
      logger.info(
        {
          step: 'reservation_queue_on_create',
          reservationId,
          userId: data?.userId,
          restaurantName: data?.restaurantName,
          status: data?.status,
        },
        'Reservation queue document created — handle booking / user WhatsApp here',
      );

      await runReservationQueueFollowUp(reservationId, data || {});
    },
  );
}
