import { getChatContents, addMessageToChat } from '../../utils/chatFirestore.js';
import { logger } from '../../utils/logger.js';
import {
  buildIncomingWebhookLogFields,
  parseTwilioWebhookBody,
} from './webhookRequest.js';
import { runAssistantModelTurn } from './assistantModelTurn.js';
import { composeAssistantReply } from './replyComposer.js';

const EMPTY_TWIML =
  '<?xml version="1.0" encoding="UTF-8"?><Response></Response>';

export async function handleTwilioWebhook(req, res) {
  logger.info(buildIncomingWebhookLogFields(req), 'Incoming webhook');

  const { userId, userMessage } = parseTwilioWebhookBody(req.body);
  await addMessageToChat(userId, 'user', userMessage);

  const contents = await getChatContents(userId);
  logger.info({
    step: 'history_loaded',
    turnCount: contents.length,
    contents: JSON.parse(JSON.stringify(contents)),
  }, 'Loaded conversation from Firestore');

  const { toolCall, modelText } = await runAssistantModelTurn(contents);
  const responseMessage = await composeAssistantReply({
    userId,
    toolCall,
    modelText,
  });

  logger.info({
    step: 'outgoing',
    branch: !toolCall ? 'text-only' : toolCall.name,
    responseLength: responseMessage?.length,
    responsePreview:
      typeof responseMessage === 'string' ?
        responseMessage.slice(0, 400) +
          (responseMessage.length > 400 ? '…' : '') :
        responseMessage,
  }, 'Prepared reply for chat');

  if (responseMessage) {
    await addMessageToChat(userId, 'model', responseMessage);
  }

  res.type('text/xml').status(200).send(EMPTY_TWIML);
  logger.info({ step: 'http_ok' }, 'Sent empty TwiML response');
}
