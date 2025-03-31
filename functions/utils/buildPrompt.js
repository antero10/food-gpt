import { instructions, tools } from "../constants.js";

export const buildPrompt = (userMessage) => {
    return {
      context: {
        instructions,
        data: { raw_input: userMessage }
      },
      contents: [
        {
          role: 'user',
          parts: [{ text: userMessage || ' ' }] // ✅ ensure non-empty string
        }
      ],
      toolConfig: {
        functionCallingConfig: {
          mode: 'ANY',
          allowedFunctionNames: ['processList', 'noAction']
        }
      }
    
    }
}
  