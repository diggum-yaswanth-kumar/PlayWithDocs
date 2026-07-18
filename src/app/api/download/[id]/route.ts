import { createReadStream } from 'node:fs';
import { Readable } from 'node:stream';

import type { NextRequest } from 'next/server';
import { NextResponse } from 'next/server';

import { withRoute, ApiError } from '@/lib/api';
import { getFileForSession } from '@/lib/files/service';
import { recordHistory } from '@/lib/queue';
import { contentDisposition } from '@/lib/security/filename';
import * as storage from '@/lib/storage';

export const runtime = 'nodejs';

type Ctx = { params: Promise<{ id: string }> };

/** GET /api/download/:id — streamed, session-scoped download. */
export const GET = withRoute<Ctx>(async (_req: NextRequest, { sessionId, params }) => {
  const { id } = await params;
  const file = await getFileForSession(id, sessionId);

  if (!(await storage.fileExists(sessionId, file.storedName))) {
    throw new ApiError('FILE_GONE', 'The file has expired and was cleaned up.', 410);
  }

  await recordHistory({
    sessionId,
    action: 'download',
    summary: `Downloaded ${file.originalName}`,
    metadata: { fileId: file.id },
  });

  const nodeStream = createReadStream(storage.filePath(sessionId, file.storedName));
  const stream = Readable.toWeb(nodeStream) as ReadableStream;

  return new NextResponse(stream, {
    headers: {
      'Content-Type': file.mimeType,
      'Content-Length': String(file.size),
      'Content-Disposition': contentDisposition(file.originalName),
      'X-Content-Type-Options': 'nosniff',
    },
  });
});
