import { logger } from '../../utils/logger.js';
import {
  getTripAdvisorLocationDetails,
  summarizeTripAdvisorDetails,
} from '../../utils/tripAdvisorLocationCache.js';
import { enqueueReservationQueueDocIfNew } from '../../utils/reservationQueueFirestore.js';

/**
 * Reservation worker: receives Pub/Sub job after the user chooses a list item or names a venue.
 * @param {Record<string, unknown>} job
 */
export async function handleRestaurantReservationJob(job) {
  const partySize =
    typeof job.partySize === 'number' && job.partySize > 0 ? job.partySize : 2;

  const tripAdvisorLocationId =
    job.tripAdvisorLocationId ?
      String(job.tripAdvisorLocationId).trim() :
      undefined;

  logger.info(
    {
      step: 'reservation_job_start',
      userId: job.userId,
      restaurantName: job.restaurantName,
      restaurantCity: job.restaurantCity,
      reservationWhen: job.reservationWhen,
      partySize: job.partySize,
      tripAdvisorLocationId,
    },
    'Reservation job started',
  );

  const reservation = {
    restaurantName: String(job.restaurantName || '').trim(),
    restaurantCity: String(job.restaurantCity || '').trim(),
    partySize,
    reservationWhen: String(job.reservationWhen || '').trim(),
    address_string: String(job.address_string || '').trim() || undefined,
    tripAdvisorUrl: job.tripAdvisorUrl ?
      String(job.tripAdvisorUrl).trim() :
      undefined,
    tripAdvisorLocationId,
    notes: job.notes ? String(job.notes).trim() : undefined,
  };

  let tripAdvisorSummary = null;
  if (tripAdvisorLocationId) {
    try {
      logger.info(
        {
          step: 'reservation_job_tripadvisor_lookup',
          tripAdvisorLocationId,
        },
        'Loading TripAdvisor location (cache or API)',
      );
      const details = await getTripAdvisorLocationDetails(tripAdvisorLocationId);
      tripAdvisorSummary = summarizeTripAdvisorDetails(details);
      logger.info(
        {
          step: 'reservation_job_tripadvisor_loaded',
          tripAdvisorLocationId,
          tripAdvisorSummary,
        },
        'TripAdvisor details for reservation',
      );
    } catch (err) {
      logger.warn(
        { err, step: 'reservation_job_tripadvisor_failed', tripAdvisorLocationId },
        'Could not load TripAdvisor details for reservation',
      );
    }
  }

  logger.info(
    {
      step: 'reservation_job_received',
      userId: job.userId,
      reservation,
      tripAdvisorSummary,
    },
    'Reservation job ready (name, city, party, date/time)',
  );

  await enqueueReservationQueueDocIfNew({
    userId: String(job.userId),
    reservation,
    tripAdvisorSummary,
  });
  // Fulfillment: see onReservationQueueCreate (booking provider + user WhatsApp).
}
