import { createReadStream } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import type { Readable } from 'node:stream';

/**
 * Local filesystem storage driver.
 *
 * Layout: STORAGE_DIR/<sessionId>/<storedName>
 *         STORAGE_DIR/<sessionId>/thumbs/<fileId>.webp
 *
 * Both path segments are generated server-side (uuid / nanoid), but
 * `resolveSafe` still enforces containment as defense in depth.
 */

const STORAGE_ROOT = path.resolve(process.env.STORAGE_DIR ?? './uploads');

export function storageRoot(): string {
  return STORAGE_ROOT;
}

/** Joins under the storage root and refuses anything that escapes it. */
function resolveSafe(...segments: string[]): string {
  const resolved = path.resolve(STORAGE_ROOT, ...segments);
  if (resolved !== STORAGE_ROOT && !resolved.startsWith(STORAGE_ROOT + path.sep)) {
    throw new Error(`Path escapes storage root: ${segments.join('/')}`);
  }
  return resolved;
}

export async function saveBuffer(
  sessionId: string,
  storedName: string,
  data: Buffer,
): Promise<{ absolutePath: string }> {
  const dir = resolveSafe(sessionId);
  await fs.mkdir(dir, { recursive: true });
  const absolutePath = resolveSafe(sessionId, storedName);
  await fs.writeFile(absolutePath, data, { flag: 'wx' }); // refuse overwrite
  return { absolutePath };
}

export function filePath(sessionId: string, storedName: string): string {
  return resolveSafe(sessionId, storedName);
}

export async function fileExists(sessionId: string, storedName: string): Promise<boolean> {
  try {
    await fs.access(resolveSafe(sessionId, storedName));
    return true;
  } catch {
    return false;
  }
}

export function readStream(sessionId: string, storedName: string): Readable {
  return createReadStream(resolveSafe(sessionId, storedName));
}

export async function readFileBuffer(
  sessionId: string,
  storedName: string,
): Promise<Buffer> {
  return fs.readFile(resolveSafe(sessionId, storedName));
}

export async function deleteFile(sessionId: string, storedName: string): Promise<void> {
  await fs.rm(resolveSafe(sessionId, storedName), { force: true });
}

export async function deleteThumbnail(sessionId: string, relPath: string): Promise<void> {
  await fs.rm(resolveSafe(sessionId, relPath), { force: true });
}

/** Saves a thumbnail; returns its path relative to the session directory. */
export async function saveThumbnail(
  sessionId: string,
  fileId: string,
  data: Buffer,
): Promise<string> {
  const rel = path.join('thumbs', `${fileId}.webp`);
  const abs = resolveSafe(sessionId, rel);
  await fs.mkdir(path.dirname(abs), { recursive: true });
  await fs.writeFile(abs, data);
  return rel.replaceAll(path.sep, '/');
}

export function thumbnailPath(sessionId: string, relPath: string): string {
  return resolveSafe(sessionId, relPath);
}

/** Removes a whole session directory (used by the retention sweeper). */
export async function deleteSessionDir(sessionId: string): Promise<void> {
  await fs.rm(resolveSafe(sessionId), { recursive: true, force: true });
}
