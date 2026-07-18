import { PDFDocument } from 'pdf-lib';
import sharp from 'sharp';

import { ApiError } from '@/lib/api';
import { db } from '@/lib/db';
import { recordHistory } from '@/lib/queue';
import { generateStoredName, sanitizeDisplayName } from '@/lib/security/filename';
import { sniffType } from '@/lib/security/magic-bytes';
import * as storage from '@/lib/storage';
import { limits } from '@/config/limits';
import { splitExtension } from '@/lib/utils';

/**
 * File ingestion pipeline: size gate → magic-byte sniff → write to disk under
 * a generated name → metadata extraction (page count, thumbnail) → DB row.
 * Metadata extraction is best-effort; ingestion never fails because of it.
 */

export async function ingestUpload(sessionId: string, upload: globalThis.File) {
  if (upload.size === 0) {
    throw new ApiError('EMPTY_FILE', `"${upload.name}" is empty.`, 422);
  }
  if (upload.size > limits.maxUploadBytes) {
    throw new ApiError(
      'FILE_TOO_LARGE',
      `"${upload.name}" exceeds the ${Math.round(limits.maxUploadBytes / 1024 / 1024)} MB limit.`,
      413,
    );
  }

  const buffer = Buffer.from(await upload.arrayBuffer());
  const [, claimedExt] = splitExtension(upload.name);
  const sniffed = sniffType(buffer, upload.type, claimedExt);
  if (!sniffed) {
    throw new ApiError(
      'UNSUPPORTED_TYPE',
      `"${upload.name}" is not a supported file type.`,
      415,
    );
  }

  const storedName = generateStoredName(sniffed.ext);
  await storage.saveBuffer(sessionId, storedName, buffer);

  const expiresAt = new Date(Date.now() + limits.retentionMs);
  const record = await db.file.create({
    data: {
      sessionId,
      originalName: sanitizeDisplayName(upload.name),
      storedName,
      mimeType: sniffed.mime,
      size: buffer.length,
      kind: sniffed.kind,
      source: 'upload',
      expiresAt,
    },
  });

  // Best-effort metadata; failures leave nullable columns null.
  const [pageCount, thumbnailPath] = await Promise.all([
    sniffed.kind === 'pdf' ? countPdfPages(buffer) : Promise.resolve(null),
    sniffed.kind === 'image' ? makeImageThumbnail(sessionId, record.id, buffer) : Promise.resolve(null),
  ]);

  const updated =
    pageCount !== null || thumbnailPath !== null
      ? await db.file.update({
          where: { id: record.id },
          data: {
            ...(pageCount !== null ? { pageCount } : {}),
            ...(thumbnailPath !== null ? { thumbnailPath } : {}),
          },
        })
      : record;

  await recordHistory({
    sessionId,
    action: 'upload',
    summary: `Uploaded ${updated.originalName}`,
    metadata: { fileId: updated.id, size: updated.size, mime: updated.mimeType },
  });

  return updated;
}

async function countPdfPages(buffer: Buffer): Promise<number | null> {
  try {
    const doc = await PDFDocument.load(buffer, {
      ignoreEncryption: true,
      updateMetadata: false,
    });
    const count = doc.getPageCount();
    if (count > limits.maxPagesPerDocument) {
      throw new ApiError(
        'TOO_MANY_PAGES',
        `Document has ${count} pages; the limit is ${limits.maxPagesPerDocument}.`,
        422,
      );
    }
    return count;
  } catch (error) {
    if (error instanceof ApiError) throw error;
    return null; // corrupt or exotic PDF — repair tool exists for a reason
  }
}

async function makeImageThumbnail(
  sessionId: string,
  fileId: string,
  buffer: Buffer,
): Promise<string | null> {
  try {
    const thumb = await sharp(buffer, { limitInputPixels: 80_000_000 })
      .rotate() // honor EXIF orientation
      .resize(360, 360, { fit: 'inside', withoutEnlargement: true })
      .webp({ quality: 78 })
      .toBuffer();
    return await storage.saveThumbnail(sessionId, fileId, thumb);
  } catch {
    return null;
  }
}

export async function getFileForSession(fileId: string, sessionId: string) {
  const file = await db.file.findFirst({ where: { id: fileId, sessionId } });
  if (!file) throw new ApiError('FILE_NOT_FOUND', 'No such file.', 404);
  return file;
}

export async function deleteFileForSession(fileId: string, sessionId: string) {
  const file = await getFileForSession(fileId, sessionId);
  await storage.deleteFile(sessionId, file.storedName);
  if (file.thumbnailPath) await storage.deleteThumbnail(sessionId, file.thumbnailPath);
  await db.file.delete({ where: { id: file.id } });
  await recordHistory({
    sessionId,
    action: 'delete',
    summary: `Deleted ${file.originalName}`,
    metadata: { fileId: file.id },
  });
}

export async function listFilesForSession(
  sessionId: string,
  opts: { query?: string; limit?: number } = {},
) {
  return db.file.findMany({
    where: {
      sessionId,
      ...(opts.query
        ? { originalName: { contains: opts.query } }
        : {}),
    },
    orderBy: { createdAt: 'desc' },
    take: Math.min(opts.limit ?? 50, 200),
    include: { producedByJob: { select: { tool: true } } },
  });
}
