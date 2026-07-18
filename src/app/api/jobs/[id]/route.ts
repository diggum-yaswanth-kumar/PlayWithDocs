import type { NextRequest } from 'next/server';

import { jsonOk, withRoute } from '@/lib/api';
import { getJobForSession } from '@/lib/queue';

export const runtime = 'nodejs';

type Ctx = { params: Promise<{ id: string }> };

/** GET /api/jobs/:id — status + progress + outputs. Polled by the UI. */
export const GET = withRoute<Ctx>(async (_req: NextRequest, { sessionId, params }) => {
  const { id } = await params;
  const job = await getJobForSession(id, sessionId);
  return jsonOk({ job });
});
