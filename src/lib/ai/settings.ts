import { db } from '@/lib/db';
import { aiConfig } from '@/config/ai';

/**
 * The effective AI model. Precedence: runtime Setting (chosen in the UI) →
 * env default. Never a source-hardcoded value. Cached briefly so the chat hot
 * path does not hit the DB on every message.
 */

const MODEL_KEY = 'ai.model';
let cache: { value: string; at: number } | null = null;
const TTL_MS = 5_000;

export async function getActiveModel(): Promise<string> {
  if (cache && Date.now() - cache.at < TTL_MS) return cache.value;

  const row = await db.setting.findUnique({ where: { key: MODEL_KEY } });
  const value = row?.value || aiConfig.defaultModel;
  cache = { value, at: Date.now() };
  return value;
}

export async function setActiveModel(model: string): Promise<void> {
  await db.setting.upsert({
    where: { key: MODEL_KEY },
    create: { key: MODEL_KEY, value: model },
    update: { value: model },
  });
  cache = { value: model, at: Date.now() };
}
