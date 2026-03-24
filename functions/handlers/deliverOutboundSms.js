import { onDocumentWritten } from 'firebase-functions/v2/firestore';
import { sendTwilioSms } from '../utils/twilioSms.js';
import { partsToPlainText } from '../utils/chatFirestore.js';

export function runDeliverOutboundSms() {
  return onDocumentWritten('conversations/{userId}', async (event) => {
    const userId = event.params.userId;
    if (!event.data?.after?.exists) return;

    const after = event.data.after.data();
    const contents = [...(after?.contents || [])];

    let changed = false;
    for (let i = 0; i < contents.length; i++) {
      const m = contents[i];
      const isOutbound =
        m?.direction === 'outbound' || m?.direction === 'outgoing';
      if (!isOutbound || m.smsDelivered) continue;

      const body = partsToPlainText(m.parts);
      if (!body) {
        contents[i] = { ...m, smsDelivered: true };
        changed = true;
        continue;
      }

      const sendResult = await sendTwilioSms(userId, body);
      if (sendResult?.skipped) {
        console.warn('[deliverOutboundSms] TWILIO_* not set; not marking smsDelivered');
        continue;
      }

      contents[i] = { ...m, smsDelivered: true };
      changed = true;
    }

    if (changed) {
      await event.data.after.ref.set({ contents }, { merge: true });
    }
  });
}
