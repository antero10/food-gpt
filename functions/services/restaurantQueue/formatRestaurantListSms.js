import { restaurantListFormatterModel } from '../../utils/model.js';
import { collectVisibleTextFromParts } from '../../utils/modelResponseParts.js';
import { logger } from '../../utils/logger.js';

function fallbackListSms(job, venues) {
  const head =
    `Here are ${venues.length} options near ${job.address_string}` +
    (job.reservationWhen ? ` for ${job.reservationWhen}` : '') +
    (job.partySize ? ` (party of ${job.partySize}).` : '.');
  const lines = venues.slice(0, 5).map((v, i) => {
    const bits = [v.name];
    if (v.rating) bits.push(`${v.rating}★`);
    if (v.neighborhood) bits.push(v.neighborhood);
    const url = v.tripadvisorUrl ? `\n${v.tripadvisorUrl}` : '';
    return `${i + 1}. ${bits.join(' · ')}${url}`;
  });
  return [head, ...lines, 'Reply with a number or name to book.'].join('\n');
}

/**
 * @param {{ job: Record<string, unknown>, venues: Array<Record<string, unknown>> }} input
 */
export async function formatRestaurantListSms({ job, venues }) {
  const payload = {
    partySize: job.partySize,
    reservationWhen: job.reservationWhen,
    address_string: job.address_string,
    search_term: job.search_term,
    venues,
  };
  const userText =
    'Format the following into one SMS for the user (follow your system rules).\n\n' +
    JSON.stringify(payload, null, 2);

  logger.info({
    step: 'restaurant_list_llm_request',
    venueCount: venues.length,
    userId: job.userId,
  }, 'Calling formatter model for restaurant SMS');

  const result = await restaurantListFormatterModel.generateContent({
    contents: [{ role: 'user', parts: [{ text: userText }] }],
  });

  const parts = result?.response?.candidates?.[0]?.content?.parts || [];
  const text = collectVisibleTextFromParts(parts);
  if (!text) {
    logger.warn({
      step: 'restaurant_list_llm_empty',
      userId: job.userId,
    }, 'Formatter returned no text; using template fallback');
    return fallbackListSms(job, venues);
  }
  return text;
}
