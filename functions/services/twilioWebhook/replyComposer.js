import {
  DISCOVERY_WHATSAPP_FALLBACK_HELP,
  DISCOVERY_WHATSAPP_FIND_NEED_WHEN_WHERE,
  DISCOVERY_WHATSAPP_RESERVE_NEED_DETAILS,
  DISCOVERY_WHATSAPP_RESERVE_NEED_EMAIL,
  discoveryWhatsAppFindSearchQueued,
  discoveryWhatsAppReservationQueued,
} from '../../constants/whatsappCopy.js';
import {
  publishRestaurantJob,
  publishRestaurantReservationJob,
} from '../../pubsub/publisher.js';
import { parseToolArgs } from '../../utils/modelResponseParts.js';

async function replyForFindRestaurant(userId, toolCall, modelText) {
  const args = parseToolArgs(toolCall.args);
  const location = (args.location || '').trim();
  const reservationWhen = (args.reservationWhen || '').trim();

  if (!location || !reservationWhen) {
    return modelText || DISCOVERY_WHATSAPP_FIND_NEED_WHEN_WHERE;
  }

  const partySize =
    typeof args.partySize === 'number' && args.partySize > 0 ? args.partySize : 2;
  await publishRestaurantJob({
    userId,
    location,
    reservationWhen,
    partySize,
    cuisine: args.cuisine || undefined,
    restaurantHint: args.restaurantHint || undefined,
    notes: args.notes || undefined,
  });

  const bits = [`${location}`, `${reservationWhen}`, `party of ${partySize}`];
  if (args.cuisine) bits.push(args.cuisine);
  const confirmation = discoveryWhatsAppFindSearchQueued(bits.join(' · '));
  return modelText ? `${modelText}\n\n${confirmation}` : confirmation;
}

function replyForNoAction(toolCall, modelText) {
  const args = parseToolArgs(toolCall.args);
  return (
    (args.reason && String(args.reason).trim()) ||
    modelText ||
    DISCOVERY_WHATSAPP_FALLBACK_HELP
  );
}

async function replyForReserveRestaurant(userId, toolCall, modelText) {
  const args = parseToolArgs(toolCall.args);
  const restaurantName = (args.restaurantName || '').trim();
  const restaurantCity = (
    args.restaurantCity ||
    args.city ||
    ''
  ).trim();
  const email = (args.email || '').trim();
  const reservationWhen = (args.reservationWhen || '').trim();
  const addressOrArea = (
    args.addressOrArea ||
    args.location ||
    ''
  ).trim();
  const partySize =
    typeof args.partySize === 'number' && args.partySize > 0 ?
      args.partySize :
      2;

  if (!restaurantName || !reservationWhen || !restaurantCity) {
    return modelText || DISCOVERY_WHATSAPP_RESERVE_NEED_DETAILS;
  }
  if (!email) {
    return modelText || DISCOVERY_WHATSAPP_RESERVE_NEED_EMAIL;
  }

  const tripAdvisorLocationId = (args.tripAdvisorLocationId || args.locationId || '')
    .toString()
    .trim();

  await publishRestaurantReservationJob({
    userId,
    restaurantName,
    restaurantCity,
    address_string: addressOrArea || undefined,
    reservationWhen,
    partySize,
    email,
    notes: args.notes || undefined,
    tripAdvisorUrl: args.tripAdvisorUrl || undefined,
    tripAdvisorLocationId: tripAdvisorLocationId || undefined,
  });

  const confirmation = discoveryWhatsAppReservationQueued(
    restaurantName,
    restaurantCity,
    reservationWhen,
    partySize,
  );
  return modelText ? `${modelText}\n\n${confirmation}` : confirmation;
}

/**
 * Turn model output + tool calls into the WhatsApp body to store and deliver.
 * @param {{ userId: string, toolCall: { name?: string, args?: unknown } | null, modelText: string }} input
 */
export async function composeAssistantReply({ userId, toolCall, modelText }) {
  if (!toolCall) {
    return modelText || DISCOVERY_WHATSAPP_FALLBACK_HELP;
  }

  if (toolCall.name === 'findRestaurant') {
    return replyForFindRestaurant(userId, toolCall, modelText);
  }

  if (toolCall.name === 'noAction') {
    return replyForNoAction(toolCall, modelText);
  }

  if (toolCall.name === 'reserveRestaurant') {
    return replyForReserveRestaurant(userId, toolCall, modelText);
  }

  return modelText || DISCOVERY_WHATSAPP_FALLBACK_HELP;
}
