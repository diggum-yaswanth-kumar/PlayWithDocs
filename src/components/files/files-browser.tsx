'use client';

import * as React from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { toast } from 'sonner';
import {
  Download,
  FileArchive,
  FileSpreadsheet,
  FileText,
  Image as ImageIcon,
  Presentation,
  Search,
  Trash2,
} from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge, Skeleton } from '@/components/ui/misc';
import { formatBytes, formatRelativeTime } from '@/lib/utils';
import type { ApiResult } from '@/types';

interface StoredFileRow {
  id: string;
  originalName: string;
  size: number;
  mimeType: string;
  kind: string;
  source: string;
  pageCount: number | null;
  thumbnailPath: string | null;
  createdAt: string;
  producedByJob: { tool: string } | null;
}

const KIND_ICON: Record<string, typeof FileText> = {
  pdf: FileText,
  image: ImageIcon,
  archive: FileArchive,
  word: FileText,
  excel: FileSpreadsheet,
  powerpoint: Presentation,
  text: FileText,
};

export function FilesBrowser() {
  const [files, setFiles] = React.useState<StoredFileRow[] | null>(null);
  const [query, setQuery] = React.useState('');

  // Debounce so typing does not fire a request per keystroke.
  React.useEffect(() => {
    const timer = setTimeout(async () => {
      try {
        const url = query.trim()
          ? `/api/files?q=${encodeURIComponent(query.trim())}`
          : '/api/files';
        const response = await fetch(url);
        const body = (await response.json()) as ApiResult<{ files: StoredFileRow[] }>;
        setFiles(body.ok ? body.data.files : []);
      } catch {
        setFiles([]);
      }
    }, query ? 250 : 0);

    return () => clearTimeout(timer);
  }, [query]);

  const remove = async (file: StoredFileRow) => {
    setFiles((prev) => prev?.filter((f) => f.id !== file.id) ?? null);
    const response = await fetch(`/api/files/${file.id}`, { method: 'DELETE' });
    if (response.ok) {
      toast.success(`Deleted ${file.originalName}`);
    } else {
      toast.error('Could not delete that file');
    }
  };

  return (
    <div className="space-y-6">
      <div className="relative max-w-md">
        <Search className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search your files…"
          className="pl-10"
          aria-label="Search files"
        />
      </div>

      {files === null ? (
        <div className="space-y-2.5">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-[76px]" />
          ))}
        </div>
      ) : files.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-border py-20 text-center">
          <p className="font-medium">
            {query ? `Nothing matches “${query}”` : 'No files yet'}
          </p>
          <p className="mt-1 text-sm text-muted-foreground">
            {query ? 'Try a different search.' : 'Run any tool and your files will show up here.'}
          </p>
        </div>
      ) : (
        <div className="space-y-2.5">
          <AnimatePresence initial={false}>
            {files.map((file) => {
              const Icon = KIND_ICON[file.kind] ?? FileText;
              return (
                <motion.div
                  key={file.id}
                  layout
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, x: -12 }}
                  transition={{ duration: 0.2 }}
                  className="flex items-center gap-4 rounded-2xl border border-border bg-card p-4 transition-colors hover:border-primary/30"
                >
                  {file.thumbnailPath ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={`/api/files/${file.id}/thumbnail`}
                      alt=""
                      className="size-12 shrink-0 rounded-lg border border-border object-cover"
                    />
                  ) : (
                    <span className="flex size-12 shrink-0 items-center justify-center rounded-lg bg-secondary text-muted-foreground">
                      <Icon className="size-5" />
                    </span>
                  )}

                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <p className="truncate font-medium">{file.originalName}</p>
                      {file.source === 'result' && (
                        <Badge variant="success" className="shrink-0">Result</Badge>
                      )}
                    </div>
                    <p className="mt-0.5 text-sm text-muted-foreground">
                      {formatBytes(file.size)}
                      {file.pageCount ? ` · ${file.pageCount} pages` : ''}
                      {' · '}
                      {formatRelativeTime(file.createdAt)}
                    </p>
                  </div>

                  <div className="flex shrink-0 gap-1">
                    <Button variant="ghost" size="icon" asChild aria-label="Download">
                      <a href={`/api/download/${file.id}`} download>
                        <Download />
                      </a>
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label="Delete"
                      onClick={() => remove(file)}
                      className="text-muted-foreground hover:text-destructive"
                    >
                      <Trash2 />
                    </Button>
                  </div>
                </motion.div>
              );
            })}
          </AnimatePresence>
        </div>
      )}
    </div>
  );
}
