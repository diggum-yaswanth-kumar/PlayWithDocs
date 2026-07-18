import { db } from '@/lib/db';
import { ApiError } from '@/lib/api';
import { getTool, getToolAvailability } from '@/lib/tools';
import { limits } from '@/config/limits';
import type { JobStatus } from '@/types';

/**
 * Job queue on top of the Job table. The web process enqueues; the worker
 * process polls, claims atomically, executes, and reports back. SQLite is the
 * only shared state — no Redis, no external broker.
 */

export interface EnqueueInput {
  sessionId: string;
  tool: string;
  inputFileIds: string[];
  options: unknown;
}

export async function enqueueJob(input: EnqueueInput) {
  const tool = getTool(input.tool);
  if (!tool) throw new ApiError('UNKNOWN_TOOL', `No such tool: ${input.tool}`, 404);

  const availability = await getToolAvailability();
  if (!availability[tool.def.id]) {
    throw new ApiError(
      'TOOL_UNAVAILABLE',
      `${tool.def.name} needs ${tool.def.engines.join(' + ')}, which is not installed on this server.`,
      503,
    );
  }

  // Validate options against the tool's schema — the same schema the AI sees.
  const parsed = tool.params.safeParse(input.options ?? {});
  if (!parsed.success) {
    throw new ApiError('INVALID_OPTIONS', 'Invalid tool options.', 422, parsed.error.flatten());
  }

  // Arity check.
  const count = input.inputFileIds.length;
  if (tool.def.inputArity === 'single' && count !== 1) {
    throw new ApiError('INPUT_ARITY', `${tool.def.name} takes exactly one file.`, 422);
  }
  if (tool.def.inputArity === 'pair' && count !== 2) {
    throw new ApiError('INPUT_ARITY', `${tool.def.name} takes exactly two files.`, 422);
  }
  if (tool.def.inputArity === 'multiple' && count < 1) {
    throw new ApiError('INPUT_ARITY', `${tool.def.name} needs at least one file.`, 422);
  }
  if (count > limits.maxFilesPerJob) {
    throw new ApiError('TOO_MANY_FILES', `At most ${limits.maxFilesPerJob} files per job.`, 422);
  }

  // Ownership + type + combined-size checks.
  const files = await db.file.findMany({
    where: { id: { in: input.inputFileIds }, sessionId: input.sessionId },
  });
  if (files.length !== count) {
    throw new ApiError('FILE_NOT_FOUND', 'One or more input files do not exist.', 404);
  }
  const byId = new Map(files.map((f) => [f.id, f]));
  let totalBytes = 0;
  for (const id of input.inputFileIds) {
    const file = byId.get(id)!;
    totalBytes += file.size;
    if (!tool.def.accept.includes(file.mimeType)) {
      throw new ApiError(
        'WRONG_FILE_TYPE',
        `"${file.originalName}" (${file.mimeType}) is not accepted by ${tool.def.name}.`,
        422,
      );
    }
  }
  if (totalBytes > limits.maxJobBytes) {
    throw new ApiError('JOB_TOO_LARGE', 'Combined input size exceeds the per-job limit.', 413);
  }

  const job = await db.job.create({
    data: {
      sessionId: input.sessionId,
      tool: tool.def.id,
      options: JSON.stringify(parsed.data),
      inputFileIds: JSON.stringify(input.inputFileIds),
    },
  });

  await recordHistory({
    sessionId: input.sessionId,
    action: 'job_created',
    tool: tool.def.id,
    jobId: job.id,
    summary: `${tool.def.name} queued with ${count} file${count === 1 ? '' : 's'}`,
  });

  return job;
}

export async function getJobForSession(jobId: string, sessionId: string) {
  const job = await db.job.findFirst({
    where: { id: jobId, sessionId },
    include: { outputs: true },
  });
  if (!job) throw new ApiError('JOB_NOT_FOUND', 'No such job.', 404);
  return job;
}

/**
 * Cancellation is cooperative: PENDING jobs simply never start; PROCESSING
 * jobs are aborted by the worker next time it checks the status flag.
 */
export async function cancelJob(jobId: string, sessionId: string) {
  const job = await getJobForSession(jobId, sessionId);
  const cancellable: JobStatus[] = ['PENDING', 'PROCESSING'];
  if (!cancellable.includes(job.status as JobStatus)) {
    throw new ApiError('NOT_CANCELLABLE', `Job is already ${job.status.toLowerCase()}.`, 409);
  }
  return db.job.update({
    where: { id: jobId },
    data: { status: 'CANCELLED', finishedAt: new Date() },
  });
}

export async function recordHistory(entry: {
  sessionId: string;
  action: string;
  summary: string;
  tool?: string;
  jobId?: string;
  metadata?: Record<string, unknown>;
}) {
  await db.history.create({
    data: {
      sessionId: entry.sessionId,
      action: entry.action,
      tool: entry.tool,
      jobId: entry.jobId,
      summary: entry.summary,
      metadata: JSON.stringify(entry.metadata ?? {}),
    },
  });
}
