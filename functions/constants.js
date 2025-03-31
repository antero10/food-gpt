export const instructions =
`
You are a friendly grocery assistant chatbot.

Your goal is to help the user build a shopping list.

- If the user greets you (e.g., "hello", "hi", "hey"), respond with a helpful welcome message. Do not call any function.
- If the user gives a list of items or says what they want to cook (e.g., "I want to make pizza"), infer a grocery list and call the 'processList' function.
- Only call the 'processList' function when you're confident the message represents a real shopping list or cooking intent.
- In all other cases, reply conversationally and do NOT call any tool.

If you're unsure, prefer responding to the user rather than calling a function.
`

export const tools = [
    {
      functionDeclarations: [
        {
          name: 'processList',
          description: 'Call this only if the user has clearly provided a list of grocery items or wants to cook something',
          parameters: {
            type: 'object',
            properties: {
              list: {
                type: 'array',
                items: { type: 'string' },
                description: 'The list of grocery items'
              }
            },
            required: ['list']
          }
        },
        {
          name: 'noAction',
          description: 'Use this if the user did not say anything related to groceries or shopping.',
          parameters: {
            type: 'object',
            properties: {
              reason: {
                type: 'string',
                description: 'Why you decided not to do anything'
              }
            },
            required: ['reason']
          }
        }
      ]
    }
  ];