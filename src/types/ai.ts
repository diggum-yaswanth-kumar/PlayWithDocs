/**
 * AI assistant types.
 *
 * The assistant is an autonomous agent: it never touches a PDF directly. It
 * plans, then calls tools from the executable registry (`lib/tools/registry.ts`),
 * which is the single source of truth for both the UI catalogue and the
 * function-calling schema sent to OpenRouter.
 */

import type { ToolId } from './index';

// ---------------------------------------------------------------------------
// Chat
// ---------------------------------------------------------------------------

export type ChatRole = 'system' | 'user' | 'assistant' | 'tool';

export interface ChatAttachment {
  /** File id in the `File` table once persisted. */
  fileId: string;
  name: string;
  mimeType: string;
  size: number;
  /** Coarse kind the router uses to shortlist tools without asking the user. */
  kind: AttachmentKind;
}

export type AttachmentKind =
  | 'pdf'
  | 'word'
  | 'excel'
  | 'powerpoint'
  | 'image'
  | 'text'
  | 'archive'
  | 'unknown';

export interface ChatMessage {
  id: string;
  role: ChatRole;
  content: string;
  attachments?: ChatAttachment[];
  /** Tool calls the model requested on this turn. */
  toolCalls?: ToolCall[];
  /** Present on `role: 'tool'` messages. */
  toolCallId?: string;
  createdAt: Date;
}

// ---------------------------------------------------------------------------
// Function calling
// ---------------------------------------------------------------------------

export interface ToolCall {
  id: string;
  /** Registry key, e.g. `compress_pdf`. Snake case to match OpenAI tool naming. */
  name: string;
  arguments: Record<string, unknown>;
}

export interface ToolCallResult {
  toolCallId: string;
  ok: boolean;
  /** Summary fed back to the model, e.g. "Produced contract.docx (412 KB)". */
  summary: string;
  /** Ids of files produced, offered to the user as downloads. */
  outputFileIds?: string[];
  error?: string;
}

// ---------------------------------------------------------------------------
// Agent execution plan
// ---------------------------------------------------------------------------

export type PlanStepStatus =
  | 'pending'
  | 'running'
  | 'succeeded'
  | 'failed'
  | 'cancelled'
  | 'skipped';

export interface PlanStep {
  id: string;
  /** The registry tool this step runs. */
  tool: ToolId | AiToolId;
  /** Label shown in the progress UI, e.g. "Running OCR…". */
  label: string;
  args: Record<string, unknown>;
  /** Step ids that must succeed first. Empty => can start immediately. */
  dependsOn: string[];
  status: PlanStepStatus;
  progress: number;
  error?: string;
  outputFileIds?: string[];
}

export interface ExecutionPlan {
  id: string;
  steps: PlanStep[];
  status: 'planning' | 'running' | 'completed' | 'failed' | 'cancelled';
}

/** Pure-AI tools that have no PDF-engine equivalent. */
export type AiToolId = 'summarize' | 'translate' | 'extract_key_points' | 'ask_document';

// ---------------------------------------------------------------------------
// Models (never hardcoded — fetched from OpenRouter, chosen by the admin)
// ---------------------------------------------------------------------------

export interface OpenRouterModel {
  id: string;
  name: string;
  contextLength: number;
  supportsTools: boolean;
  /** Prompt/completion price per million tokens, as reported by OpenRouter. */
  pricing: { prompt: string; completion: string };
}

// ---------------------------------------------------------------------------
// Streaming protocol (server -> client, newline-delimited JSON over SSE)
// ---------------------------------------------------------------------------

export type AgentEvent =
  | { type: 'token'; text: string }
  | { type: 'plan'; plan: ExecutionPlan }
  | { type: 'step'; step: PlanStep }
  | { type: 'result'; result: ToolCallResult }
  | { type: 'done'; messageId: string }
  | { type: 'error'; message: string };
