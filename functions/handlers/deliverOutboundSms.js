import { onDocumentWritten } from 'firebase-functions/v2/firestore';
import { sendTwilioSms } from '../utils/twilioSms.js';
import { partsToPlainText } from '../utils/chatFirestore.js';
import { logger } from '../utils/logger.js';

export function runDeliverOutboundSms() {
  return onDocumentWritten('conversations/{userId}', async (event) => {
    const userId = event.params.userId;
    try {
      if (!event.data?.after?.exists) {
        logger.info({ step: 'skip_no_document', userId }, 'Document missing after write');
        return;
      }

      const after = event.data.after.data();
      const contents = [...(after?.contents || [])];

      logger.info({
        step: 'start',
        userId,
        messageCount: contents.length,
        op: event.data.before?.exists ? 'update' : 'create',
      }, 'Conversation write received');

      let changed = false;
      let outboundPending = 0;

      for (let i = 0; i < contents.length; i++) {
        const m = contents[i];
        const isOutbound =
          m?.direction === 'outbound' || m?.direction === 'outgoing';
        if (!isOutbound || m.smsDelivered) continue;

        outboundPending += 1;
        const body = partsToPlainText(m.parts);

        logger.info({
          step: 'outbound_pending',
          userId,
          index: i,
          role: m?.role,
          bodyLength: body.length,
          bodyPreview:
            body ?
              body.slice(0, 200) + (body.length > 200 ? '…' : '') :
              '(empty)',
        }, 'Outbound message needs WhatsApp delivery');

        if (!body) {
          contents[i] = { ...m, smsDelivered: true };
          changed = true;
          logger.info({
            step: 'mark_delivered_empty_body',
            userId,
            index: i,
          }, 'No text to send; marking smsDelivered');
          continue;
        }

        logger.info({
          step: 'twilio_request',
          userId,
          index: i,
          bodyLength: body.length,
        }, 'Calling Twilio');
        const sendResult = await sendTwilioSms(userId, body);
        if (sendResult?.skipped) {
          logger.warn({
            step: 'twilio_skipped_env',
            userId,
            index: i,
          }, 'Twilio credentials missing; smsDelivered unchanged');
          continue;
        }

        logger.info({
          step: 'twilio_ok',
          userId,
          index: i,
          messageSid: sendResult?.sid,
        }, 'Twilio send succeeded');
        contents[i] = { ...m, smsDelivered: true };
        changed = true;
      }

      if (changed) {
        logger.info({
          step: 'firestore_merge',
          userId,
          outboundMessagesHandled: outboundPending,
        }, 'Persisting smsDelivered flags');
        await event.data.after.ref.set({ contents }, { merge: true });
        logger.info({ step: 'merge_done', userId }, 'Firestore merge complete');
      } else {
        logger.info({ step: 'idle', userId }, 'No outbound WhatsApp work');
      }
    } catch (err) {
      logger.error({ err, step: 'error', userId }, 'Handler failed');
      throw err;
    }
  });
}
