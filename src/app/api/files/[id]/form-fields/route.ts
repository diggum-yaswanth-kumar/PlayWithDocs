import fs from 'node:fs/promises';

import { PDFDocument } from 'pdf-lib';

import { withRoute, jsonOk, ApiError } from '@/lib/api';
import { db } from '@/lib/db';
import { filePath } from '@/lib/storage';

/** Lists the AcroForm fields of an uploaded PDF, for the Fill Forms editor. */
export const GET = withRoute<{ params: Promise<{ id: string }> }>(async (_req, ctx) => {
  const { id } = await ctx.params;

  const file = await db.file.findFirst({ where: { id, sessionId: ctx.sessionId } });
  if (!file) throw new ApiError('NOT_FOUND', 'File not found.', 404);
  if (file.mimeType !== 'application/pdf') {
    throw new ApiError('NOT_PDF', 'Only PDFs have form fields.', 422);
  }

  const bytes = await fs.readFile(filePath(ctx.sessionId, file.storedName));
  const doc = await PDFDocument.load(bytes, { ignoreEncryption: true });
  const form = doc.getForm();

  const fields = form.getFields().map((field) => {
    const type = field.constructor.name; // PDFTextField, PDFCheckBox, PDFDropdown…
    const base = { name: field.getName(), type };
    if (type === 'PDFDropdown') {
      return { ...base, kind: 'select', options: (field as unknown as { getOptions(): string[] }).getOptions() };
    }
    if (type === 'PDFRadioGroup') {
      return { ...base, kind: 'select', options: (field as unknown as { getOptions(): string[] }).getOptions() };
    }
    if (type === 'PDFCheckBox') return { ...base, kind: 'checkbox' };
    return { ...base, kind: 'text' };
  });

  return jsonOk({ fields });
});
