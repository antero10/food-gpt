import './loadEnv.js';
import './utils/firebase.js';
import { runDeliverOutboundSms } from './handlers/deliverOutboundSms.js';
import { runOnReservationQueueCreate } from './handlers/onReservationQueueCreate.js';
import { runTwilioWebhook } from './handlers/twilioWebhook.js';
import { runProcessRestaurantQueue } from './handlers/processRestaurantQueue.js';

export const deliverOutboundSms = runDeliverOutboundSms();
export const twilioWebhook = runTwilioWebhook();
export const processRestaurantQueue = runProcessRestaurantQueue();
export const onReservationQueueCreate = runOnReservationQueueCreate();
