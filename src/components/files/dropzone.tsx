'use client';

import * as React from 'react';
import { useDropzone } from 'react-dropzone';
import { motion, AnimatePresence } from 'framer-motion';
import { FileText, GripVertical, Image as ImageIcon, Upload, X } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Progress } from '@/components/ui/misc';
import { cn, formatBytes } from '@/lib/utils';
import type { UploadedFile } from '@/hooks/use-tool-run';

interface DropzoneProps {
  accept: string[];
  multiple: boolean;
  files: UploadedFile[];
  uploading: boolean;
  uploadProgress: number;
  onUpload: (files: File[]) => void;
  onRemove: (id: string) => void;
  onReorder: (from: number, to: number) => void;
}

export function Dropzone({
  accept,
  multiple,
  files,
  uploading,
  uploadProgress,
  onUpload,
  onRemove,
  onReorder,
}: DropzoneProps) {
  const acceptMap = React.useMemo(
    () => Object.fromEntries(accept.map((mime) => [mime, [] as string[]])),
    [accept],
  );

  const { getRootProps, getInputProps, isDragActive, open } = useDropzone({
    accept: acceptMap,
    multiple,
    noClick: files.length > 0, // once files exist, the zone shrinks to a button
    noKeyboard: files.length > 0,
    onDrop: (accepted) => accepted.length > 0 && onUpload(accepted),
  });

  const showZone = files.length === 0;

  return (
    <div className="space-y-4">
      <div
        {...getRootProps()}
        className={cn(
          'relative rounded-2xl border-2 border-dashed transition-all duration-300',
          showZone ? 'p-12' : 'p-5',
          isDragActive
            ? 'border-primary bg-primary/5 scale-[1.01]'
            : 'border-border bg-surface/60 hover:border-primary/50',
        )}
      >
        <input {...getInputProps()} />

        {showZone ? (
          <div className="flex flex-col items-center text-center">
            <motion.span
              animate={isDragActive ? { y: -6 } : { y: 0 }}
              className="mb-4 flex size-16 items-center justify-center rounded-2xl bg-primary/10 text-primary"
            >
              <Upload className="size-7" />
            </motion.span>
            <p className="text-lg font-medium">
              {isDragActive ? 'Drop them here' : 'Drag & drop your files'}
            </p>
            <p className="mt-1 text-sm text-muted-foreground">
              or <span className="font-medium text-primary">browse</span> — up to 100 MB each
            </p>
          </div>
        ) : (
          <div className="flex items-center justify-between gap-4">
            <p className="text-sm text-muted-foreground">
              {files.length} file{files.length === 1 ? '' : 's'} ready
            </p>
            {multiple && (
              <Button type="button" variant="outline" size="sm" onClick={open}>
                <Upload />
                Add more
              </Button>
            )}
          </div>
        )}
      </div>

      {uploading && (
        <div className="space-y-2">
          <div className="flex justify-between text-sm">
            <span className="text-muted-foreground">Uploading…</span>
            <span className="font-medium tabular-nums">{uploadProgress}%</span>
          </div>
          <Progress value={uploadProgress} />
        </div>
      )}

      <AnimatePresence initial={false}>
        {files.map((file, index) => (
          <motion.div
            key={file.id}
            layout
            initial={{ opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, x: -12 }}
            transition={{ duration: 0.2 }}
            className="flex items-center gap-3 rounded-xl border border-border bg-card p-3"
          >
            {multiple && files.length > 1 && (
              <div className="flex flex-col">
                <button
                  type="button"
                  aria-label="Move up"
                  disabled={index === 0}
                  onClick={() => onReorder(index, index - 1)}
                  className="text-muted-foreground transition-colors hover:text-foreground disabled:opacity-25"
                >
                  <GripVertical className="size-4 rotate-90" />
                </button>
              </div>
            )}

            <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-secondary text-muted-foreground">
              {file.kind === 'image' ? (
                <ImageIcon className="size-4" />
              ) : (
                <FileText className="size-4" />
              )}
            </span>

            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium">{file.originalName}</p>
              <p className="text-xs text-muted-foreground">
                {formatBytes(file.size)}
                {file.pageCount ? ` · ${file.pageCount} pages` : ''}
              </p>
            </div>

            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label={`Remove ${file.originalName}`}
              onClick={() => onRemove(file.id)}
            >
              <X />
            </Button>
          </motion.div>
        ))}
      </AnimatePresence>
    </div>
  );
}
