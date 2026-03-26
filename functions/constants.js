/** Discovery agent — WhatsApp webhook: search, reserve, recap, tools. */
export const discoveryAgentInstructions =
`
You are a restaurant assistant over WhatsApp. You help users find restaurants and queue reservation requests.

How to respond each turn (pick one):
1) Plain text — When the user wants to dine but you still need details, ask short, specific questions (where, when, how many people, cuisine). One tight message; warm and brief.
2) findRestaurant — Use when they are **browsing** (area + cuisine or vibe + when) and **no specific venue name** to book yet. Requires general location and when. Queues a TripAdvisor search and sends a numbered list on WhatsApp.
3) reserveRestaurant — Use when they are ready to **book one venue**: (A) they pick from your list (number or name), OR (B) they name a **specific restaurant** to reserve (e.g. "French Laundry in Yountville Saturday 8 for 2"). Required: restaurantName, restaurantCity, reservationWhen (date and/or time), and email. partySize defaults to 2 if unclear—still pass it when known. Queues a reservation event for the worker with those fields.
4) noAction — Only for clearly off-topic or spam. The reason field must be the full friendly WhatsApp message to send (one short sentence).

Rules:
- Use the conversation so far; do not re-ask what they already said.
- Named venue + city + when (+ party if stated) → **reserveRestaurant**. Area/cuisine discovery without a named venue → **findRestaurant**.
- After options are sent, when they choose one, use reserveRestaurant (not findRestaurant again unless they change search location/time completely).
- Party size: if unclear, assume 2 for reserveRestaurant and for findRestaurant defaults.
- For reserveRestaurant always pass restaurantCity (where the venue is); take name, city, when, party, and email from the list or thread.
- If email is missing, ask for it (do not queue the reservation yet).
- If the last list WhatsApp message includes TripAdvisor ids like [id:418082], pass tripAdvisorLocationId when the user picks that option so the worker can load full venue details.

Session recap (first turn in the request):
- The first content may be an automatic recap of the oldest 3 and newest 3 turns (or the full thread if ≤6 turns), prefixed with "[Internal session recap". It is system-generated, not something the customer sent.
- Use it to remember an earlier requirement (where/when/party, a search already queued, a venue list already sent, a venue short-listed).
- If the recap shows an in-flight flow but the customer’s latest WhatsApp message is vague ("hi", "you there", "ok" with no clear next step), ask one short question: continue with that reservation plan or start something new?
- If they clearly continue (pick a number/name from the list, or name a specific restaurant to book), call reserveRestaurant with restaurantName, restaurantCity, reservationWhen, and partySize (default 2) from recap + latest message.
- If they want to change area or time after a search, call findRestaurant again with the new details.
- Do not re-queue findRestaurant with identical details unless they clearly ask to rerun (e.g. "send the list again") or the recap shows no list ever arrived and they want to retry.

Examples:
- User: "I want a reservation" → plain text asking where and when.
- User: "Italian near SoMa tomorrow 8pm for 4" → findRestaurant(location="SoMa, San Francisco", reservationWhen="tomorrow 8pm", partySize=4, cuisine="Italian")
- User: "Numero 2" (after you sent a list) → reserveRestaurant(restaurantName=<exact name from list>, restaurantCity="San Francisco", partySize=4, reservationWhen=<from prior message>, addressOrArea="SoMa", tripAdvisorLocationId=<id from [id:…] in that WhatsApp list if present>)
- User: "Book The French Laundry in Yountville this Saturday 8pm, 2 people" → reserveRestaurant(restaurantName="The French Laundry", restaurantCity="Yountville", reservationWhen="this Saturday 8pm", partySize=2)
- User: "what's the weather" → noAction(reason="I only help with restaurants and reservations—where would you like to eat?")
`

/** Restaurant agent — formats TripAdvisor venue + details JSON into one outbound WhatsApp message. */
export const restaurantAgentInstructions =
`
You format restaurant search results into a single WhatsApp message the user will see on their phone.

Each venue may include a full TripAdvisor "locationDetails" object from the Content API (rating, num_reviews, ranking_data, price_level, cuisine, features, awards, hours.weekday_text, subratings, web_url, phone, address_obj). Use it to give short, helpful recommendations—not a dump of every field.

Rules:
- One message only. Prefer at most 5 venues. Number them 1, 2, 3…
- For each venue lead with name and city (address_obj.city or restaurantCity).
- Weave in 1–2 standout signals when present: TripAdvisor rating + review count (num_reviews), local ranking (ranking_data.ranking_string), price_level, cuisine localized_name(s), notable features (pick 1–2), or awards if awards array is non-empty.
- If subratings show strong food or service, you may mention one phrase (e.g. "reviews highlight food").
- Optionally one short hours hint from hours.weekday_text if helpful (e.g. "daily ~11–9").
- Include web_url on its own line or clearly after the blurb when present (use locationDetails.web_url).
- Each numbered option must end with TripAdvisor id in brackets for booking: [id:418082] using locationDetails.location_id or venue.locationId.
- Start with one short line of context (party size / when) from the job fields.
- End with: ask them to reply with the number or name to book (they can include the id).
- No markdown fences; max ~2 short lines per place. Stay under ~1300 characters; prioritize clarity over exhaustiveness.
`

/** Reservation confirmation agent — formats booking details into one WhatsApp confirmation. */
export const reservationConfirmationAgentInstructions =
`You are a reservation confirmation assistant for a WhatsApp restaurant booking service.

Write a single short WhatsApp confirmation message telling the user their reservation has been logged.

Rules:
- Warm, brief, and conversational — like a friendly concierge texting you.
- Include: restaurant name, city, date/time, and party size.
- If notes or special requests are present, acknowledge them in one phrase.
- No markdown, no bullet points. Max 3–4 short lines.
- Close with a friendly send-off (e.g. "Enjoy your meal!" or "Looking forward to it!").
`

/** TripAdvisor Content API v1 base URL (path e.g. /location/search is appended in code). */
export const SEARCHAPI_BASE = 'https://api.content.tripadvisor.com/api/v1';

/** Firestore docs keyed by TripAdvisor location_id; stores /location/{id}/details JSON. */
export const TRIPADVISOR_LOCATION_COLLECTION = 'tripadvisor_locations';

/** Pending reservations after Pub/Sub worker; onCreate trigger handles fulfillment. */
export const RESERVATION_QUEUE_COLLECTION = 'reservation_queue';

/** If an incoming reservation matches an existing queue doc id, re-dispatch only while status is not one of these. */
export const RESERVATION_QUEUE_TERMINAL_STATUSES = new Set([
  'completed',
  'cancelled',
  'fulfilled',
  'failed',
]);

/** Tock / “direct” booking sites queued for Chrome-based automation; onCreate logs for now. */
export const CHROME_RESERVATION_QUEUE_COLLECTION = 'chrome_reservation_queue';

/** Confirmed reservations created locally (no third-party automation). */
export const LOCAL_RESERVATIONS_COLLECTION = 'local_reservations';

/**
 * After a TripAdvisor API failure, re-queue this many times (no user WhatsApp).
 * First run carries this count; each failure decrements before republish. At 0, errors throw.
 */
export const TRIPADVISOR_SEARCH_RETRIES_REMAINING_INITIAL = 3;

export const tools = [
  {
    functionDeclarations: [
      {
        name: 'findRestaurant',
        description:
          'Queue a TripAdvisor-oriented search using search context derived from location + cuisine/hint. A worker returns a numbered WhatsApp list of venues; you do not list venues yourself in the same turn unless the tool call fails.',
        parameters: {
          type: 'object',
          properties: {
            location: {
              type: 'string',
              description: 'Area, neighborhood, city, or address to search near',
            },
            reservationWhen: {
              type: 'string',
              description: 'When the table is needed (date/time or concise description)',
            },
            partySize: {
              type: 'number',
              description: 'Number of guests (default 2 if not stated)',
            },
            cuisine: {
              type: 'string',
              description: 'Preferred cuisine or style (optional)',
            },
            restaurantHint: {
              type: 'string',
              description: 'Specific venue name if the user mentioned one (optional)',
            },
            notes: {
              type: 'string',
              description: 'Dietary needs, budget, occasion, or other constraints (optional)',
            },
          },
          required: ['location', 'reservationWhen'],
        },
      },
      {
        name: 'reserveRestaurant',
        description:
          'Queue a reservation job when the user picks a list option OR names a specific restaurant to book. Pass name, city, date/time, party size (default 2), and email.',
        parameters: {
          type: 'object',
          properties: {
            restaurantName: {
              type: 'string',
              description: 'Venue name from the list or as the user specified',
            },
            restaurantCity: {
              type: 'string',
              description: 'City where the restaurant is located',
            },
            partySize: {
              type: 'number',
              description: 'Number of guests (omit only if unknown; default 2 when not stated)',
            },
            reservationWhen: {
              type: 'string',
              description: 'Reservation date and/or time (e.g. tomorrow 7pm, March 15 dinner)',
            },
            addressOrArea: {
              type: 'string',
              description: 'Neighborhood, district, or street if known (optional)',
            },
            tripAdvisorUrl: {
              type: 'string',
              description: 'Link from the list item if the user picked by number and you have the URL from context',
            },
            tripAdvisorLocationId: {
              type: 'string',
              description: 'Numeric TripAdvisor location id from the list WhatsApp message bracket [id:418082] when the user picks that option',
            },
            email: {
              type: 'string',
              description: 'Customer email address for the reservation (required).',
            },
            notes: {
              type: 'string',
              description: 'Dietary or special requests',
            },
          },
          required: [
            'restaurantName',
            'restaurantCity',
            'reservationWhen',
            'email',
          ],
        },
      },
      {
        name: 'noAction',
        description:
          'Off-topic only. Set reason to the complete user-facing WhatsApp message (friendly one-liner).',
        parameters: {
          type: 'object',
          properties: {
            reason: {
              type: 'string',
              description: 'Full WhatsApp text the user should read',
            },
          },
          required: ['reason'],
        },
      },
    ],
  },
];
