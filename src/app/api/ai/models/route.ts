import { withRoute, jsonOk, jsonFail } from '@/lib/api';
import { aiConfig } from '@/config/ai';
import { listModels } from '@/lib/ai/openrouter';
import { getActiveModel } from '@/lib/ai/settings';

/** Lists OpenRouter models (tool-capable ones flagged) + the active selection. */
export const GET = withRoute(async () => {
  if (!aiConfig.enabled) {
    return jsonFail('AI_DISABLED', 'The assistant is disabled.', 503);
  }
  const [models, active] = await Promise.all([listModels(), getActiveModel()]);
  return jsonOk({ models, active, default: aiConfig.defaultModel });
});
