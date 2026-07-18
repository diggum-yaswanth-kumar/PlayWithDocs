import { NextRequest } from 'next/server';
import { z } from 'zod';

import { db } from '@/lib/db';
import { aiConfig } from '@/config/ai';
import { rateLimit } from '@/lib/security/rate-limit';
import { requireSessionId } from '@/lib/session';
import { recordHistory } from '@/lib/queue';
import { runAgent, generateTitle } from '@/lib/ai/agent';
import { getActiveModel } from '@/lib/ai/settings';
import type { ChatCompletionMessage } from '@/lib/ai/openrouter';
import type { AgentEvent, ChatAttachment } from '@/types/ai';

// The agent may run for a while (tool jobs), so opt out of static optimization.
export const dynamic = 'force-dynamic';
export const maxDuration = 300;

const bodySchema = z.object({
  conversationId: z.string().optional(),
  message: z.string().min(1).max(8000),
  attachments: z
    .array(
      z.object({
        fileId: z.string(),
        name: z.string(),
        mimeType: z.string(),
        size: z.number(),
        kind: z.string(),
      }),
    )
    .max(aiConfig.maxAttachmentsPerMessage)
    .default([]),
});

export async function POST(req: NextRequest) {
  if (!aiConfig.enabled) {
    return json({ ok: false, error: { code: 'AI_DISABLED', message: 'The assistant is disabled — no OpenRouter API key is configured.' } }, 503);
  }

  let sessionId: string;
  try {
    sessionId = await requireSessionId();
  } catch {
    return json({ ok: false, error: { code: 'NO_SESSION', message: 'Load the app in a browser first.' } }, 401);
  }

  const limited = rateLimit('ai', sessionId);
  if (!limited.allowed) {
    return json(
      { ok: false, error: { code: 'RATE_LIMITED', message: 'Too many messages. Give it a moment.' } },
      429,
    );
  }

  const parsed = bodySchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return json({ ok: false, error: { code: 'INVALID', message: 'Invalid request.' } }, 422);
  }
  const { message, attachments } = parsed.data;

  const model = await getActiveModel();
  if (!model) {
    return json({ ok: false, error: { code: 'NO_MODEL', message: 'No AI model is selected. Choose one in Settings.' } }, 400);
  }

  // Verify attachment ownership and enrich with the coarse kind the agent uses.
  const enriched = await resolveAttachments(sessionId, attachments);

  // Load or create the conversation, then its recent history.
  const conversation = await loadConversation(sessionId, parsed.data.conversationId, message, model);
  const history = await loadHistory(conversation.id);

  // Persist the user turn immediately.
  await db.message.create({
    data: {
      conversationId: conversation.id,
      role: 'user',
      content: message,
      attachments: JSON.stringify(enriched),
    },
  });

  const encoder = new TextEncoder();
  const abort = new AbortController();
  req.signal.addEventListener('abort', () => abort.abort());

  const stream = new ReadableStream({
    async start(controller) {
      const send = (event: AgentEvent) =>
        controller.enqueue(encoder.encode(`data: ${JSON.stringify(event)}\n\n`));

      // Tell the client which conversation this is (esp. for a brand-new one).
      send({ type: 'plan', plan: { id: conversation.id, steps: [], status: 'planning' } } as AgentEvent);

      let assistantText = '';
      const producedFileIds: string[] = [];

      try {
        for await (const event of runAgent({
          sessionId,
          model,
          history,
          userMessage: message,
          attachments: enriched,
          signal: abort.signal,
        })) {
          if (event.type === 'token') assistantText += event.text;
          if (event.type === 'result' && event.result.outputFileIds) {
            producedFileIds.push(...event.result.outputFileIds);
          }
          send(event);
        }
      } catch (error) {
        send({
          type: 'error',
          message: error instanceof Error ? error.message : 'The assistant hit an error.',
        });
      } finally {
        // Persist the assistant turn (best-effort) for conversation continuity.
        if (assistantText.trim() || producedFileIds.length) {
          await db.message
            .create({
              data: {
                conversationId: conversation.id,
                role: 'assistant',
                content: assistantText,
                toolCalls: JSON.stringify(producedFileIds.map((id) => ({ outputFileId: id }))),
              },
            })
            .catch(() => {});
          await db.conversation
            .update({ where: { id: conversation.id }, data: { updatedAt: new Date() } })
            .catch(() => {});
          await recordHistory({
            sessionId,
            action: 'ai_message',
            summary: message.slice(0, 120),
            metadata: { model, outputs: producedFileIds.length },
          }).catch(() => {});
        }
        controller.close();
      }
    },
  });

  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Conversation-Id': conversation.id,
    },
  });
}

async function resolveAttachments(
  sessionId: string,
  attachments: { fileId: string; name: string; mimeType: string; size: number; kind: string }[],
): Promise<ChatAttachment[]> {
  if (attachments.length === 0) return [];
  const ids = attachments.map((a) => a.fileId);
  const files = await db.file.findMany({ where: { id: { in: ids }, sessionId } });
  const byId = new Map(files.map((f) => [f.id, f]));
  return attachments
    .filter((a) => byId.has(a.fileId))
    .map((a) => {
      const file = byId.get(a.fileId)!;
      return {
        fileId: file.id,
        name: file.originalName,
        mimeType: file.mimeType,
        size: file.size,
        kind: file.kind as ChatAttachment['kind'],
      };
    });
}

async function loadConversation(
  sessionId: string,
  conversationId: string | undefined,
  firstMessage: string,
  model: string,
) {
  if (conversationId) {
    const existing = await db.conversation.findFirst({
      where: { id: conversationId, sessionId },
    });
    if (existing) return existing;
  }
  const title = await generateTitle(model, firstMessage);
  return db.conversation.create({ data: { sessionId, title, model } });
}

async function loadHistory(conversationId: string): Promise<ChatCompletionMessage[]> {
  const rows = await db.message.findMany({
    where: { conversationId, role: { in: ['user', 'assistant'] } },
    orderBy: { createdAt: 'asc' },
    take: 20,
  });
  return rows.map((row) => ({
    role: row.role as 'user' | 'assistant',
    content: row.content,
  }));
}

function json(body: unknown, status: number) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}
