import { onRequest } from 'firebase-functions/v2/https';
import { logger } from '../utils/logger.js';
import { handleTwilioWebhook } from '../services/twilioWebhook/handleWebhook.js';

export function runTwilioWebhook() {
  return onRequest(async (req, res) => {
    try {
      await handleTwilioWebhook(req, res);
    } catch (err) {
      logger.error({ err, step: 'error' }, 'Webhook handler failed');
      res.status(500).send(err);
    }
  });
}
