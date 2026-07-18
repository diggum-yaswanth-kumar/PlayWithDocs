import type { UploadedFile } from '@/hooks/use-tool-run';

/**
 * Contract for a tool's custom visual editor. The editor owns its own state and
 * calls `onRun` with fully-formed, schema-valid options. `uploadAux` persists an
 * extra file (e.g. a drawn signature) and returns its id for the options.
 */
export interface EditorProps {
  file: UploadedFile;
  files: UploadedFile[];
  busy: boolean;
  onRun: (options: Record<string, unknown>) => void;
  uploadAux: (blob: Blob, name: string) => Promise<string>;
}
