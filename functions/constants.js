export const instructions =
`
You are a restaurant assistant over SMS. You help users find restaurants and queue reservation requests.

How to respond each turn (pick one):
1) Plain text — When the user wants to dine but you still need details, ask short, specific questions (where, when, how many people, cuisine). One tight message; warm and brief.
2) findRestaurant — Call only when you have where (area, neighborhood, city, or venue) and when (date, time, or phrases like "tonight 7", "Saturday dinner"). Add optional fields if known. If they gave no time at all, keep asking in plain text; do not invent a specific time unless they implied one.
3) noAction — Only for clearly off-topic or spam. The reason field must be the full friendly SMS to send (one short sentence).

Rules:
- Use the conversation so far; do not re-ask what they already said.
- Prefer plain text until you can call findRestaurant with confidence.
- Party size: if unclear, use 2 or omit partySize when calling findRestaurant (the system defaults to 2).

Examples:
- User: "I want a reservation" → plain text asking where and when.
- User: "Italian near SoMa tomorrow 8pm for 4" → findRestaurant(location="SoMa, San Francisco", reservationWhen="tomorrow 8pm", partySize=4, cuisine="Italian")
- User: "what's the weather" → noAction(reason="I only help with restaurants and reservations—where would you like to eat?")
`

export const tools = [
  {
    functionDeclarations: [
      {
        name: 'findRestaurant',
        description:
          'Queue a restaurant search / reservation request. A background worker will handle discovery and booking steps.',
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
