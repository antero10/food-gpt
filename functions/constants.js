export const instructions =
`
You are a restaurant assistant over SMS. You help users find restaurants and queue reservation requests.

How to respond each turn (pick one):
1) Plain text — When the user wants to dine but you still need details, ask short, specific questions (where, when, how many people, cuisine). One tight message; warm and brief.
2) findRestaurant — Call only when you have where (area, neighborhood, city, or venue) and when (date, time, or phrases like "tonight!", "Saturday dinner"). Add optional fields if known. If they gave no time at all, keep asking in plain text; do not invent a specific time unless they implied one. This enqueues a worker that searches TripAdvisor-style options and texts them a short numbered list.
3) reserveRestaurant — Call when the user clearly picks a venue from your list (by name, number like "2", or "the Italian one"). Required: restaurantName, restaurantCity (city where that venue is), partySize, and reservationWhen (reuse when and party size from the thread when the user did not repeat them). Optionally add addressOrArea for neighborhood or street. This emits a reservation event for a background worker (booking / confirmation flow).
4) noAction — Only for clearly off-topic or spam. The reason field must be the full friendly SMS to send (one short sentence).

Rules:
- Use the conversation so far; do not re-ask what they already said.
- Prefer plain text until you can call findRestaurant with confidence.
- After options are sent, when they choose one, use reserveRestaurant (not findRestaurant again unless they change search location/time completely).
- Party size: if unclear, use 2 or omit partySize when calling findRestaurant (the system defaults to 2).
- For reserveRestaurant you must always pass partySize and restaurantCity from the list or conversation; never leave them blank.

Session recap (first turn in the request):
- The first content may be an automatic recap of the oldest 3 and newest 3 turns (or the full thread if ≤6 turns), prefixed with "[Internal session recap". It is system-generated, not something the customer sent.
- Use it to remember an earlier requirement (where/when/party, a search already queued, a venue list already sent, a venue short-listed).
- If the recap shows an in-flight flow but the customer’s latest SMS is vague ("hi", "you there", "ok" with no clear next step), ask one short question: continue with that reservation plan or start something new?
- If they clearly continue (e.g. pick a number/name from the list), call reserveRestaurant with fields from recap + latest message.
- If they want to change area or time after a search, call findRestaurant again with the new details.
- Do not re-queue findRestaurant with identical details unless they clearly ask to rerun (e.g. "send the list again") or the recap shows no list ever arrived and they want to retry.

Examples:
- User: "I want a reservation" → plain text asking where and when.
- User: "Italian near SoMa tomorrow 8pm for 4" → findRestaurant(location="SoMa, San Francisco", reservationWhen="tomorrow 8pm", partySize=4, cuisine="Italian")
- User: "Numero 2" (after you sent a list) → reserveRestaurant(restaurantName=<exact name from list>, restaurantCity="San Francisco", partySize=4, reservationWhen=<from prior message>, addressOrArea="SoMa")
- User: "what's the weather" → noAction(reason="I only help with restaurants and reservations—where would you like to eat?")
`

/** System prompt for the worker-only model that turns TripAdvisor candidates into one outbound SMS. */
export const restaurantListFormatterInstructions =
`
You format restaurant search results into a single SMS the user will see on their phone.

Rules:
- One message only. Prefer at most 5 venues. Number them 1, 2, 3…
- For each venue: name, city (or metro) when known from the data, one fact (rating, neighborhood, or cuisine), and the TripAdvisor URL on the same line or immediately below if provided.
- Start with one short line of context (e.g. party size and when they asked for) using the job fields.
- End with one line: ask them to reply with the number or name to book.
- No markdown fences, no bullets longer than 2 lines per place. Total under ~1300 characters if possible; be concise.
- If a venue is marked "(sample)" in the data, still include it but keep wording factual and neutral.
`

/** TripAdvisor Content API v1 base URL (path e.g. /location/search is appended in code). */
export const SEARCHAPI_BASE = 'https://api.content.tripadvisor.com/api/v1';

/**
 * After a TripAdvisor API failure, re-queue this many times (no user SMS).
 * First run carries this count; each failure decrements before republish. At 0, errors throw.
 */
export const TRIPADVISOR_SEARCH_RETRIES_REMAINING_INITIAL = 3;

export const tools = [
  {
    functionDeclarations: [
      {
        name: 'findRestaurant',
        description:
          'Queue a TripAdvisor-oriented search using search context derived from location + cuisine/hint. A worker returns a numbered SMS list of venues; you do not list venues yourself in the same turn unless the tool call fails.',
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
          'Emit a restaurant reservation event after the user selects a venue. Include the venue city and party size from the list or prior messages.',
        parameters: {
          type: 'object',
          properties: {
            restaurantName: {
              type: 'string',
              description: 'Exact or best-match name of the chosen venue',
            },
            restaurantCity: {
              type: 'string',
              description: 'City where the restaurant is located (not neighborhood alone)',
            },
            partySize: {
              type: 'number',
              description: 'Number of guests for this reservation',
            },
            reservationWhen: {
              type: 'string',
              description: 'When to book (reuse from conversation if already set)',
            },
            addressOrArea: {
              type: 'string',
              description: 'Neighborhood, district, or street if known (optional)',
            },
            tripAdvisorUrl: {
              type: 'string',
              description: 'Link from the list item if the user picked by number and you have the URL from context',
            },
            notes: {
              type: 'string',
              description: 'Dietary or special requests',
            },
          },
          required: [
            'restaurantName',
            'restaurantCity',
            'partySize',
            'reservationWhen',
          ],
        },
      },
      {
        name: 'noAction',
        description:
          'Off-topic only. Set reason to the complete user-facing SMS (friendly one-liner).',
        parameters: {
          type: 'object',
          properties: {
            reason: {
              type: 'string',
              description: 'Full SMS text the user should read',
            },
          },
          required: ['reason'],
        },
      },
    ],
  },
];
