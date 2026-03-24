import { PubSub } from '@google-cloud/pubsub';

const pubsub = new PubSub();

export const TOPIC_RESTAURANT_JOBS = 'restaurant-jobs';

/**
 * Enqueues a restaurant lookup / reservation job for worker functions.
 * @param {{ userId: string, location: string, reservationWhen: string, partySize?: number, cuisine?: string, restaurantHint?: string, notes?: string }} job
 */
export async function publishRestaurantJob(job) {
  const dataBuffer = Buffer.from(JSON.stringify(job));
  await pubsub.topic(TOPIC_RESTAURANT_JOBS).publishMessage({ data: dataBuffer });
  console.log('✅ Published restaurant job to Pub/Sub:', job);
}
