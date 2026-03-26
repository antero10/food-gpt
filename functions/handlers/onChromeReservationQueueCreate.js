import { onDocumentCreated } from 'firebase-functions/v2/firestore';
import {
  CHROME_RESERVATION_QUEUE_COLLECTION,
  RESERVATION_QUEUE_COLLECTION,
} from '../constants.js';
import { db } from '../utils/firebase.js';
import { logger } from '../utils/logger.js';
import { handleChromeReservationJob } from '../services/chromeReservation/handleChromeReservationJob.js';

export function runOnChromeReservationQueueCreate() {
  return onDocumentCreated(
    `${CHROME_RESERVATION_QUEUE_COLLECTION}/{chromeReservationId}`,
    async (event) => {
      const snap = event.data;
      if (!snap) {
        logger.warn(
          { step: 'chrome_reservation_queue_create_no_data' },
          'onCreate with no snapshot',
        );
        return;
      }
      const chromeReservationId = event.params.chromeReservationId;
      const data = snap.data();

      const reservationId = data?.reservationId;
      const reservationSnap = reservationId ?
        await db
          .collection(RESERVATION_QUEUE_COLLECTION)
          .doc(String(reservationId))
          .get() :
        null;
      const reservationData = reservationSnap?.exists ? reservationSnap?.data() : {};

      logger.info(
        {
          step: 'chrome_reservation_queue_on_create',
          chromeReservationId,
          tripAdvisorLocationId: data?.tripAdvisorLocationId,
          sourceUrl: data?.sourceUrl,
          reservationType: data?.reservationType,
          detectedProvider: data?.detectedProvider,
          reservationId: data?.reservationId,
          email: reservationData?.email || data?.email,
          status: data?.status,
        },
        'Chrome reservation queue document created — triggering browser agent',
      );

      if (data?.status !== 'pending') {
        logger.info(
          {
            step: 'chrome_queue_skip_not_pending',
            chromeReservationId,
            status: data?.status,
          },
          'Chrome queue doc is not pending; skipping agent request',
        );
        return;
      }

      // Mark as in-flight so accidental duplicates don't create multiple agent requests.
      await snap.ref.set(
        {
          status: 'agent_requested',
          agentRequestedAt: new Date().toISOString(),
        },
        { merge: true },
      );

      const agentResult = await handleChromeReservationJob({
        chromeData: data || {},
        reservationData: reservationData || {},
      });

      if (agentResult?.taskId) {
        await snap.ref.set(
          {
            status: 'agent_created',
            browserUseTaskId: agentResult.taskId,
            browserUseSessionId: agentResult.sessionId || null,
            agentCreatedAt: new Date().toISOString(),
          },
          { merge: true },
        );
      } else if (agentResult?.failed) {
        await snap.ref.set(
          {
            status: 'agent_failed',
            agentFailedAt: new Date().toISOString(),
          },
          { merge: true },
        );
      }
    },
  );
}
