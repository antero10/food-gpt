import { onMessagePublished } from 'firebase-functions/v2/pubsub';
import { TOPIC_RESTAURANT_JOBS } from '../pubsub/publisher.js';

export function runProcessRestaurantQueue() {
  return onMessagePublished(TOPIC_RESTAURANT_JOBS, (event) => {
    try {
      const messageBuffer = event.data?.message?.data;
      if (!messageBuffer) {
        console.error('❌ No message data found');
        return;
      }

      const jsonString = Buffer.from(messageBuffer, 'base64').toString('utf-8');
      const job = JSON.parse(jsonString);

      if (!job || typeof job.location !== 'string') {
        console.warn('⚠️ Invalid restaurant job payload:', job);
        return;
      }
      console.log('🍽️ Received restaurant job from Pub/Sub:', job);
      // Worker: search venues, availability, create reservation, notify user, etc.
    } catch (err) {
      console.error('❌ Failed to process restaurant Pub/Sub message:', err);
    }
  });
}
