import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { PrismaClient } from '@prisma/client';
import { PDFDocument } from 'pdf-lib';

import { limits } from '../src/config/limits';
import '../src/lib/pdf/handlers'; // registers definitions + handlers
import { getTool, type ToolRunContext } from '../src/lib/tools/registry';
import { generateStoredName } from '../src/lib/security/filename';
import * as storage from '../src/lib/storage';

/**
 * Background job worker.
 *
 * Polls the Job table, claims jobs atomically, executes the registry handler,
 * writes outputs into the session's storage directory, and records History.
 * Also sweeps expired files. Runs as its own process (`npm run worker`) so a
 * heavy conversion never blocks the web server's event loop.
 */

const db = new PrismaClient();
let shuttingDown = false;
const running = new Set<string>();

// ---------------------------------------------------------------------------
// Claiming
// ---------------------------------------------------------------------------

/**
 * Atomic claim: `updateMany` with a status guard means two workers racing for
 * the same row produce exactly one winner (count === 1).
 */
async function claimNextJob(): Promise<string | null> {
  const candidate = await db.job.findFirst({
    where: { status: 'PENDING' },
    orderBy: { createdAt: 'asc' },
    select: { id: true },
  });
  if (!candidate) return null;

  const claimed = await db.job.updateMany({
    where: { id: candidate.id, status: 'PENDING' },
    data: { status: 'PROCESSING', startedAt: new Date(), progress: 0, stage: 'Starting' },
  });
  return claimed.count === 1 ? candidate.id : null;
}

// ---------------------------------------------------------------------------
// Execution
// ---------------------------------------------------------------------------

async function executeJob(jobId: string): Promise<void> {
  const job = await db.job.findUnique({ where: { id: jobId } });
  if (!job) return;

  const tool = getTool(job.tool);
  const workDir = path.join(os.tmpdir(), 'playwithdocs', jobId);
  const controller = new AbortController();

  // Hard timeout so a wedged binary can never occupy a worker slot forever.
  const timeout = setTimeout(() => controller.abort(), limits.worker.jobTimeoutMs);

  // Cooperative cancellation: poll the row so an API cancel aborts mid-run.
  const cancelWatch = setInterval(async () => {
    const current = await db.job.findUnique({
      where: { id: jobId },
      select: { status: true },
    });
    if (current?.status === 'CANCELLED') controller.abort();
  }, 1000);

  try {
    if (!tool) throw new Error(`Unknown tool: ${job.tool}`);
    if (!tool.handler) throw new Error(`${tool.def.name} has no implementation yet.`);

    const inputFileIds: string[] = JSON.parse(job.inputFileIds);
    const options = JSON.parse(job.options);

    const files = await db.file.findMany({
      where: { id: { in: inputFileIds }, sessionId: job.sessionId },
    });
    const byId = new Map(files.map((f) => [f.id, f]));

    // Preserve the user's ordering — findMany does not.
    const ordered = inputFileIds.map((id) => {
      const file = byId.get(id);
      if (!file) throw new Error('An input file no longer exists.');
      return file;
    });

    // Some tools take an auxiliary image (watermark, signature, editor images)
    // referenced by id inside the options. Append those as extra inputs so the
    // handler can rely on positional paths.
    const auxIds = collectAuxFileIds(options);
    for (const id of auxIds) {
      if (inputFileIds.includes(id)) continue;
      const aux = await db.file.findFirst({ where: { id, sessionId: job.sessionId } });
      if (!aux) throw new Error('A referenced image no longer exists.');
      ordered.push(aux);
    }

    await fs.mkdir(workDir, { recursive: true });

    const ctx: ToolRunContext = {
      sessionId: job.sessionId,
      jobId,
      inputPaths: ordered.map((f) => storage.filePath(job.sessionId, f.storedName)),
      inputNames: ordered.map((f) => f.originalName),
      workDir,
      signal: controller.signal,
      report: async (percent, stage) => {
        await db.job.update({
          where: { id: jobId },
          data: { progress: Math.max(0, Math.min(100, Math.round(percent))), stage },
        });
      },
    };

    const result = await tool.handler(ctx, options);

    if (controller.signal.aborted) throw new Error('Cancelled');

    // Persist outputs into the session's storage directory.
    const expiresAt = new Date(Date.now() + limits.retentionMs);
    for (const output of result.outputs) {
      const buffer = await fs.readFile(output.path);
      const ext = path.extname(output.name).slice(1) || 'bin';
      const storedName = generateStoredName(ext);
      await storage.saveBuffer(job.sessionId, storedName, buffer);

      const pageCount =
        output.mime === 'application/pdf' ? await safePageCount(buffer) : null;

      await db.file.create({
        data: {
          sessionId: job.sessionId,
          originalName: output.name,
          storedName,
          mimeType: output.mime,
          size: buffer.length,
          kind: kindFromMime(output.mime),
          source: 'result',
          pageCount,
          producedByJobId: jobId,
          expiresAt,
        },
      });
    }

    await db.job.update({
      where: { id: jobId },
      data: {
        status: 'COMPLETED',
        progress: 100,
        stage: result.summary,
        finishedAt: new Date(),
      },
    });

    await db.history.create({
      data: {
        sessionId: job.sessionId,
        action: 'job_completed',
        tool: job.tool,
        jobId,
        summary: result.summary,
        metadata: JSON.stringify({ outputs: result.outputs.map((o) => o.name) }),
      },
    });

    console.log(`[worker] ✓ ${job.tool} (${jobId}) — ${result.summary}`);
  } catch (error) {
    const cancelled =
      controller.signal.aborted ||
      (error instanceof Error && error.message === 'Cancelled');
    const message =
      error instanceof Error ? error.message : 'The job failed for an unknown reason.';

    const current = await db.job.findUnique({
      where: { id: jobId },
      select: { status: true, attempts: true },
    });

    // A user cancellation is not a failure; leave the CANCELLED status intact.
    if (cancelled || current?.status === 'CANCELLED') {
      await db.job.update({
        where: { id: jobId },
        data: { status: 'CANCELLED', finishedAt: new Date(), stage: 'Cancelled' },
      });
      console.log(`[worker] ⊘ ${job.tool} (${jobId}) — cancelled`);
    } else {
      await db.job.update({
        where: { id: jobId },
        data: {
          status: 'FAILED',
          error: message,
          stage: null,
          finishedAt: new Date(),
          attempts: (current?.attempts ?? 0) + 1,
        },
      });
      await db.history.create({
        data: {
          sessionId: job.sessionId,
          action: 'job_failed',
          tool: job.tool,
          jobId,
          summary: message,
        },
      });
      console.error(`[worker] ✗ ${job.tool} (${jobId}) — ${message}`);
    }
  } finally {
    clearTimeout(timeout);
    clearInterval(cancelWatch);
    await fs.rm(workDir, { recursive: true, force: true }).catch(() => {});
    running.delete(jobId);
  }
}

/** Pulls file ids out of option payloads (watermark/signature/editor images). */
function collectAuxFileIds(options: unknown): string[] {
  const ids: string[] = [];
  const visit = (node: unknown) => {
    if (Array.isArray(node)) {
      node.forEach(visit);
    } else if (node && typeof node === 'object') {
      for (const [key, value] of Object.entries(node)) {
        if (key.endsWith('FileId') && typeof value === 'string' && value) {
          ids.push(value);
        } else {
          visit(value);
        }
      }
    }
  };
  visit(options);
  return [...new Set(ids)];
}

async function safePageCount(buffer: Buffer): Promise<number | null> {
  try {
    const doc = await PDFDocument.load(buffer, { ignoreEncryption: true });
    return doc.getPageCount();
  } catch {
    return null; // e.g. an encrypted output from `protect`
  }
}

function kindFromMime(mime: string): string {
  if (mime === 'application/pdf') return 'pdf';
  if (mime.startsWith('image/')) return 'image';
  if (mime === 'application/zip') return 'archive';
  if (mime.includes('wordprocessingml')) return 'word';
  if (mime.includes('spreadsheetml')) return 'excel';
  if (mime.includes('presentationml')) return 'powerpoint';
  return 'text';
}

// ---------------------------------------------------------------------------
// Retention sweeper
// ---------------------------------------------------------------------------

async function sweepExpiredFiles(): Promise<void> {
  const expired = await db.file.findMany({
    where: { expiresAt: { lt: new Date() } },
    take: 200,
  });
  if (expired.length === 0) return;

  for (const file of expired) {
    await storage.deleteFile(file.sessionId, file.storedName).catch(() => {});
    if (file.thumbnailPath) {
      await storage.deleteThumbnail(file.sessionId, file.thumbnailPath).catch(() => {});
    }
  }
  await db.file.deleteMany({ where: { id: { in: expired.map((f) => f.id) } } });
  console.log(`[worker] swept ${expired.length} expired file(s)`);
}

// ---------------------------------------------------------------------------
// Main loop
// ---------------------------------------------------------------------------

async function main() {
  console.log(
    `[worker] started — concurrency ${limits.worker.concurrency}, polling every ${limits.worker.pollMs}ms`,
  );

  // Recover jobs abandoned mid-flight by a previous crash.
  const recovered = await db.job.updateMany({
    where: { status: 'PROCESSING' },
    data: { status: 'PENDING', progress: 0, stage: null },
  });
  if (recovered.count > 0) {
    console.log(`[worker] requeued ${recovered.count} interrupted job(s)`);
  }

  let sweepCounter = 0;

  while (!shuttingDown) {
    try {
      while (running.size < limits.worker.concurrency && !shuttingDown) {
        const jobId = await claimNextJob();
        if (!jobId) break;
        running.add(jobId);
        void executeJob(jobId); // fire and forget; `running` bounds concurrency
      }

      // Sweep roughly once a minute.
      if (++sweepCounter * limits.worker.pollMs >= 60_000) {
        sweepCounter = 0;
        await sweepExpiredFiles().catch((e) => console.error('[worker] sweep failed:', e));
      }
    } catch (error) {
      console.error('[worker] loop error:', error);
    }

    await new Promise((resolve) => setTimeout(resolve, limits.worker.pollMs));
  }

  // Let in-flight jobs finish before exiting.
  const deadline = Date.now() + 30_000;
  while (running.size > 0 && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  await db.$disconnect();
  console.log('[worker] stopped');
  process.exit(0);
}

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    if (shuttingDown) process.exit(1);
    shuttingDown = true;
    console.log(`[worker] ${signal} — finishing ${running.size} in-flight job(s)…`);
  });
}

// Crash resistance: some PDF libraries (notably pdf-parse's bundled pdf.js) leak
// background promise rejections that escape a job's try/catch. Without these
// handlers a single malformed upload would kill the whole worker and freeze
// every queued job. We log and keep serving instead of exiting.
process.on('unhandledRejection', (reason) => {
  console.error('[worker] unhandledRejection (ignored, worker stays up):', reason);
});
process.on('uncaughtException', (error) => {
  console.error('[worker] uncaughtException (ignored, worker stays up):', error);
});

main().catch((error) => {
  console.error('[worker] fatal:', error);
  process.exit(1);
});
