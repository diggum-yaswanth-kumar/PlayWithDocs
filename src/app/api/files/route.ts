import type { NextRequest } from 'next/server';

import { jsonOk, withRoute, ApiError } from '@/lib/api';
import { ingestUpload, listFilesForSession } from '@/lib/files/service';
import { limits } from '@/config/limits';

export const runtime = 'nodejs';

/** POST /api/files — multipart upload; accepts one or many "files" entries. */
export const POST = withRoute(async (req: NextRequest, { sessionId }) => {
  const form = await req.formData().catch(() => {
    throw new ApiError('BAD_REQUEST', 'Expected multipart/form-data.', 400);
  });

  const entries = form
    .getAll('files')
    .filter((e): e is globalThis.File => e instanceof globalThis.File);
  if (entries.length === 0) {
    throw new ApiError('NO_FILES', 'Attach at least one file under the "files" field.', 422);
  }
  if (entries.length > limits.maxFilesPerJob) {
    throw new ApiError('TOO_MANY_FILES', `At most ${limits.maxFilesPerJob} files per request.`, 422);
  }

  // Sequential on purpose: bounds peak memory to one file's buffer at a time.
  const uploaded = [];
  for (const entry of entries) {
    uploaded.push(await ingestUpload(sessionId, entry));
  }

  return jsonOk({ files: uploaded }, { status: 201 });
});

/** GET /api/files?q=&limit= — list (and search) this session's files. */
export const GET = withRoute(async (req: NextRequest, { sessionId }) => {
  const url = new URL(req.url);
  const files = await listFilesForSession(sessionId, {
    query: url.searchParams.get('q')?.trim() || undefined,
    limit: Number(url.searchParams.get('limit')) || undefined,
  });
  return jsonOk({ files });
});
