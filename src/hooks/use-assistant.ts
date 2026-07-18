'use client';

import * as React from 'react';

import type { AgentEvent, PlanStep } from '@/types/ai';

export interface ChatAttachmentUI {
  fileId: string;
  name: string;
  mimeType: string;
  size: number;
  kind: string;
}

export interface AssistantOutput {
  id: string;
  name: string;
  size: number;
  mimeType: string;
}

export interface ChatMessageUI {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  attachments?: ChatAttachmentUI[];
  steps?: PlanStep[];
  outputs?: AssistantOutput[];
  streaming?: boolean;
  error?: string;
}

let idCounter = 0;
const nextId = () => `m${Date.now()}-${idCounter++}`;

/**
 * Drives the assistant conversation: uploads attachments, opens the SSE stream,
 * and reduces AgentEvents into renderable message state. One turn at a time.
 */
export function useAssistant() {
  const [messages, setMessages] = React.useState<ChatMessageUI[]>([]);
  const [busy, setBusy] = React.useState(false);
  const conversationId = React.useRef<string | null>(null);
  const abortRef = React.useRef<AbortController | null>(null);
  // Output file metadata is fetched lazily; cache to avoid refetching.
  const fileMeta = React.useRef(new Map<string, AssistantOutput>());

  const patchAssistant = React.useCallback(
    (id: string, patch: Partial<ChatMessageUI> | ((m: ChatMessageUI) => ChatMessageUI)) => {
      setMessages((prev) =>
        prev.map((m) =>
          m.id === id ? (typeof patch === 'function' ? patch(m) : { ...m, ...patch }) : m,
        ),
      );
    },
    [],
  );

  const resolveOutputs = React.useCallback(async (fileIds: string[]): Promise<AssistantOutput[]> => {
    const out: AssistantOutput[] = [];
    for (const id of fileIds) {
      if (fileMeta.current.has(id)) {
        out.push(fileMeta.current.get(id)!);
        continue;
      }
      try {
        const res = await fetch(`/api/files/${id}`);
        const body = await res.json();
        if (body.ok) {
          const meta: AssistantOutput = {
            id,
            name: body.data.file.originalName,
            size: body.data.file.size,
            mimeType: body.data.file.mimeType,
          };
          fileMeta.current.set(id, meta);
          out.push(meta);
        }
      } catch {
        /* ignore a single missing file */
      }
    }
    return out;
  }, []);

  const send = React.useCallback(
    async (text: string, files: File[]) => {
      if (busy) return;
      setBusy(true);

      // 1. Upload any attachments first (reuse the same endpoint tools use).
      let attachments: ChatAttachmentUI[] = [];
      if (files.length > 0) {
        try {
          const form = new FormData();
          for (const file of files) form.append('files', file);
          const res = await fetch('/api/files', { method: 'POST', body: form });
          const body = await res.json();
          if (body.ok) {
            type UploadedRow = {
              id: string;
              originalName: string;
              mimeType: string;
              size: number;
              kind: string;
            };
            attachments = (body.data.files as UploadedRow[]).map((f) => ({
              fileId: f.id,
              name: f.originalName,
              mimeType: f.mimeType,
              size: f.size,
              kind: f.kind,
            }));
          }
        } catch {
          /* proceed without attachments */
        }
      }

      const userMsg: ChatMessageUI = {
        id: nextId(),
        role: 'user',
        content: text,
        attachments,
      };
      const assistantId = nextId();
      setMessages((prev) => [
        ...prev,
        userMsg,
        { id: assistantId, role: 'assistant', content: '', steps: [], streaming: true },
      ]);

      // 2. Open the SSE stream.
      const controller = new AbortController();
      abortRef.current = controller;

      try {
        const res = await fetch('/api/ai/chat', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            conversationId: conversationId.current ?? undefined,
            message: text,
            attachments,
          }),
          signal: controller.signal,
        });

        const convId = res.headers.get('X-Conversation-Id');
        if (convId) conversationId.current = convId;

        if (!res.ok || !res.body) {
          const body = await res.json().catch(() => null);
          throw new Error(body?.error?.message ?? `Request failed (${res.status}).`);
        }

        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';
        const producedFileIds: string[] = [];

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const frames = buffer.split('\n\n');
          buffer = frames.pop() ?? '';

          for (const frame of frames) {
            const line = frame.trim();
            if (!line.startsWith('data:')) continue;
            const event = JSON.parse(line.slice(5).trim()) as AgentEvent;
            await handleEvent(event, assistantId, producedFileIds);
          }
        }

        // Resolve any produced files into download cards.
        if (producedFileIds.length) {
          const outputs = await resolveOutputs(producedFileIds);
          patchAssistant(assistantId, (m) => ({ ...m, outputs }));
        }
        patchAssistant(assistantId, { streaming: false });
      } catch (error) {
        if (controller.signal.aborted) {
          patchAssistant(assistantId, { streaming: false });
        } else {
          patchAssistant(assistantId, {
            streaming: false,
            error: error instanceof Error ? error.message : 'Something went wrong.',
          });
        }
      } finally {
        abortRef.current = null;
        setBusy(false);
      }

      async function handleEvent(
        event: AgentEvent,
        assistantId: string,
        producedFileIds: string[],
      ) {
        switch (event.type) {
          case 'token':
            patchAssistant(assistantId, (m) => ({ ...m, content: m.content + event.text }));
            break;
          case 'plan':
            if (event.plan.steps.length) {
              patchAssistant(assistantId, { steps: event.plan.steps });
            }
            break;
          case 'step':
            patchAssistant(assistantId, (m) => {
              const steps = [...(m.steps ?? [])];
              const idx = steps.findIndex((s) => s.id === event.step.id);
              if (idx >= 0) steps[idx] = event.step;
              else steps.push(event.step);
              return { ...m, steps };
            });
            break;
          case 'result':
            if (event.result.outputFileIds) producedFileIds.push(...event.result.outputFileIds);
            break;
          case 'error':
            patchAssistant(assistantId, { error: event.message });
            break;
          case 'done':
            break;
        }
      }
    },
    [busy, patchAssistant, resolveOutputs],
  );

  const stop = React.useCallback(() => {
    abortRef.current?.abort();
  }, []);

  const reset = React.useCallback(() => {
    abortRef.current?.abort();
    conversationId.current = null;
    setMessages([]);
    setBusy(false);
  }, []);

  return { messages, busy, send, stop, reset };
}
