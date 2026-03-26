import './loadEnv.js';
import './utils/firebase.js';
import { runDeliverOutboundSms } from './handlers/deliverOutboundSms.js';
import { runTwilioWebhook } from './handlers/twilioWebhook.js';
import { runProcessRestaurantIngestionQueue } from './handlers/processRestaurantIngestionQueue.js';
import { runProcessRestaurantQueue } from './handlers/processRestaurantQueue.js';
import { runProcessChromeReservationQueue } from './handlers/processChromeReservationQueue.js';
import { runProcessLocalReservationQueue } from './handlers/processLocalReservationQueue.js';

export const deliverOutboundSms = runDeliverOutboundSms();
export const twilioWebhook = runTwilioWebhook();
export const processRestaurantQueue = runProcessRestaurantQueue();
export const processRestaurantIngestionQueue = runProcessRestaurantIngestionQueue();
export const processChromeReservationQueue = runProcessChromeReservationQueue();
export const processLocalReservationQueue = runProcessLocalReservationQueue();
