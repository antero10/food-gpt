import { tools } from '../constants.js';
import {
  buildFirstAndLastMessagesRecap,
  INTERNAL_RECAP_USER_PREFIX,
} from './conversationRecap.js';

/** Vertex only needs role + parts; strip direction / smsDelivered from Firestore. */
export function contentsForVertex(contents) {
  if (!Array.isArray(contents)) return [];
  return contents.map((c) => ({
    role: c.role,
    parts: c.parts,
  }));
}

/**
 * @param {{ contents?: Array<{ role: string, parts: Array<{ text?: string }> }> }} [opts]
 */
export function buildPrompt({ contents = [] } = {}) {
  const forModel = contentsForVertex(contents);
  const safeContents =
    forModel.length > 0 ? forModel : [{ role: 'user', parts: [{ text: '' }] }];

  const recap = buildFirstAndLastMessagesRecap(contents);
  const recapTurns = recap ?
    [{
      role: 'user',
      parts: [{ text: `${INTERNAL_RECAP_USER_PREFIX}${recap}` }],
    }] :
    [];

  return {
    contents: [...recapTurns, ...safeContents],
    tools,
  };
}

  