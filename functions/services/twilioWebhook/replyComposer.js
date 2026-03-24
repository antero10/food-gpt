import {
  publishRestaurantJob,
  publishRestaurantReservationJob,
} from '../../pubsub/publisher.js';
import { parseToolArgs } from '../../utils/modelResponseParts.js';

const FALLBACK_HELP =
  'Tell me where you’d like to eat and when (day or time), and I’ll line up a search.';

async function replyForFindRestaurant(userId, toolCall, modelText) {
  const args = parseToolArgs(toolCall.args);
  const location = (args.location || '').trim();
  const reservationWhen = (args.reservationWhen || '').trim();

  if (!location || !reservationWhen) {
    return (
      modelText ||
      'I still need where you want to eat and when—could you share those?'
    );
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
  const confirmation =
    `Got it — search queued (${bits.join(' · ')}). You’ll get a short list of places by text shortly; reply with a name or number to book.`;
  return modelText ? `${modelText}\n\n${confirmation}` : confirmation;
}

function replyForNoAction(toolCall, modelText) {
  const args = parseToolArgs(toolCall.args);
  return (
    (args.reason && String(args.reason).trim()) ||
    modelText ||
    FALLBACK_HELP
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
  const reservationWhen = (args.reservationWhen || '').trim();
  const addressOrArea = (
    args.addressOrArea ||
    args.location ||
    ''
  ).trim();
  const partySize =
    typeof args.partySize === 'number' && args.partySize > 0 ?
      args.partySize :
      null;

  if (!restaurantName || !reservationWhen || !restaurantCity || partySize == null) {
    return (
      modelText ||
      'Tell me which restaurant (and which city it’s in), party size, and the time so I can queue the reservation.'
    );
  }

  await publishRestaurantReservationJob({
    userId,
    restaurantName,
    restaurantCity,
    address_string: addressOrArea || undefined,
    reservationWhen,
    partySize,
    notes: args.notes || undefined,
    tripAdvisorUrl: args.tripAdvisorUrl || undefined,
  });

  const confirmation =
    `Reservation request queued for ${restaurantName} in ${restaurantCity} — ${reservationWhen} (party of ${partySize}). We’ll follow up with confirmation or next steps.`;
  return modelText ? `${modelText}\n\n${confirmation}` : confirmation;
}

/**
 * Turn model output + tool calls into the SMS body to store and deliver.
 * @param {{ userId: string, toolCall: { name?: string, args?: unknown } | null, modelText: string }} input
 */
export async function composeAssistantReply({ userId, toolCall, modelText }) {
  if (!toolCall) {
    return modelText || FALLBACK_HELP;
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

  return modelText || FALLBACK_HELP;
}
