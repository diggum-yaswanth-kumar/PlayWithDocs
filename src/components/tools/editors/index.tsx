'use client';

import type { ToolId } from '@/types';
import type { EditorProps } from '@/components/tools/editors/types';
import { OrganizeEditor } from '@/components/tools/editors/organize-editor';
import { PdfEditor } from '@/components/tools/editors/pdf-editor';
import { SignEditor } from '@/components/tools/editors/sign-editor';
import { RedactEditor } from '@/components/tools/editors/redact-editor';
import { FillFormsEditor } from '@/components/tools/editors/fill-forms-editor';

/**
 * Tools whose options come from a visual editor rather than the generic form.
 * If a tool has an entry here, the runner shows the editor after upload and the
 * editor is responsible for producing schema-valid options.
 */
export const TOOL_EDITORS: Partial<Record<ToolId, React.ComponentType<EditorProps>>> = {
  'organize-pages': OrganizeEditor,
  'edit-text': PdfEditor,
  sign: SignEditor,
  redact: RedactEditor,
  'fill-forms': FillFormsEditor,
};

export type { EditorProps };
