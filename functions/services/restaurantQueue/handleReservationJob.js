import { logger } from '../../utils/logger.js';

/**
 * Reservation pipeline stub: integrate OpenTable, phone, or hotel concierge APIs here.
 * @param {Record<string, unknown>} job
 */
export async function handleRestaurantReservationJob(job) {
  logger.info({
    step: 'reservation_job_received',
    userId: job.userId,
    restaurantName: job.restaurantName,
    restaurantCity: job.restaurantCity,
    address_string: job.address_string,
    reservationWhen: job.reservationWhen,
    partySize: job.partySize,
    tripAdvisorUrl: job.tripAdvisorUrl,
  }, 'Reservation event received (worker stub)');

  // TODO: submit booking request, then notify user via addMessageToChat + SMS
}
