import { onRequest } from 'firebase-functions/v2/https';
import { VertexAI } from '@google-cloud/vertexai';
import { buildPrompt } from '../utils/buildPrompt.js';
import { publishShoppingList } from '../pubsub/publisher.js';

const vertexAI = new VertexAI({ project: process.env.GCLOUD_PROJECT, location: 'us-central1' });
const model = vertexAI.getGenerativeModel({ model: 'gemini-1.5-pro' });

export const runTwilioWebhook = () => {
  return onRequest(async (req, res) => {
    const userMessage = req.body.Body || req.body.message;

    try {
      const prompt = buildPrompt(userMessage);
      const result = await model.generateContent(prompt);

      const part = result.response?.candidates?.[0]?.content?.parts?.[0];
      const toolCall = part?.functionCall;

      let responseMessage = 'Hi! Let me know what you’d like to cook or add to your grocery list.';

      if (toolCall?.name === 'processList') {
        const args = typeof toolCall.args === 'string' ? JSON.parse(toolCall.args) : toolCall.args || {};
        const list = args.list || [];

        if (Array.isArray(list) && list.length > 0) {
          await publishShoppingList('shopping-lists', list);
          responseMessage = `Thanks! We're processing your list: ${list.join(', ')}`;
        }
      } else if (toolCall?.name === 'noAction') {
        const args = typeof toolCall.args === 'string' ? JSON.parse(toolCall.args) : toolCall.args || {};
        responseMessage = args.reason || responseMessage;
      }

      res.status(200).send(responseMessage);
    } catch (err) {
      console.error('❌ Vertex/Gemini error:', err);
      res.status(500).send('Something went wrong while processing your message.');
    }
  });
}
