import { PubSub } from '@google-cloud/pubsub';

const pubsub = new PubSub();

export const publishShoppingList = async (topicName, list) => {
  const dataBuffer = Buffer.from(JSON.stringify({ list }));

  await pubsub.topic(topicName).publish(dataBuffer);
  console.log('✅ Published list to Pub/Sub:', list);
}
