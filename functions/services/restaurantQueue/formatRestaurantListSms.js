import {
  RESTAURANT_AGENT_FALLBACK_LIST_CTA_WHATSAPP,
  RESTAURANT_AGENT_LLM_PAYLOAD_NOTE_WHATSAPP,
  RESTAURANT_AGENT_LLM_USER_WRAPPER_WHATSAPP,
  restaurantAgentFallbackListHeadWhatsApp,
} from '../../constants/whatsappCopy.js';
import { restaurantAgentModel } from '../../utils/model.js';
import { collectVisibleTextFromParts } from '../../utils/modelResponseParts.js';
import { logger } from '../../utils/logger.js';

const MAX_VENUES_FOR_MODEL = 5;

function rankingLine(d) {
  const r = d?.ranking_data;
  if (!r || typeof r !== 'object') return null;
  return r.ranking_string || null;
}

function cuisineLine(d) {
  const list = d?.cuisine;
  if (!Array.isArray(list) || !list.length) return null;
  return list
    .map((c) => c?.localized_name || c?.name)
    .filter(Boolean)
    .slice(0, 2)
    .join(', ');
}

function fallbackListSms(job, venues) {
  const head = restaurantAgentFallbackListHeadWhatsApp(
    venues.length,
    job.address_string,
    job.reservationWhen,
    job.partySize,
  );
  const lines = venues.slice(0, MAX_VENUES_FOR_MODEL).map((v, i) => {
    const d = v.locationDetails && typeof v.locationDetails === 'object' ?
      v.locationDetails :
      null;
    const bits = [v.name];
    const rating = d?.rating ?? v.rating;
    const nrev = d?.num_reviews ?? v.reviewCount;
    if (rating) bits.push(`${rating}★`);
    if (nrev) bits.push(`${nrev} reviews`);
    const rk = d ? rankingLine(d) : null;
    if (rk) bits.push(rk);
    const price = d?.price_level;
    if (price) bits.push(price);
    const cu = d ? cuisineLine(d) : null;
    if (cu) bits.push(cu);
    const awards = Array.isArray(d?.awards) && d.awards.length ?
      `${d.awards.length} award(s)` :
      null;
    if (awards) bits.push(awards);
    if (v.restaurantCity) bits.push(v.restaurantCity);
    const url = (d?.web_url || v.tripadvisorUrl) ? `\n${d?.web_url || v.tripadvisorUrl}` : '';
    const lid = v.locationId || d?.location_id;
    const idTag = lid ? ` [id:${lid}]` : '';
    return `${i + 1}. ${bits.join(' · ')}${url}${idTag}`;
  });
  return [head, ...lines, RESTAURANT_AGENT_FALLBACK_LIST_CTA_WHATSAPP].join('\n');
}

/**
 * @param {{ job: Record<string, unknown>, venues: Array<Record<string, unknown>> }} input
 */
export async function formatRestaurantListSms({ job, venues }) {
  const venuesLimited = venues.slice(0, MAX_VENUES_FOR_MODEL);
  const payload = {
    partySize: job.partySize,
    reservationWhen: job.reservationWhen,
    address_string: job.address_string,
    search_term: job.search_term,
    venues: venuesLimited,
    note: RESTAURANT_AGENT_LLM_PAYLOAD_NOTE_WHATSAPP,
  };
  const userText =
    RESTAURANT_AGENT_LLM_USER_WRAPPER_WHATSAPP +
    JSON.stringify(payload, null, 2);

  logger.info({
    step: 'restaurant_list_llm_request',
    venueCount: venuesLimited.length,
    userId: job.userId,
    withDetailsCount: venuesLimited.filter((v) => v.locationDetails).length,
  }, 'Calling formatter model for restaurant WhatsApp message');

  const result = await restaurantAgentModel.generateContent({
    contents: [{ role: 'user', parts: [{ text: userText }] }],
  });

  const parts = result?.response?.candidates?.[0]?.content?.parts || [];
  const text = collectVisibleTextFromParts(parts);
  if (!text) {
    logger.warn({
      step: 'restaurant_list_llm_empty',
      userId: job.userId,
    }, 'Formatter returned no text; using WhatsApp template fallback');
    return fallbackListSms(job, venuesLimited);
  }
  return text;
}
