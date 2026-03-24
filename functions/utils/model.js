import { VertexAI } from '@google-cloud/vertexai';
import {
  discoveryAgentInstructions,
  restaurantAgentInstructions,
} from '../constants.js';

const vertex_ai = new VertexAI({
  project: 'foodgpt-648b6',
  location: 'us-central1',
});

/** Discovery agent model (Twilio / WhatsApp). */
export const model = vertex_ai.getGenerativeModel({
  model: 'gemini-2.5-flash',
  systemInstruction: {
    parts: [{ text: discoveryAgentInstructions }],
  },
});

/** Restaurant agent model: TripAdvisor list → one WhatsApp message. */
export const restaurantAgentModel = vertex_ai.getGenerativeModel({
  model: 'gemini-2.5-flash',
  systemInstruction: {
    parts: [{ text: restaurantAgentInstructions }],
  },
});
