import { db } from '@/lib/db';
import { aiConfig } from '@/config/ai';
import { enqueueJob } from '@/lib/queue';
import { getToolByAiName } from '@/lib/tools';
import { sleep } from '@/lib/utils';
import {
  streamChat,
  completeChat,
  type ChatCompletionMessage,
} from '@/lib/ai/openrouter';
import { AI_NATIVE_NAMES, buildToolSchemas } from '@/lib/ai/tools';
import { extractDocumentText } from '@/lib/ai/document-text';
import type { AgentEvent, ChatAttachment } from '@/types/ai';

/**
 * The autonomous agent. It plans in natural language, calls registry tools via
 * function-calling, runs them through the real job queue (so a chat operation is
 * identical to a manual one), streams progress, and returns downloadable
 * results. It never manipulates a PDF itself.
 */

interface AgentInput {
  sessionId: string;
  model: string;
  history: ChatCompletionMessage[];
  userMessage: string;
  attachments: ChatAttachment[];
  signal: AbortSignal;
}

const SYSTEM_PROMPT = `You are the PlayWithDocs assistant — an autonomous agent that operates a PDF toolkit on the user's behalf.

Your job: understand what the user wants in plain language and DO IT by calling tools. Never ask the user to open a tool themselves, and never claim you cannot edit PDFs — you operate the tools directly.

Rules:
- Files listed in the user's message are ALREADY UPLOADED and ready. Never tell the user to upload a file that is already listed — just call the tool with its fileId. Only ask for a file if the user attached none at all.
- Pass the correct file id(s) as "fileIds" to each tool.
- Choose the right tool(s) yourself. "Make it smaller" → compress_pdf. "To Word" → pdf_to_word. "Editable"/"searchable" on a scan → ocr_pdf. "Combine" → merge_pdf. "Split into pages" → split_pdf. "Every page as image" → pdf_to_images. "Password 1234" → protect_pdf. "Remove password" → unlock_pdf.
- If a request needs several operations (e.g. "convert to Word AND export every page as JPG", or "compress then protect"), call multiple tools. You can call several tools in one turn, or across turns when one step depends on a previous step's output.
- When a step must use the OUTPUT of a previous step, wait for that result: the tool result tells you the id of the file it produced. Use that id as the input for the next step.
- For summarize/translate/questions, use the summarize_document / translate_document / answer_question_about_document tools.
- Be concise. After the work is done, briefly say what you produced. The user sees download buttons automatically — don't invent links.
- If a tool the user needs is not in your list, it means the server lacks that capability; say so plainly instead of pretending.`;

/** Runs one assistant turn, yielding SSE events. */
export async function* runAgent(input: AgentInput): AsyncGenerator<AgentEvent> {
  const tools = await buildToolSchemas();

  const messages: ChatCompletionMessage[] = [
    { role: 'system', content: SYSTEM_PROMPT },
    ...input.history,
    { role: 'user', content: buildUserContent(input.userMessage, input.attachments) },
  ];

  let planEmitted = false;

  for (let round = 0; round < aiConfig.maxToolRounds; round++) {
    if (input.signal.aborted) return;

    let content = '';
    let toolCalls: { id: string; name: string; arguments: string }[] = [];

    // Stream this turn: forward tokens, collect any tool calls.
    for await (const event of streamChat({
      model: input.model,
      messages,
      tools,
      signal: input.signal,
    })) {
      if (event.type === 'content') {
        content += event.delta;
        yield { type: 'token', text: event.delta };
      } else if (event.type === 'tool_calls') {
        toolCalls = event.calls;
      }
    }

    // No tool calls → this was the final natural-language answer.
    if (toolCalls.length === 0) {
      yield { type: 'done', messageId: '' };
      return;
    }

    // Record the assistant's tool-call turn so the model has context next round.
    messages.push({
      role: 'assistant',
      content: content || null,
      tool_calls: toolCalls.map((c) => ({
        id: c.id,
        type: 'function',
        function: { name: c.name, arguments: c.arguments },
      })),
    });

    if (!planEmitted) {
      planEmitted = true;
      yield {
        type: 'plan',
        plan: {
          id: `plan-${round}`,
          status: 'running',
          steps: toolCalls.map((c, i) => ({
            id: c.id || `step-${i}`,
            tool: c.name as never,
            label: labelForTool(c.name),
            args: safeParse(c.arguments),
            dependsOn: [],
            status: 'pending',
            progress: 0,
          })),
        },
      };
    }

    // Execute each requested tool, feeding results back to the model.
    for (const call of toolCalls) {
      if (input.signal.aborted) return;
      const args = safeParse(call.arguments);
      const stepId = call.id || call.name;

      yield {
        type: 'step',
        step: {
          id: stepId,
          tool: call.name as never,
          label: labelForTool(call.name),
          args,
          dependsOn: [],
          status: 'running',
          progress: 0,
        },
      };

      const result = await executeToolCall({
        sessionId: input.sessionId,
        model: input.model,
        name: call.name,
        args,
        signal: input.signal,
        onProgress: () => {},
      });

      yield { type: 'result', result: { ...result, toolCallId: stepId } };
      yield {
        type: 'step',
        step: {
          id: stepId,
          tool: call.name as never,
          label: labelForTool(call.name),
          args,
          dependsOn: [],
          status: result.ok ? 'succeeded' : 'failed',
          progress: 100,
          error: result.error,
          outputFileIds: result.outputFileIds,
        },
      };

      messages.push({
        role: 'tool',
        tool_call_id: call.id,
        name: call.name,
        content: result.ok
          ? `${result.summary}${
              result.outputFileIds?.length
                ? ` Output file id(s): ${result.outputFileIds.join(', ')}.`
                : ''
            }`
          : `ERROR: ${result.error}`,
      });
    }
  }

  // Ran out of rounds — ask the model to wrap up in one final message.
  const closing = await completeChat({
    model: input.model,
    messages: [
      ...messages,
      {
        role: 'user',
        content:
          'Summarize what was accomplished and what the user can download now, in two sentences.',
      },
    ],
    signal: input.signal,
    maxTokens: 300,
  }).catch(() => 'Done — your files are ready to download.');

  yield { type: 'token', text: closing };
  yield { type: 'done', messageId: '' };
}

// ---------------------------------------------------------------------------
// Tool execution
// ---------------------------------------------------------------------------

interface ExecuteInput {
  sessionId: string;
  model: string;
  name: string;
  args: Record<string, unknown>;
  signal: AbortSignal;
  onProgress: (percent: number, stage: string) => void;
}

interface ExecuteResult {
  ok: boolean;
  summary: string;
  outputFileIds?: string[];
  error?: string;
}

async function executeToolCall(input: ExecuteInput): Promise<ExecuteResult> {
  try {
    if (AI_NATIVE_NAMES.has(input.name)) {
      return await runAiNativeTool(input);
    }
    return await runPdfTool(input);
  } catch (error) {
    return { ok: false, summary: 'Failed', error: message(error) };
  }
}

/** Runs a registry tool through the real job queue and awaits completion. */
async function runPdfTool(input: ExecuteInput): Promise<ExecuteResult> {
  const tool = getToolByAiName(input.name);
  if (!tool) return { ok: false, summary: 'Unknown tool', error: `No tool named ${input.name}.` };

  const { fileIds, ...options } = input.args as {
    fileIds?: unknown;
  } & Record<string, unknown>;

  const inputFileIds = Array.isArray(fileIds) ? (fileIds as string[]) : [];
  if (inputFileIds.length === 0) {
    return { ok: false, summary: 'No file', error: 'No input file was provided for this step.' };
  }

  const job = await enqueueJob({
    sessionId: input.sessionId,
    tool: tool.def.id,
    inputFileIds,
    options,
  });

  // Poll the job to terminal state (the separate worker process runs it).
  const deadline = Date.now() + aiConfig.requestTimeoutMs;
  while (Date.now() < deadline) {
    if (input.signal.aborted) return { ok: false, summary: 'Cancelled', error: 'Cancelled' };
    await sleep(600);

    const current = await db.job.findUnique({
      where: { id: job.id },
      include: { outputs: true },
    });
    if (!current) return { ok: false, summary: 'Lost job', error: 'The job vanished.' };
    if (current.status === 'COMPLETED') {
      return {
        ok: true,
        summary: current.stage ?? `${tool.def.name} finished`,
        outputFileIds: current.outputs.map((o) => o.id),
      };
    }
    if (current.status === 'FAILED') {
      return { ok: false, summary: 'Failed', error: current.error ?? 'The job failed.' };
    }
    if (current.status === 'CANCELLED') {
      return { ok: false, summary: 'Cancelled', error: 'The job was cancelled.' };
    }
    input.onProgress(current.progress, current.stage ?? '');
  }

  return { ok: false, summary: 'Timed out', error: 'The operation took too long.' };
}

/** Summarize / translate / extract / Q&A — a second LLM call over document text. */
async function runAiNativeTool(input: ExecuteInput): Promise<ExecuteResult> {
  const fileId = String(input.args.fileId ?? '');
  if (!fileId) return { ok: false, summary: 'No file', error: 'No document was provided.' };

  const doc = await extractDocumentText(fileId, input.sessionId);
  const preamble = doc.truncated
    ? `(Only the first part of "${doc.name}" is shown.)\n\n`
    : '';

  let instruction: string;
  switch (input.name) {
    case 'summarize_document': {
      const length = String(input.args.length ?? 'medium');
      instruction = `Summarize the following document (${length} length). Use clear markdown.`;
      break;
    }
    case 'translate_document':
      instruction = `Translate the following document into ${input.args.targetLanguage}. Preserve structure and formatting.`;
      break;
    case 'extract_key_points':
      instruction = 'Extract the key points, facts, dates and any action items as a markdown list.';
      break;
    case 'answer_question_about_document':
      instruction = `Answer this question using only the document: "${input.args.question}". If the answer is not present, say so.`;
      break;
    default:
      return { ok: false, summary: 'Unknown', error: `Unknown AI tool ${input.name}.` };
  }

  const answer = await completeChat({
    model: input.model,
    messages: [
      { role: 'system', content: 'You are a precise document assistant. Answer in markdown.' },
      { role: 'user', content: `${instruction}\n\n${preamble}"""\n${doc.text}\n"""` },
    ],
    signal: input.signal,
    maxTokens: 2000,
  });

  // The answer is the deliverable itself — surface it to the model to relay.
  return { ok: true, summary: answer.trim() || 'No content produced.' };
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function buildUserContent(text: string, attachments: ChatAttachment[]): string {
  if (attachments.length === 0) return text;
  const list = attachments
    .map((a) => `  • fileId "${a.fileId}" → ${a.name} (${a.kind}, ${a.mimeType})`)
    .join('\n');
  // Be emphatic: weaker models otherwise ask the user to "upload first" even
  // though the files are already on the server and ready to pass to a tool.
  return `${text}

The user has ALREADY UPLOADED these files. They are on the server right now and ready to use immediately — do NOT ask the user to upload anything. Pass the exact fileId string(s) below as the "fileIds" argument when you call a tool:
${list}`;
}

function labelForTool(name: string): string {
  const tool = getToolByAiName(name);
  if (tool) return `${tool.def.name}…`;
  const map: Record<string, string> = {
    summarize_document: 'Summarizing…',
    translate_document: 'Translating…',
    extract_key_points: 'Extracting key points…',
    answer_question_about_document: 'Reading the document…',
  };
  return map[name] ?? `${name}…`;
}

function safeParse(json: string): Record<string, unknown> {
  try {
    return JSON.parse(json || '{}');
  } catch {
    return {};
  }
}

function message(error: unknown): string {
  return error instanceof Error ? error.message : 'Unexpected error.';
}

/** A short auto-title for a new conversation, derived from the first message. */
export async function generateTitle(model: string, firstMessage: string): Promise<string> {
  try {
    const title = await completeChat({
      model,
      messages: [
        {
          role: 'user',
          content: `Write a 3-5 word title (no quotes) for a chat that starts with: "${firstMessage.slice(0, 200)}"`,
        },
      ],
      maxTokens: 20,
    });
    return title.trim().replace(/^["']|["']$/g, '').slice(0, 60) || 'New chat';
  } catch {
    return 'New chat';
  }
}
