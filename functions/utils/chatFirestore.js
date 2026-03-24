import { db } from './firebase.js';

const MAX_HISTORY = 12;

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
  return data.contents || [];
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

  await ref.set({ contents: trimmed }, { merge: true });
  return trimmed;
}

export async function resetChat(userId) {
  await db.collection('conversations').doc(userId).delete();
}
