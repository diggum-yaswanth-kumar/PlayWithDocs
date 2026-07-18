import { aiConfig } from '@/config/ai';
import { ApiError } from '@/lib/api';

/**
 * Thin OpenRouter client. Speaks the OpenAI-compatible Chat Completions API, so
 * any tool-calling model on OpenRouter works unchanged. No SDK — one fetch for
 * streaming, one for JSON — to keep the dependency surface tiny.
 */

export interface ChatToolSchema {
  type: 'function';
  function: {
    name: string;
    description: string;
    parameters: Record<string, unknown>;
  };
}

export interface ChatCompletionMessage {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: string | null;
  tool_calls?: {
    id: string;
    type: 'function';
    function: { name: string; arguments: string };
  }[];
  tool_call_id?: string;
  name?: string;
}

export interface StreamedToolCall {
  id: string;
  name: string;
  arguments: string;
}

export type StreamEvent =
  | { type: 'content'; delta: string }
  | { type: 'tool_calls'; calls: StreamedToolCall[] }
  | { type: 'done'; finishReason: string | null };

function headers(): Record<string, string> {
  return {
    Authorization: `Bearer ${aiConfig.apiKey}`,
    'Content-Type': 'application/json',
    // OpenRouter attribution headers (optional, used for their leaderboards).
    'HTTP-Referer': aiConfig.siteUrl,
    'X-Title': aiConfig.siteName,
  };
}

/**
 * Streams a chat completion. Yields content token deltas as they arrive and,
 * at the end of a turn, the fully-accumulated tool calls (OpenRouter sends tool
 * calls as fragmented deltas that must be reassembled by index).
 */
export async function* streamChat(params: {
  model: string;
  messages: ChatCompletionMessage[];
  tools?: ChatToolSchema[];
  signal?: AbortSignal;
  temperature?: number;
}): AsyncGenerator<StreamEvent> {
  const response = await fetch(`${aiConfig.baseUrl}/chat/completions`, {
    method: 'POST',
    headers: headers(),
    signal: params.signal,
    body: JSON.stringify({
      model: params.model,
      messages: params.messages,
      tools: params.tools?.length ? params.tools : undefined,
      tool_choice: params.tools?.length ? 'auto' : undefined,
      temperature: params.temperature ?? 0.3,
      stream: true,
    }),
  });

  if (!response.ok || !response.body) {
    const detail = await response.text().catch(() => '');
    throw new ApiError(
      'OPENROUTER_ERROR',
      openRouterMessage(response.status, detail),
      response.status === 429 ? 429 : 502,
    );
  }

  // Reassemble tool calls across deltas, keyed by their position index.
  const toolAcc = new Map<number, StreamedToolCall>();
  let finishReason: string | null = null;

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });

      // SSE frames are separated by newlines; each data line is one JSON chunk.
      const lines = buffer.split('\n');
      buffer = lines.pop() ?? '';

      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed.startsWith('data:')) continue;
        const data = trimmed.slice(5).trim();
        if (data === '[DONE]') continue;

        let chunk: OpenRouterChunk;
        try {
          chunk = JSON.parse(data);
        } catch {
          continue; // keep-alive comments / partial frames
        }

        const choice = chunk.choices?.[0];
        if (!choice) continue;
        if (choice.finish_reason) finishReason = choice.finish_reason;

        const delta = choice.delta;
        if (delta?.content) {
          yield { type: 'content', delta: delta.content };
        }

        for (const call of delta?.tool_calls ?? []) {
          const index = call.index ?? 0;
          const existing =
            toolAcc.get(index) ?? { id: '', name: '', arguments: '' };
          if (call.id) existing.id = call.id;
          if (call.function?.name) existing.name = call.function.name;
          if (call.function?.arguments) existing.arguments += call.function.arguments;
          toolAcc.set(index, existing);
        }
      }
    }
  } finally {
    reader.releaseLock();
  }

  if (toolAcc.size > 0) {
    yield {
      type: 'tool_calls',
      calls: [...toolAcc.entries()]
        .sort((a, b) => a[0] - b[0])
        .map(([, v]) => v)
        .filter((c) => c.name),
    };
  }
  yield { type: 'done', finishReason };
}

/** Non-streaming completion, for short internal calls (titles, summaries). */
export async function completeChat(params: {
  model: string;
  messages: ChatCompletionMessage[];
  signal?: AbortSignal;
  temperature?: number;
  maxTokens?: number;
}): Promise<string> {
  const response = await fetch(`${aiConfig.baseUrl}/chat/completions`, {
    method: 'POST',
    headers: headers(),
    signal: params.signal,
    body: JSON.stringify({
      model: params.model,
      messages: params.messages,
      temperature: params.temperature ?? 0.3,
      max_tokens: params.maxTokens,
      stream: false,
    }),
  });

  if (!response.ok) {
    const detail = await response.text().catch(() => '');
    throw new ApiError('OPENROUTER_ERROR', openRouterMessage(response.status, detail), 502);
  }

  const body = (await response.json()) as OpenRouterChunk;
  return body.choices?.[0]?.message?.content ?? '';
}

export interface OpenRouterModelInfo {
  id: string;
  name: string;
  contextLength: number;
  supportsTools: boolean;
  pricing: { prompt: string; completion: string };
}

/** Lists available models, surfacing which ones support function calling. */
export async function listModels(signal?: AbortSignal): Promise<OpenRouterModelInfo[]> {
  const response = await fetch(`${aiConfig.baseUrl}/models`, {
    headers: headers(),
    signal,
  });
  if (!response.ok) {
    throw new ApiError('OPENROUTER_ERROR', 'Could not load the model list.', 502);
  }
  const body = (await response.json()) as { data: RawModel[] };
  return body.data
    .map((m) => ({
      id: m.id,
      name: m.name ?? m.id,
      contextLength: m.context_length ?? 0,
      supportsTools: (m.supported_parameters ?? []).includes('tools'),
      pricing: {
        prompt: m.pricing?.prompt ?? '0',
        completion: m.pricing?.completion ?? '0',
      },
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

function openRouterMessage(status: number, detail: string): string {
  if (status === 401) return 'OpenRouter rejected the API key. Check OPENROUTER_API_KEY.';
  if (status === 402) return 'This model needs OpenRouter credits. Pick a free model in Settings.';
  if (status === 429) return 'OpenRouter is rate-limiting requests. Wait a moment and retry.';
  try {
    const parsed = JSON.parse(detail) as { error?: { message?: string } };
    if (parsed.error?.message) return `OpenRouter: ${parsed.error.message}`;
  } catch {
    /* fall through */
  }
  return `OpenRouter request failed (HTTP ${status}).`;
}

// --- Wire types -------------------------------------------------------------

interface OpenRouterChunk {
  choices?: {
    delta?: {
      content?: string;
      tool_calls?: {
        index?: number;
        id?: string;
        function?: { name?: string; arguments?: string };
      }[];
    };
    message?: { content?: string };
    finish_reason?: string | null;
  }[];
}

interface RawModel {
  id: string;
  name?: string;
  context_length?: number;
  supported_parameters?: string[];
  pricing?: { prompt?: string; completion?: string };
}
