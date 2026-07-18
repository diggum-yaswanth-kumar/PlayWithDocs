import { jsonOk, withRoute } from '@/lib/api';
import { getToolAvailability, listTools } from '@/lib/tools';

export const runtime = 'nodejs';

/**
 * GET /api/tools — the catalogue, derived straight from the registry, with
 * per-tool availability from the binary probe. The UI grid and the AI's tool
 * schema both consume this same source of truth.
 */
export const GET = withRoute(async () => {
  const availability = await getToolAvailability();
  const tools = listTools().map(({ def, aiName }) => ({
    ...def,
    aiName,
    available: availability[def.id],
  }));
  return jsonOk({ tools });
});
