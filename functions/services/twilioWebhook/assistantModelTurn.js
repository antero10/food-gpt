import { buildPrompt } from '../../utils/buildPrompt.js';
import { model } from '../../utils/model.js';
import { logger } from '../../utils/logger.js';
import {
  summarizePartsForLog,
  collectVisibleTextFromParts,
  getNamedFunctionCall,
} from '../../utils/modelResponseParts.js';

/**
 * Run one model.generateContent pass for the current Firestore contents.
 * @param {Array<{ role: string, parts: unknown[] }>} contents
 */
export async function runAssistantModelTurn(contents) {
  const prompt = buildPrompt({ contents });
  logger.info({
    step: 'model_request',
    prompt: JSON.parse(JSON.stringify(prompt)),
  }, 'Calling model.generateContent');

  const result = await model.generateContent(prompt);

  const candidate = result.response?.candidates?.[0];
  const parts = candidate?.content?.parts || [];
  logger.info({
    step: 'model_response',
    finishReason: candidate?.finishReason,
    safetyRatings: candidate?.safetyRatings,
    partsRaw: summarizePartsForLog(parts),
  }, 'Model response received');

  const toolCall = getNamedFunctionCall(parts);
  const modelText = collectVisibleTextFromParts(parts);
  logger.info({
    step: 'parsed',
    hasToolCall: !!toolCall,
    toolName: toolCall?.name,
    toolArgs: toolCall?.args,
    modelTextLength: modelText.length,
    modelTextPreview:
      modelText.slice(0, 300) + (modelText.length > 300 ? '…' : ''),
  }, 'Parsed model output');

  return { candidate, parts, toolCall, modelText };
}
