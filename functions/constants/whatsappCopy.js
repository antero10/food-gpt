/** Discovery agent — synthetic recap turn (not a customer WhatsApp). */
export const DISCOVERY_RECAP_CONTEXT_PREFIX_WHATSAPP =
  '[Internal session recap — not a WhatsApp message from the customer. First/last 3 turns when the thread is longer than 6 messages; otherwise the full thread. Use this to see if a search, options list, or reservation was already in progress.]\n\n';

export const DISCOVERY_WHATSAPP_FALLBACK_HELP =
  'Tell me where you’d like to eat and when (day or time), and I’ll line up a search.';

export const DISCOVERY_WHATSAPP_FIND_NEED_WHEN_WHERE =
  'I still need where you want to eat and when—could you share those?';

export function discoveryWhatsAppFindSearchQueued(bitsJoin) {
  return (
    `Got it — search queued (${bitsJoin}). ` +
    'You’ll get a short list of places on WhatsApp shortly; reply with a name or number to book.'
  );
}

export const DISCOVERY_WHATSAPP_RESERVE_NEED_DETAILS =
  ‘Tell me which restaurant, which city it’s in, and when (date/time) so I can queue the reservation. Also, share your email for the booking confirmation. Party size defaults to 2 if you don’t say.’;

export const DISCOVERY_WHATSAPP_RESERVE_NEED_EMAIL =
  ‘Just need your email address to complete the reservation — what is it?’;

export function discoveryWhatsAppReservationQueued(
  restaurantName,
  restaurantCity,
  reservationWhen,
  partySize,
) {
  return (
    `Reservation request queued for ${restaurantName} in ${restaurantCity} — ${reservationWhen} ` +
    `(party of ${partySize}). We’ll follow up on WhatsApp with confirmation or next steps.`
  );
}

export function searchJobWhatsAppNoMatches(searchTerm, addressString, browseUrl) {
  return (
    `No TripAdvisor restaurant matches for "${searchTerm}" near ${addressString}. ` +
    `Try a different neighborhood or cuisine. Browse: ${browseUrl}`
  );
}

export const RESTAURANT_AGENT_LLM_USER_WRAPPER_WHATSAPP =
  'Format the following into one WhatsApp message for the user (follow your system rules).\n\n';

export const RESTAURANT_AGENT_LLM_PAYLOAD_NOTE_WHATSAPP =
  'Each venue may include locationDetails: full TripAdvisor /location/{id}/details payload ' +
  '(use rating, num_reviews, ranking_data, price_level, cuisine, features, awards, hours, subratings for recommendations).';

export function restaurantAgentFallbackListHeadWhatsApp(
  venueCount,
  addressString,
  reservationWhen,
  partySize,
) {
  let head = `Here are ${venueCount} options near ${addressString}`;
  if (reservationWhen) head += ` for ${reservationWhen}`;
  if (partySize) head += ` (party of ${partySize}).`;
  else head += '.';
  return head;
}

export const RESTAURANT_AGENT_FALLBACK_LIST_CTA_WHATSAPP =
  'Reply with a number or name to book.';
