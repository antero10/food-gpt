import { FieldValue } from 'firebase-admin/firestore';
import {
  LOCAL_RESERVATIONS_COLLECTION,
  RESERVATION_QUEUE_COLLECTION,
} from '../../constants.js';
import { db } from '../../utils/firebase.js';
import { logger } from '../../utils/logger.js';
import { reservationConfirmationModel } from '../../utils/model.js';
import { addMessageToChat } from '../../utils/chatFirestore.js';

/**
 * Build a plain-text prompt describing the booking for the confirmation model.
 * @param {Record<string, unknown>} reservation
 */
function buildConfirmationPrompt(reservation) {
  const lines = [
    `Restaurant: ${reservation.restaurantName}`,
    `City: ${reservation.restaurantCity}`,
    `Date/time: ${reservation.reservationWhen}`,
    `Party size: ${reservation.partySize}`,
  ];
  if (reservation.email) lines.push(`Guest email: ${reservation.email}`);
  if (reservation.notes) lines.push(`Special requests: ${reservation.notes}`);
  return (
    'Write a WhatsApp confirmation for this reservation:\n\n' +
    lines.join('\n')
  );
}

/**
 * Handle a local-reservation job:
 * 1. Load the reservation_queue doc.
 * 2. Write a confirmed record to local_reservations.
 * 3. Generate a nice WhatsApp confirmation via Gemini.
 * 4. Push the message back to the user's conversation.
 *
 * @param {{ reservationId: string, userId: string }} job
 */
export async function handleLocalReservationJob({ reservationId, userId }) {
  if (!reservationId) {
    logger.warn({ step: 'local_reservation_skip', reason: 'no_reservation_id' }, 'Local reservation job missing reservationId');
    return;
  }

  const reservationSnap = await db
    .collection(RESERVATION_QUEUE_COLLECTION)
    .doc(reservationId)
    .get();

  if (!reservationSnap.exists) {
    logger.warn({ step: 'local_reservation_skip', reason: 'doc_not_found', reservationId }, 'Reservation queue doc not found');
    return;
  }

  const reservation = reservationSnap.data() || {};
  const effectiveUserId = userId || reservation.userId;

  if (!effectiveUserId) {
    logger.warn({ step: 'local_reservation_skip', reason: 'no_user_id', reservationId }, 'No userId on local reservation job or reservation doc');
    return;
  }

  // Write confirmed record to local_reservations.
  const localDoc = {
    reservationId,
    userId: effectiveUserId,
    restaurantName: reservation.restaurantName || '',
    restaurantCity: reservation.restaurantCity || '',
    reservationWhen: reservation.reservationWhen || '',
    partySize: reservation.partySize ?? 2,
    email: reservation.email || '',
    notes: reservation.notes || null,
    status: 'confirmed',
    reservedAt: FieldValue.serverTimestamp(),
  };

  const localRef = db.collection(LOCAL_RESERVATIONS_COLLECTION).doc(reservationId);
  await localRef.set(localDoc, { merge: true });

  logger.info(
    { step: 'local_reservation_created', reservationId, userId: effectiveUserId },
    'Local reservation record created',
  );

  // Generate confirmation message via Gemini.
  let confirmationText;
  try {
    const prompt = buildConfirmationPrompt(reservation);
    const result = await reservationConfirmationModel.generateContent({
      contents: [{ role: 'user', parts: [{ text: prompt }] }],
    });
    const parts = result.response?.candidates?.[0]?.content?.parts || [];
    confirmationText = parts
      .map((p) => (p && typeof p.text === 'string' ? p.text : ''))
      .filter(Boolean)
      .join('\n')
      .trim();
  } catch (err) {
    logger.warn({ err, step: 'local_reservation_confirmation_model_failed', reservationId }, 'Confirmation model failed; using fallback');
  }

  if (!confirmationText) {
    confirmationText =
      `Your reservation at ${reservation.restaurantName} in ${reservation.restaurantCity} ` +
      `for ${reservation.partySize} on ${reservation.reservationWhen} has been confirmed. Enjoy your meal!`;
  }

  // Send confirmation back to user.
  await addMessageToChat(effectiveUserId, 'model', confirmationText);

  logger.info(
    { step: 'local_reservation_confirmation_sent', reservationId, userId: effectiveUserId },
    'Reservation confirmation sent to user',
  );
}
