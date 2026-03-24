import { VertexAI } from '@google-cloud/vertexai';
import { instructions } from '../constants.js';

const vertex_ai = new VertexAI({
  project: 'foodgpt-648b6',
  location: 'us-central1',
});

export const model = vertex_ai.getGenerativeModel({
  model: 'gemini-2.5-flash',
  systemInstruction: {
    parts: [{ text: instructions }],
  },
});
