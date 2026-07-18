import fs from 'node:fs/promises';

import { db } from '@/lib/db';
import { filePath } from '@/lib/storage';
import { aiConfig } from '@/config/ai';

/**
 * Extracts text from an uploaded file for the AI-native tools (summarize,
 * translate, Q&A). PDFs go through pdf-parse; text/CSV/HTML are read directly.
 * Output is capped so a huge document cannot blow the model's context window.
 */
export async function extractDocumentText(
  fileId: string,
  sessionId: string,
): Promise<{ name: string; text: string; truncated: boolean }> {
  const file = await db.file.findFirst({ where: { id: fileId, sessionId } });
  if (!file) throw new Error('That file is no longer available.');

  const absolute = filePath(sessionId, file.storedName);
  let text = '';

  if (file.mimeType === 'application/pdf') {
    const { extractPdfText } = await import('@/lib/pdf/extract-text');
    const parsed = await extractPdfText(await fs.readFile(absolute));
    text = parsed.text;
  } else if (
    file.mimeType.startsWith('text/') ||
    file.mimeType === 'application/json'
  ) {
    text = await fs.readFile(absolute, 'utf8');
  } else {
    throw new Error(
      `I can read PDFs and text files directly. "${file.originalName}" is ${file.kind} — convert it to PDF first and I can read it.`,
    );
  }

  const trimmed = text.replace(/\n{3,}/g, '\n\n').trim();
  if (!trimmed) {
    throw new Error(
      `"${file.originalName}" has no extractable text — it may be a scanned image. Run OCR on it first.`,
    );
  }

  const truncated = trimmed.length > aiConfig.maxDocumentChars;
  return {
    name: file.originalName,
    text: truncated ? trimmed.slice(0, aiConfig.maxDocumentChars) : trimmed,
    truncated,
  };
}
