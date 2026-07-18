import { zodToJsonSchema } from 'zod-to-json-schema';

import { getToolAvailability, listTools } from '@/lib/tools';
import type { ChatToolSchema } from '@/lib/ai/openrouter';

/**
 * Derives the OpenRouter function-calling schema straight from the tool
 * registry — the model only ever sees tools whose engine is actually installed,
 * so it can never plan around a missing binary. Adding a tool to the registry
 * automatically teaches the assistant to use it; there is no separate AI list.
 */

/** Pure-AI capabilities with no PDF-engine equivalent (handled in the agent). */
export const AI_NATIVE_TOOLS: ChatToolSchema[] = [
  {
    type: 'function',
    function: {
      name: 'summarize_document',
      description:
        "Summarize an uploaded PDF or text document. Use when the user asks to summarize, give an overview, or 'what is this about'.",
      parameters: {
        type: 'object',
        properties: {
          fileId: { type: 'string', description: 'Id of the uploaded document to summarize.' },
          length: {
            type: 'string',
            enum: ['short', 'medium', 'detailed'],
            description: 'Desired summary length.',
          },
        },
        required: ['fileId'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'translate_document',
      description:
        'Translate the text of an uploaded PDF or text document into another language, returned as chat text.',
      parameters: {
        type: 'object',
        properties: {
          fileId: { type: 'string', description: 'Id of the uploaded document.' },
          targetLanguage: {
            type: 'string',
            description: 'Target language, e.g. "French", "Spanish", "Hindi".',
          },
        },
        required: ['fileId', 'targetLanguage'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'extract_key_points',
      description:
        'Pull out the most important points, facts, dates, or action items from an uploaded document.',
      parameters: {
        type: 'object',
        properties: {
          fileId: { type: 'string', description: 'Id of the uploaded document.' },
        },
        required: ['fileId'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'answer_question_about_document',
      description:
        "Answer a specific question using the contents of an uploaded document (a simple RAG-free read). Use for 'what does it say about X'.",
      parameters: {
        type: 'object',
        properties: {
          fileId: { type: 'string', description: 'Id of the uploaded document.' },
          question: { type: 'string', description: "The user's question about the document." },
        },
        required: ['fileId', 'question'],
      },
    },
  },
];

export const AI_NATIVE_NAMES = new Set(AI_NATIVE_TOOLS.map((t) => t.function.name));

/**
 * Full tool schema for a chat turn: available PDF tools + AI-native tools.
 * Every PDF tool gains an implicit `fileIds` array so the model can bind the
 * conversation's attachments to the operation without us threading them.
 */
export async function buildToolSchemas(): Promise<ChatToolSchema[]> {
  const availability = await getToolAvailability();

  const pdfTools: ChatToolSchema[] = listTools()
    .filter((tool) => availability[tool.def.id])
    .map((tool) => {
      const paramsSchema = zodToJsonSchema(tool.params, {
        target: 'openApi3',
        $refStrategy: 'none',
      }) as Record<string, unknown>;

      // Graft a fileIds binding onto the tool's own options.
      const properties = {
        fileIds: {
          type: 'array',
          items: { type: 'string' },
          description:
            'Ids of uploaded input files, in order. Merge/images take several; most tools take one; compare takes two.',
        },
        ...((paramsSchema.properties as Record<string, unknown>) ?? {}),
      };

      const required = Array.from(
        new Set(['fileIds', ...((paramsSchema.required as string[]) ?? [])]),
      );

      return {
        type: 'function',
        function: {
          name: tool.aiName,
          description: `${tool.def.name}: ${tool.def.description}`,
          parameters: {
            type: 'object',
            properties,
            required,
            additionalProperties: false,
          },
        },
      } satisfies ChatToolSchema;
    });

  return [...pdfTools, ...AI_NATIVE_TOOLS];
}
