import type { NextRequest } from 'next/server';
import { z } from 'zod';

import { jsonOk, withRoute, ApiError } from '@/lib/api';
import { db } from '@/lib/db';
import { enqueueJob } from '@/lib/queue';

export const runtime = 'nodejs';

const createJobSchema = z.object({
  tool: z.string().min(1),
  inputFileIds: z.array(z.string().min(1)).min(1).max(50),
  options: z.unknown().optional(),
});

/** POST /api/jobs — validate against the registry and enqueue. */
export const POST = withRoute(
  async (req: NextRequest, { sessionId }) => {
    const body = await req.json().catch(() => {
      throw new ApiError('BAD_REQUEST', 'Expected a JSON body.', 400);
    });
    const input = createJobSchema.parse(body);

    const job = await enqueueJob({
      sessionId,
      tool: input.tool,
      inputFileIds: input.inputFileIds,
      options: input.options,
    });

    return jsonOk({ job }, { status: 201 });
  },
  { bucket: 'jobs' },
);

/** GET /api/jobs?limit= — this session's recent jobs, newest first. */
export const GET = withRoute(async (req: NextRequest, { sessionId }) => {
  const url = new URL(req.url);
  const limit = Math.min(Number(url.searchParams.get('limit')) || 20, 100);
  const jobs = await db.job.findMany({
    where: { sessionId },
    orderBy: { createdAt: 'desc' },
    take: limit,
    include: { outputs: { select: { id: true, originalName: true, size: true, mimeType: true } } },
  });
  return jsonOk({ jobs });
});
