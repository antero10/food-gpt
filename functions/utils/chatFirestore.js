import { db } from './firebase.js';
import { logger } from './logger.js';

const MAX_HISTORY = 12;
const MAX_INBOUND_HISTORY = 10;

export function partsToPlainText(parts) {
  if (!Array.isArray(parts)) return '';
  return parts
    .map((p) => (p && typeof p.text === 'string' ? p.text : ''))
    .filter(Boolean)
    .join('\n')
    .trim();
}

export async function getChatContents(userId) {
  const snapshot = await db.collection('conversations').doc(userId).get();
  const data = snapshot.exists ? snapshot.data() : {};
  const contents = data.contents || [];
  // Return only the last MAX_INBOUND_HISTORY inbound (user) messages for the model context.
  const inbound = contents.filter((c) => c.direction === 'inbound' || c.role === 'user');
  return inbound.slice(-MAX_INBOUND_HISTORY);
}

/**
 * @param {{ skipSms?: boolean }} [options] For model messages: if true, sets smsDelivered so no Twilio send.
 */
export async function addMessageToChat(userId, role, text, options = {}) {
  const { skipSms = false } = options;
  const ref = db.collection('conversations').doc(userId);
  const snapshot = await ref.get();
  const contents = snapshot.exists ? snapshot.data().contents || [] : [];

  const direction = role === 'user' ? 'inbound' : 'outbound';
  const entry = {
    role,
    direction,
    parts: [{ text }],
  };
  if (direction === 'outbound') {
    entry.smsDelivered = skipSms === true;
  }

  contents.push(entry);

  const trimmed = contents.slice(-MAX_HISTORY);

  logger.info({
    step: 'append_message',
    userId,
    role,
    direction: entry.direction,
    skipSms: direction === 'outbound' ? skipSms : undefined,
    textLength: typeof text === 'string' ? text.length : 0,
  }, 'Appending message to conversation');

  await ref.set({ contents: trimmed }, { merge: true });
  return trimmed;
}

export async function resetChat(userId) {
  await db.collection('conversations').doc(userId).delete();
}
