/**
 * Security and resource limits. Every value is env-overridable so an operator
 * can tighten them on a small VPS without touching source.
 */

function num(value: string | undefined, fallback: number): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

const MB = 1024 * 1024;

export const limits = {
  /** Per-file upload cap. */
  maxUploadBytes: num(process.env.MAX_UPLOAD_MB, 100) * MB,
  /** Combined cap across all inputs of a single job. */
  maxJobBytes: num(process.env.MAX_JOB_MB, 300) * MB,
  /** Guards against zip bombs and runaway rasterization. */
  maxPagesPerDocument: 2000,
  maxFilesPerJob: 30,

  /** Uploaded and generated files are swept after this window. */
  retentionMs: num(process.env.FILE_RETENTION_HOURS, 24) * 60 * 60 * 1000,

  rateLimit: {
    windowMs: num(process.env.RATE_LIMIT_WINDOW_SEC, 60) * 1000,
    maxRequests: num(process.env.RATE_LIMIT_MAX_REQUESTS, 120),
    // 15/min was too low for real use — organizing a handful of PDFs, or the
    // AI agent chaining several steps, trips it easily.
    maxJobs: num(process.env.RATE_LIMIT_MAX_JOBS, 40),
    maxAiMessages: num(process.env.RATE_LIMIT_MAX_AI_MESSAGES, 20),
  },

  worker: {
    concurrency: num(process.env.WORKER_CONCURRENCY, 2),
    pollMs: num(process.env.WORKER_POLL_MS, 1000),
    jobTimeoutMs: num(process.env.JOB_TIMEOUT_MS, 300_000),
    maxAttempts: 3,
  },

  ai: {
    /** How many times the model may call tools before we force a final answer. */
    maxToolRounds: num(process.env.AI_MAX_TOOL_ROUNDS, 8),
    maxStepsPerPlan: num(process.env.AI_MAX_STEPS_PER_PLAN, 12),
    requestTimeoutMs: num(process.env.AI_REQUEST_TIMEOUT_MS, 120_000),
    maxAttachmentsPerMessage: 10,
    /** Characters of extracted document text handed to the model per file. */
    maxDocumentChars: 120_000,
  },
} as const;

/**
 * Accepted upload types. Anything not on this list is rejected before it ever
 * reaches disk — the extension is also re-derived from the sniffed magic bytes,
 * never trusted from the client-supplied filename.
 */
export const acceptedMimeTypes = {
  pdf: ['application/pdf'],
  word: [
    'application/msword',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  ],
  excel: [
    'application/vnd.ms-excel',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  ],
  powerpoint: [
    'application/vnd.ms-powerpoint',
    'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  ],
  image: ['image/jpeg', 'image/png', 'image/webp', 'image/tiff'],
  text: ['text/plain', 'text/csv', 'text/html'],
  archive: ['application/zip'],
} as const;

export const allAcceptedMimeTypes: readonly string[] = Object.values(
  acceptedMimeTypes,
).flat();
