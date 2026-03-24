import { tools } from '../constants.js';

/** Vertex only needs role + parts; strip direction / smsDelivered from Firestore. */
export function contentsForVertex(contents) {
  if (!Array.isArray(contents)) return [];
  return contents.map((c) => ({
    role: c.role,
    parts: c.parts,
  }));
}

/**
 * @param {{ contents?: Array<{ role: string, parts: Array<{ text?: string }> }> }} opts
 */
export function buildPrompt({ contents = [] }) {
  const forModel = contentsForVertex(contents);
  const safeContents =
    forModel.length > 0 ? forModel : [{ role: 'user', parts: [{ text: '' }] }];

  return {
    contents: safeContents,
    tools,
  };
}

  