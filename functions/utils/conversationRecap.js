import { partsToPlainText } from './chatFirestore.js';

const TURN_PREVIEW_CHARS = 450;

function previewTurnText(parts) {
  const t = partsToPlainText(parts);
  if (!t) return '(no text)';
  return t.length <= TURN_PREVIEW_CHARS ? t : `${t.slice(0, TURN_PREVIEW_CHARS)}…`;
}

function formatTurn(contents, index, total) {
  const c = contents[index];
  if (!c) return '';
  const role = c.role === 'user' ? 'User' : 'Assistant';
  const body = previewTurnText(c.parts);
  return `  [${index + 1}/${total}] ${role}: ${body}`;
}

/**
 * First 3 and last 3 messages (plain text) for model context when the thread is long.
 * If ≤6 turns, lists all. Omits tool-only parts (no visible text) as "(no text)".
 *
 * @param {Array<{ role: string, parts?: unknown[] }>} contents
 * @returns {string}
 */
export function buildFirstAndLastMessagesRecap(contents) {
  if (!Array.isArray(contents) || contents.length === 0) return '';

  const n = contents.length;
  const lines = [];

  if (n <= 6) {
    lines.push('Thread (all turns, oldest first):');
    for (let i = 0; i < n; i++) lines.push(formatTurn(contents, i, n));
  } else {
    lines.push('Earlier (first 3 turns):');
    for (let i = 0; i < 3; i++) lines.push(formatTurn(contents, i, n));
    lines.push('Latest (last 3 turns):');
    for (let i = n - 3; i < n; i++) lines.push(formatTurn(contents, i, n));
  }

  return lines.join('\n');
}

/** Prefix for the synthetic user turn prepended to the model request. */
export const INTERNAL_RECAP_USER_PREFIX =
  '[Internal session recap — not an SMS from the customer. First/last 3 turns when the thread is longer than 6 messages; otherwise the full thread. Use this to see if a search, options list, or reservation was already in progress.]\n\n';
