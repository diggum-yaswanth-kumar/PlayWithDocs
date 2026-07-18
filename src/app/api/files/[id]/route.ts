import type { NextRequest } from 'next/server';

import { jsonOk, withRoute } from '@/lib/api';
import { deleteFileForSession, getFileForSession } from '@/lib/files/service';

export const runtime = 'nodejs';

type Ctx = { params: Promise<{ id: string }> };

/** GET /api/files/:id — file metadata. */
export const GET = withRoute<Ctx>(async (_req: NextRequest, { sessionId, params }) => {
  const { id } = await params;
  const file = await getFileForSession(id, sessionId);
  return jsonOk({ file });
});

/** DELETE /api/files/:id — remove file, thumbnail, and DB row. */
export const DELETE = withRoute<Ctx>(async (_req: NextRequest, { sessionId, params }) => {
  const { id } = await params;
  await deleteFileForSession(id, sessionId);
  return jsonOk({ deleted: id });
});
