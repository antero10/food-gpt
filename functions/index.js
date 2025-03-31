import { runTwilioWebhook } from './handlers/twilioWebhook.js';
import { runProcessList } from './handlers/processList.js';

export const twilioWebhook = runTwilioWebhook();
export const processList = runProcessList();
