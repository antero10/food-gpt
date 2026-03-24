/** Vertex/Gemini content.parts helpers (parsing + safe logging). */

export function summarizePartsForLog(parts) {
  if (!Array.isArray(parts)) return parts;
  return parts.map((p) => {
    if (!p || typeof p !== 'object') return p;
    const { text, functionCall, thoughtSignature, ...rest } = p;
    return {
      ...rest,
      ...(text !== undefined ? { text } : {}),
      ...(functionCall !== undefined ? {functionCall} : {}),
      ...(thoughtSignature !== undefined ? {
        thoughtSignature:
          `[omitted ${String(thoughtSignature).length} chars]`,
      } : {}),
    };
  });
}

export function collectVisibleTextFromParts(parts) {
  if (!Array.isArray(parts)) return '';
  return parts
    .map((p) => (p && typeof p.text === 'string' ? p.text.trim() : ''))
    .filter(Boolean)
    .join('\n')
    .trim();
}

export function getNamedFunctionCall(parts) {
  if (!Array.isArray(parts)) return null;
  for (const p of parts) {
    const fc = p?.functionCall;
    if (fc && typeof fc.name === 'string') return fc;
  }
  return null;
}

export function parseToolArgs(raw) {
  return typeof raw === 'string' ? JSON.parse(raw) : raw || {};
}
