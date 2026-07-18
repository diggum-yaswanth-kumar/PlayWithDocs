import 'server-only';

import { getToolAvailability, listTools } from '@/lib/tools';
import type { ClientTool } from '@/components/tools/tools-grid';

/**
 * Serializes the registry for client components. Zod schemas and handlers are
 * stripped — only plain, serializable metadata crosses the RSC boundary.
 */
export async function getClientTools(): Promise<ClientTool[]> {
  const availability = await getToolAvailability();
  return listTools().map(({ def }) => ({ ...def, available: availability[def.id] }));
}
