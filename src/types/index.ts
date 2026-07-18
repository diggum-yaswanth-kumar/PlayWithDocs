/**
 * Shared domain types for PlayWithDocs.
 *
 * These mirror the Prisma models (Phase 2) but stay framework-agnostic so they
 * can be imported from client components, the worker, and the PDF engine alike.
 */

// ---------------------------------------------------------------------------
// Tools
// ---------------------------------------------------------------------------

/** Stable identifier for every tool. Doubles as the URL slug: /tools/<id>. */
export type ToolId =
  // Organize
  | 'merge'
  | 'split'
  | 'organize-pages'
  | 'delete-pages'
  | 'extract-pages'
  | 'rotate'
  | 'crop'
  // Optimize
  | 'compress'
  | 'repair'
  | 'ocr'
  | 'pdf-to-pdfa'
  // Edit
  | 'edit-text'
  | 'add-page-numbers'
  | 'watermark'
  | 'fill-forms'
  | 'compare'
  // Security
  | 'protect'
  | 'unlock'
  | 'sign'
  | 'redact'
  // Convert to PDF
  | 'jpg-to-pdf'
  | 'word-to-pdf'
  | 'excel-to-pdf'
  | 'powerpoint-to-pdf'
  | 'html-to-pdf'
  | 'scan-to-pdf'
  // Convert from PDF
  | 'pdf-to-word'
  | 'pdf-to-excel'
  | 'pdf-to-powerpoint'
  | 'pdf-to-jpg';

export type ToolCategory =
  | 'organize'
  | 'optimize'
  | 'edit'
  | 'security'
  | 'convert-to-pdf'
  | 'convert-from-pdf';

/**
 * Processing backends. `checkEngine()` probes for the external ones at boot;
 * a tool whose engine is unavailable is surfaced as disabled in the UI instead
 * of failing at run time.
 */
export type ToolEngine =
  | 'pdf-lib' // pure JS, always available
  | 'pdfjs' // pure JS, always available
  | 'sharp' // bundled native module, always available
  | 'ghostscript' // external binary: gs
  | 'libreoffice' // external binary: soffice
  | 'imagemagick' // external binary: magick / convert
  | 'tesseract' // external binary: tesseract
  | 'qpdf' // external binary: qpdf
  | 'chromium'; // external binary: headless browser, drives HTML → PDF

/** How many input files the tool consumes. */
export type ToolInputArity = 'single' | 'multiple' | 'pair';

export interface ToolDefinition {
  id: ToolId;
  /** Display name, e.g. "Merge PDF". */
  name: string;
  /** One-line description used on cards and meta tags. */
  description: string;
  category: ToolCategory;
  /** Lucide icon name, resolved at render time. */
  icon: string;
  /** Engines required for the tool to run. Empty-ish engines are always ready. */
  engines: ToolEngine[];
  inputArity: ToolInputArity;
  /** Accepted MIME types for upload validation. */
  accept: string[];
  /** MIME type of the produced artifact. */
  outputMime: string;
  /** Long-running tools are pushed to the background worker queue. */
  async: boolean;
  /** Highlighted on the landing page. */
  featured?: boolean;
}

// ---------------------------------------------------------------------------
// Jobs
// ---------------------------------------------------------------------------

export type JobStatus =
  | 'PENDING'
  | 'PROCESSING'
  | 'COMPLETED'
  | 'FAILED'
  | 'CANCELLED';

export interface JobProgress {
  /** 0–100. */
  percent: number;
  /** Human-readable stage, e.g. "Rasterizing page 3 of 12". */
  stage: string;
}

/** Per-tool options, validated by a Zod schema in `lib/pdf/schemas.ts`. */
export type ToolOptions = Record<string, unknown>;

// ---------------------------------------------------------------------------
// Files
// ---------------------------------------------------------------------------

export interface StoredFile {
  id: string;
  /** Name the user uploaded. Display only — never touches the filesystem. */
  originalName: string;
  /** Sanitized, collision-free name on disk. */
  storedName: string;
  mimeType: string;
  size: number;
  pageCount: number | null;
  thumbnailUrl: string | null;
  createdAt: Date;
  expiresAt: Date | null;
}

// ---------------------------------------------------------------------------
// API envelopes
// ---------------------------------------------------------------------------

export type ApiSuccess<T> = { ok: true; data: T };
export type ApiFailure = {
  ok: false;
  error: { code: string; message: string; details?: unknown };
};
export type ApiResult<T> = ApiSuccess<T> | ApiFailure;
