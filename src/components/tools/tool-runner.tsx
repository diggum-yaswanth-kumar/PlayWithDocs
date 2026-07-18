'use client';

import * as React from 'react';
import Link from 'next/link';
import { AnimatePresence, motion } from 'framer-motion';
import {
  ArrowLeft,
  CheckCircle2,
  CircleAlert,
  Download,
  Play,
  RotateCcw,
  X,
} from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Progress } from '@/components/ui/misc';
import { Dropzone } from '@/components/files/dropzone';
import { ToolIcon } from '@/components/tools/tool-icon';
import {
  ToolOptionsForm,
  defaultValues,
  serializeValues,
} from '@/components/tools/tool-options';
import { TOOL_EDITORS } from '@/components/tools/editors';
import { useToolRun } from '@/hooks/use-tool-run';
import { formatBytes } from '@/lib/utils';
import type { ToolDefinition } from '@/types';

export function ToolRunner({ tool }: { tool: ToolDefinition }) {
  const {
    files,
    uploading,
    uploadProgress,
    job,
    error,
    upload,
    removeFile,
    reorder,
    run,
    cancel,
    reset,
    uploadAux,
  } = useToolRun(tool.id);

  const CustomEditor = TOOL_EDITORS[tool.id];

  const [values, setValues] = React.useState<Record<string, unknown>>(() =>
    defaultValues(tool.id),
  );

  const setValue = React.useCallback((name: string, value: unknown) => {
    setValues((prev) => ({ ...prev, [name]: value }));
  }, []);

  const minFiles = tool.inputArity === 'pair' ? 2 : 1;
  const enoughFiles = files.length >= minFiles;
  const busy = job?.status === 'PENDING' || job?.status === 'PROCESSING';
  const done = job?.status === 'COMPLETED';
  const failed = job?.status === 'FAILED';
  const cancelled = job?.status === 'CANCELLED';

  const arityHint =
    tool.inputArity === 'pair'
      ? 'Add exactly two files to compare.'
      : tool.inputArity === 'multiple'
        ? 'Add two or more files.'
        : 'Add one file.';

  return (
    <div className="mx-auto max-w-3xl">
      <Link
        href="/tools"
        className="mb-8 inline-flex items-center gap-2 text-sm text-muted-foreground transition-colors hover:text-foreground"
      >
        <ArrowLeft className="size-4" />
        All tools
      </Link>

      <header className="mb-10 flex items-start gap-4">
        <ToolIcon name={tool.icon} category={tool.category} className="size-14" />
        <div>
          <h1 className="text-3xl font-semibold tracking-tight">{tool.name}</h1>
          <p className="mt-1.5 text-muted-foreground">{tool.description}</p>
        </div>
      </header>

      <AnimatePresence mode="wait">
        {/* ---------------------------------------------------------------- */}
        {/* Result                                                            */}
        {/* ---------------------------------------------------------------- */}
        {done ? (
          <motion.section
            key="done"
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            className="rounded-2xl border border-success/30 bg-success/[0.06] p-8 text-center"
          >
            <motion.span
              initial={{ scale: 0.6 }}
              animate={{ scale: 1 }}
              transition={{ type: 'spring', stiffness: 260, damping: 18 }}
              className="mx-auto mb-4 flex size-14 items-center justify-center rounded-full bg-success/15 text-success"
            >
              <CheckCircle2 className="size-7" />
            </motion.span>

            <h2 className="text-xl font-semibold">Done</h2>
            <p className="mt-1.5 text-muted-foreground">{job.stage}</p>

            <div className="mt-6 space-y-2.5">
              {job.outputs.map((output) => (
                <div
                  key={output.id}
                  className="flex items-center gap-3 rounded-xl border border-border bg-card p-3 text-left"
                >
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">{output.originalName}</p>
                    <p className="text-xs text-muted-foreground">{formatBytes(output.size)}</p>
                  </div>
                  <Button size="sm" asChild>
                    <a href={`/api/download/${output.id}`} download>
                      <Download />
                      Download
                    </a>
                  </Button>
                </div>
              ))}
            </div>

            <Button variant="outline" className="mt-6" onClick={reset}>
              <RotateCcw />
              Run another
            </Button>
          </motion.section>
        ) : busy ? (
          /* -------------------------------------------------------------- */
          /* Progress                                                        */
          /* -------------------------------------------------------------- */
          <motion.section
            key="busy"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            className="rounded-2xl border border-border bg-card p-8"
          >
            <div className="mb-4 flex items-center justify-between">
              <div>
                <p className="font-medium">
                  {job.stage ?? 'Working…'}
                </p>
                <p className="text-sm text-muted-foreground">
                  {job.status === 'PENDING' ? 'Waiting for a worker…' : 'Processing your file'}
                </p>
              </div>
              <span className="text-2xl font-semibold tabular-nums">{job.progress}%</span>
            </div>

            <Progress value={job.progress} />

            <Button variant="ghost" size="sm" className="mt-5" onClick={cancel}>
              <X />
              Cancel
            </Button>
          </motion.section>
        ) : (
          /* -------------------------------------------------------------- */
          /* Setup                                                           */
          /* -------------------------------------------------------------- */
          <motion.section
            key="setup"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            className="space-y-8"
          >
            <Dropzone
              accept={tool.accept}
              multiple={tool.inputArity !== 'single'}
              files={files}
              uploading={uploading}
              uploadProgress={uploadProgress}
              onUpload={upload}
              onRemove={removeFile}
              onReorder={reorder}
            />

            {files.length > 0 &&
              (CustomEditor ? (
                enoughFiles ? (
                  <CustomEditor
                    file={files[0]!}
                    files={files}
                    busy={uploading}
                    onRun={run}
                    uploadAux={uploadAux}
                  />
                ) : (
                  <p className="text-center text-sm text-muted-foreground">{arityHint}</p>
                )
              ) : (
                <>
                  <ToolOptionsForm toolId={tool.id} values={values} onChange={setValue} />

                  <Button
                    size="lg"
                    className="w-full"
                    disabled={!enoughFiles || uploading}
                    onClick={() => run(serializeValues(tool.id, values))}
                  >
                    <Play />
                    {tool.name}
                  </Button>

                  {!enoughFiles && (
                    <p className="text-center text-sm text-muted-foreground">{arityHint}</p>
                  )}
                </>
              ))}
          </motion.section>
        )}
      </AnimatePresence>

      {(error || failed || cancelled) && (
        <motion.div
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          className="mt-6 flex items-start gap-3 rounded-xl border border-destructive/30 bg-destructive/[0.06] p-4"
        >
          <CircleAlert className="mt-0.5 size-5 shrink-0 text-destructive" />
          <div className="flex-1">
            <p className="text-sm font-medium text-destructive">
              {cancelled ? 'Cancelled' : 'That did not work'}
            </p>
            <p className="mt-0.5 text-sm text-muted-foreground">
              {error ?? job?.error ?? 'The job was cancelled.'}
            </p>
          </div>
          {(failed || cancelled) && (
            <Button variant="ghost" size="sm" onClick={reset}>
              Start over
            </Button>
          )}
        </motion.div>
      )}
    </div>
  );
}
