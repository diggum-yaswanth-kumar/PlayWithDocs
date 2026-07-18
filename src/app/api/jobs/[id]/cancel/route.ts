import type { NextRequest } from 'next/server';

import { jsonOk, withRoute } from '@/lib/api';
import { cancelJob } from '@/lib/queue';

export const runtime = 'nodejs';

type Ctx = { params: Promise<{ id: string }> };

/** POST /api/jobs/:id/cancel — cooperative cancellation. */
export const POST = withRoute<Ctx>(async (_req: NextRequest, { sessionId, params }) => {
  const { id } = await params;
  const job = await cancelJob(id, sessionId);
  return jsonOk({ job });
});
