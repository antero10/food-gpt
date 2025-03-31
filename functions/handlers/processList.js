import { onMessagePublished } from 'firebase-functions/v2/pubsub';

export function runProcessList() {
  return onMessagePublished('shopping-lists', (event) => {
    try {
      const messageBuffer = event.data?.message?.data;

      if (!messageBuffer) {
        console.error('❌ No message data found');
        return;
      }

      const jsonString = Buffer.from(messageBuffer, 'base64').toString('utf-8');
      const parsed = JSON.parse(jsonString);
      const list = parsed.list;

      if (!Array.isArray(list)) {
        console.warn('⚠️ Invalid list format:', list);
        return;
      }

      console.log('🧾 Received shopping list from Pub/Sub:', list);
    } catch (err) {
      console.error('❌ Failed to process Pub/Sub message:', err);
    }
  });
}
          