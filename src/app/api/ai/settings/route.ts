import { z } from 'zod';

import { withRoute, jsonOk, jsonFail, ApiError } from '@/lib/api';
import { aiConfig } from '@/config/ai';
import { listModels } from '@/lib/ai/openrouter';
import { getActiveModel, setActiveModel } from '@/lib/ai/settings';

/** Reads the active AI model. */
export const GET = withRoute(async () => {
  if (!aiConfig.enabled) return jsonFail('AI_DISABLED', 'The assistant is disabled.', 503);
  return jsonOk({ active: await getActiveModel(), default: aiConfig.defaultModel });
});

const putSchema = z.object({ model: z.string().min(1).max(200) });

/** Switches the active AI model (admin action, applies instance-wide). */
export const PUT = withRoute(async (req) => {
  if (!aiConfig.enabled) return jsonFail('AI_DISABLED', 'The assistant is disabled.', 503);

  const parsed = putSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) throw new ApiError('INVALID', 'Provide a model id.', 422);

  // Validate against the live catalogue and require tool support — a non-tool
  // model would break the agent silently.
  const models = await listModels();
  const chosen = models.find((m) => m.id === parsed.data.model);
  if (!chosen) throw new ApiError('UNKNOWN_MODEL', 'That model is not available on OpenRouter.', 422);
  if (!chosen.supportsTools) {
    throw new ApiError(
      'NO_TOOL_SUPPORT',
      `${chosen.name} does not support tool calling, which the assistant needs.`,
      422,
    );
  }

  await setActiveModel(parsed.data.model);
  return jsonOk({ active: parsed.data.model });
});
