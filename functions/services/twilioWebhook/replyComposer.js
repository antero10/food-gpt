import { publishRestaurantJob } from '../../pubsub/publisher.js';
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
    `Got it — we queued a search: ${bits.join(' · ')}. We’ll follow up with options or a booking update.`;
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

  return modelText || FALLBACK_HELP;
}
