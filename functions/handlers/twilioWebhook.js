import { onRequest } from 'firebase-functions/v2/https';
import { buildPrompt } from '../utils/buildPrompt.js';
import { publishRestaurantJob } from '../pubsub/publisher.js';
import { getChatContents, addMessageToChat } from '../utils/chatFirestore.js';
import { model } from '../utils/model.js';

const LOG = '[twilioWebhook]';

function summarizePartsForLog(parts) {
  if (!Array.isArray(parts)) return parts;
  return parts.map((p) => {
    if (!p || typeof p !== 'object') return p;
    const { text, functionCall, thoughtSignature, ...rest } = p;
    return {
      ...rest,
      ...(text !== undefined ? { text } : {}),
      ...(functionCall !== undefined ? { functionCall } : {}),
      ...(thoughtSignature !== undefined ?
        { thoughtSignature: `[omitted ${String(thoughtSignature).length} chars]` } :
        {}),
    };
  });
}

function collectVisibleTextFromParts(parts) {
  if (!Array.isArray(parts)) return '';
  return parts
    .map((p) => (p && typeof p.text === 'string' ? p.text.trim() : ''))
    .filter(Boolean)
    .join('\n')
    .trim();
}

function getNamedFunctionCall(parts) {
  if (!Array.isArray(parts)) return null;
  for (const p of parts) {
    const fc = p?.functionCall;
    if (fc && typeof fc.name === 'string') return fc;
  }
  return null;
}

export function runTwilioWebhook() {
  return onRequest(async (req, res) => {
    try {
      console.log(LOG, 'incoming', {
        method: req.method,
        contentType: req.get('content-type'),
        bodyKeys: req.body && typeof req.body === 'object' ? Object.keys(req.body) : [],
        from: req.body?.From,
        bodyPreview:
          typeof req.body?.Body === 'string' ?
            req.body.Body.slice(0, 200) + (req.body.Body.length > 200 ? '…' : '') :
            req.body?.Body,
        message: req.body?.message,
      });

      const userId = req.body.From || 'default-user';
      const userMessage = req.body.Body || req.body.message;

      await addMessageToChat(userId, 'user', userMessage);

      const contents = await getChatContents(userId);
      console.log(LOG, 'firestore conversation turns', contents.length, {
        contents: JSON.parse(JSON.stringify(contents)),
      });

      const prompt = buildPrompt({ contents });
      console.log(LOG, 'generateContent request', JSON.parse(JSON.stringify(prompt)));

      const result = await model.generateContent(prompt);

      const candidate = result.response?.candidates?.[0];
      const parts = candidate?.content?.parts || [];
      console.log(LOG, 'generateContent response meta', {
        finishReason: candidate?.finishReason,
        safetyRatings: candidate?.safetyRatings,
        partsRaw: summarizePartsForLog(parts),
      });

      const toolCall = getNamedFunctionCall(parts);
      const modelText = collectVisibleTextFromParts(parts);
      console.log(LOG, 'parsed', {
        hasToolCall: !!toolCall,
        toolName: toolCall?.name,
        toolArgs: toolCall?.args,
        modelTextLength: modelText.length,
        modelTextPreview: modelText.slice(0, 300) + (modelText.length > 300 ? '…' : ''),
      });
      const fallbackHelp =
        'Tell me where you’d like to eat and when (day or time), and I’ll line up a search.';

      let responseMessage;

      if (!toolCall) {
        responseMessage = modelText || fallbackHelp;
      } else if (toolCall.name === 'findRestaurant') {
        const args = typeof toolCall.args === 'string' ? JSON.parse(toolCall.args) : toolCall.args || {};
        const location = (args.location || '').trim();
        const reservationWhen = (args.reservationWhen || '').trim();

        if (location && reservationWhen) {
          const partySize = typeof args.partySize === 'number' && args.partySize > 0 ? args.partySize : 2;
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
          const confirmation = `Got it — we queued a search: ${bits.join(' · ')}. We’ll follow up with options or a booking update.`;
          responseMessage = modelText ? `${modelText}\n\n${confirmation}` : confirmation;
        } else {
          responseMessage =
            modelText ||
            'I still need where you want to eat and when—could you share those?';
        }
      } else if (toolCall.name === 'noAction') {
        const args = typeof toolCall.args === 'string' ? JSON.parse(toolCall.args) : toolCall.args || {};
        responseMessage = (args.reason && String(args.reason).trim()) || modelText || fallbackHelp;
      } else {
        responseMessage = modelText || fallbackHelp;
      }

      console.log(LOG, 'outgoing', {
        branch: !toolCall ?
          'text-only' :
          toolCall.name,
        responseLength: responseMessage?.length,
        responsePreview:
          typeof responseMessage === 'string' ?
            responseMessage.slice(0, 400) + (responseMessage.length > 400 ? '…' : '') :
            responseMessage,
      });

      if (responseMessage) {
        // Firestore onWrite sees direction=outbound, sends SMS via Twilio; empty TwiML avoids double-send.
        await addMessageToChat(userId, 'model', responseMessage);
      }

      const emptyTwiML =
        '<?xml version="1.0" encoding="UTF-8"?><Response></Response>';
      res.type('text/xml').status(200).send(emptyTwiML);
    } catch (err) {
      console.error(LOG, 'failed', err?.stack || err);
      res.status(500).send(err);
    }
  });
}
