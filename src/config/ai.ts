import { limits } from './limits';

/**
 * OpenRouter configuration. Model names are NEVER hardcoded: the default comes
 * from env, and the effective model is chosen at runtime from Settings (see
 * `lib/ai/settings.ts`). If no API key is set, the assistant is disabled
 * end-to-end — the floating button hides and every /api/ai route returns 503.
 */
export const aiConfig = {
  enabled:
    process.env.AI_ENABLED !== 'false' && Boolean(process.env.OPENROUTER_API_KEY),
  apiKey: process.env.OPENROUTER_API_KEY ?? '',
  baseUrl: process.env.OPENROUTER_BASE_URL ?? 'https://openrouter.ai/api/v1',
  defaultModel: process.env.OPENROUTER_DEFAULT_MODEL ?? '',
  siteUrl: process.env.OPENROUTER_SITE_URL ?? 'http://localhost:3000',
  siteName: process.env.OPENROUTER_SITE_NAME ?? 'PlayWithDocs',
  ...limits.ai,
} as const;

/** True when the server can talk to OpenRouter at all. */
export function isAiEnabled(): boolean {
  return aiConfig.enabled;
}
