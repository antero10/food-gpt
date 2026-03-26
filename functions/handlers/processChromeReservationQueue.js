import { onMessagePublished } from 'firebase-functions/v2/pubsub';
import {
  CHROME_RESERVATION_QUEUE_COLLECTION,
  RESERVATION_QUEUE_COLLECTION,
} from '../constants.js';
import { logger } from '../utils/logger.js';
import { db } from '../utils/firebase.js';
import { handleChromeReservationJob } from '../services/chromeReservation/handleChromeReservationJob.js';
import { TOPIC_CHROME_RESERVATION_JOBS } from '../pubsub/publisher.js';

export function runProcessChromeReservationQueue() {
  return onMessagePublished(
    TOPIC_CHROME_RESERVATION_JOBS,
    async (event) => {
      try {
        logger.info(
          {
            step: 'pubsub_receive',
            topic: TOPIC_CHROME_RESERVATION_JOBS,
            messageId: event.data?.message?.messageId,
          },
          'Chrome reservation message received',
        );

        const messageBuffer = event.data?.message?.data;
        if (!messageBuffer) {
          logger.error({ step: 'invalid_payload' }, 'No message data in chrome event');
          return;
        }

        const jsonString = Buffer.from(messageBuffer, 'base64').toString('utf-8');
        const job = JSON.parse(jsonString);
        console.log('job', job);
        if (
          job.type !== 'chrome-reservation' ||
          !job.chromeReservationDocId
        ) {
          logger.warn({ step: 'invalid_job', job }, 'Chrome job missing type/doc id');
          return;
        }

        const chromeReservationDocId = String(
          job.chromeReservationDocId,
        ).trim();
        const chromeRef = db
          .collection(CHROME_RESERVATION_QUEUE_COLLECTION)
          .doc(chromeReservationDocId);

        const nowIso = new Date().toISOString();
        let shouldProceed = false;

        // Atomically transition pending -> agent_requested to avoid races.
        await db.runTransaction(async (tx) => {
          const snap = await tx.get(chromeRef);
          if (!snap.exists) return;
          const data = snap.data() || {};
          if (data.status !== 'pending') return;
          shouldProceed = true;
          tx.set(
            chromeRef,
            {
              status: 'agent_requested',
              agentRequestedAt: nowIso,
            },
            { merge: true },
          );
        });

        if (!shouldProceed) {
          logger.info(
            {
              step: 'chrome_queue_skip_not_pending',
              chromeReservationDocId,
            },
            'Skipping chrome agent; doc not pending',
          );
          return;
        }

        const chromeSnap = await chromeRef.get();
        const chromeData = chromeSnap.exists ? chromeSnap.data() || {} : {};
        const reservationId = chromeData?.reservationId
          ? String(chromeData.reservationId)
          : '';

        let reservationData = {};
        if (reservationId) {
          const reservationSnap = await db
            .collection(RESERVATION_QUEUE_COLLECTION)
            .doc(reservationId)
            .get();
          reservationData = reservationSnap.exists ?
            reservationSnap.data() || {} :
            {};
        }

        const agentResult = await handleChromeReservationJob({
          chromeData,
          reservationData,
        });

        if (agentResult?.taskId) {
          await chromeRef.set(
            {
              status: 'agent_created',
              browserUseTaskId: agentResult.taskId,
              browserUseSessionId: agentResult.sessionId || null,
              agentCreatedAt: new Date().toISOString(),
            },
            { merge: true },
          );
        } else if (agentResult?.failed) {
          await chromeRef.set(
            {
              status: 'agent_failed',
              agentFailedAt: new Date().toISOString(),
            },
            { merge: true },
          );
        } else {
          await chromeRef.set(
            {
              status: 'agent_failed',
              agentFailedAt: new Date().toISOString(),
            },
            { merge: true },
          );
        }
      } catch (err) {
        logger.error({ err, step: 'error' }, 'Chrome reservation queue handler failed');
        throw err;
      }
    },
  );
}

