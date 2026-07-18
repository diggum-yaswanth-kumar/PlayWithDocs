import type { z } from 'zod';

import { checkEngines } from '@/lib/binaries';
import type { ToolDefinition, ToolId } from '@/types';

/**
 * The centralized, executable tool registry — the single source of truth.
 *
 * Everything else is DERIVED from entries registered here:
 *   - the tool catalogue pages and cards (UI)
 *   - the generic /api/tools/[tool] endpoint
 *   - the background worker's dispatch table
 *   - the AI assistant's function-calling schema (only available tools are
 *     exposed, so the model can never plan around a missing binary)
 *
 * Adding a new tool = registering one entry. No AI logic, no route, and no
 * worker code changes. Handlers are attached separately (`attachHandler`) so
 * client bundles can import definitions without dragging in Node-only code.
 */

export interface ToolRunContext {
  sessionId: string;
  jobId: string;
  /** Absolute paths of the job's input files, in user order. */
  inputPaths: string[];
  /** Original (display) names aligned with inputPaths. */
  inputNames: string[];
  /** Scratch directory, created per run and deleted afterwards. */
  workDir: string;
  /** Progress reporting: 0–100 plus a human-readable stage. */
  report: (percent: number, stage: string) => Promise<void>;
  /** Cooperative cancellation. Long loops must check this. */
  signal: AbortSignal;
}

export interface ToolOutput {
  /** Absolute path of the produced artifact (inside workDir). */
  path: string;
  /** Suggested display filename, e.g. "contract-compressed.pdf". */
  name: string;
  mime: string;
}

export interface ToolRunResult {
  outputs: ToolOutput[];
  /** One line for History and for the AI, e.g. "Compressed 4.2 MB → 1.1 MB". */
  summary: string;
}

export type ToolHandler<P = unknown> = (
  ctx: ToolRunContext,
  params: P,
) => Promise<ToolRunResult>;

export interface RegisteredTool<S extends z.ZodTypeAny = z.ZodTypeAny> {
  def: ToolDefinition;
  /** Function-calling name exposed to the AI, e.g. "compress_pdf". */
  aiName: string;
  /** Zod schema for the tool's options. `.describe()` strings feed the AI. */
  params: S;
  handler?: ToolHandler<z.infer<S>>;
}

const tools = new Map<ToolId, RegisteredTool>();
const byAiName = new Map<string, ToolId>();

export function registerTool<S extends z.ZodTypeAny>(tool: RegisteredTool<S>): void {
  if (tools.has(tool.def.id)) {
    throw new Error(`Tool already registered: ${tool.def.id}`);
  }
  if (byAiName.has(tool.aiName)) {
    throw new Error(`Duplicate AI name: ${tool.aiName}`);
  }
  tools.set(tool.def.id, tool as unknown as RegisteredTool);
  byAiName.set(tool.aiName, tool.def.id);
}

/** Worker-side: attach the implementation for a registered tool. */
export function attachHandler<P>(id: ToolId, handler: ToolHandler<P>): void {
  const tool = tools.get(id);
  if (!tool) throw new Error(`Cannot attach handler, unknown tool: ${id}`);
  tool.handler = handler as ToolHandler;
}

export function getTool(id: string): RegisteredTool | undefined {
  return tools.get(id as ToolId);
}

export function getToolByAiName(aiName: string): RegisteredTool | undefined {
  const id = byAiName.get(aiName);
  return id ? tools.get(id) : undefined;
}

export function listTools(): RegisteredTool[] {
  return [...tools.values()];
}

/**
 * Map of toolId -> availability, derived from engine probes. Cached per
 * process; recomputed only on restart (binaries don't appear mid-flight).
 */
let availabilityPromise: Promise<Record<ToolId, boolean>> | null = null;

export function getToolAvailability(): Promise<Record<ToolId, boolean>> {
  availabilityPromise ??= (async () => {
    const engines = await checkEngines();
    const result = {} as Record<ToolId, boolean>;
    for (const tool of tools.values()) {
      result[tool.def.id] = tool.def.engines.every((engine) => engines[engine]);
    }
    return result;
  })();
  return availabilityPromise;
}
