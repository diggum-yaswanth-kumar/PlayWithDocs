import { createReadStream } from 'node:fs';
import { Readable } from 'node:stream';

import type { NextRequest } from 'next/server';
import { NextResponse } from 'next/server';

import { withRoute, ApiError } from '@/lib/api';
import { getFileForSession } from '@/lib/files/service';
import * as storage from '@/lib/storage';

export const runtime = 'nodejs';

type Ctx = { params: Promise<{ id: string }> };

/** GET /api/files/:id/thumbnail — WEBP preview, if one was generated. */
export const GET = withRoute<Ctx>(async (_req: NextRequest, { sessionId, params }) => {
  const { id } = await params;
  const file = await getFileForSession(id, sessionId);
  if (!file.thumbnailPath) {
    throw new ApiError('NO_THUMBNAIL', 'This file has no thumbnail.', 404);
  }

  const abs = storage.thumbnailPath(sessionId, file.thumbnailPath);
  const stream = Readable.toWeb(createReadStream(abs)) as ReadableStream;
  return new NextResponse(stream, {
    headers: {
      'Content-Type': 'image/webp',
      'Cache-Control': 'private, max-age=3600',
    },
  });
});
