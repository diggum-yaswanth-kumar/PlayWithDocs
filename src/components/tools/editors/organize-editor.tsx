'use client';

import * as React from 'react';
import { motion } from 'framer-motion';
import { Play, RotateCw, Trash2, Undo2 } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { usePdfPages } from '@/hooks/use-pdf-pages';
import { cn } from '@/lib/utils';
import type { EditorProps } from '@/components/tools/editors/types';

interface PageState {
  source: number; // 1-based original page number
  rotation: 0 | 90 | 180 | 270;
  deleted: boolean;
}

/**
 * Visual page organizer: drag to reorder, rotate, and delete pages, then emit
 * `order` (kept pages in new order) + `rotations` for the organize_pages tool.
 */
export function OrganizeEditor({ file, busy, onRun }: EditorProps) {
  const { pages, loading, error } = usePdfPages(file.id);
  const [state, setState] = React.useState<PageState[]>([]);
  const dragIndex = React.useRef<number | null>(null);

  // Seed the working state once thumbnails have a known page count.
  React.useEffect(() => {
    if (pages.length && state.length !== pages.length) {
      setState(pages.map((p) => ({ source: p.pageNumber, rotation: 0, deleted: false })));
    }
  }, [pages, state.length]);

  const thumbBySource = React.useMemo(
    () => new Map(pages.map((p) => [p.pageNumber, p])),
    [pages],
  );

  const rotate = (index: number) =>
    setState((prev) =>
      prev.map((p, i) =>
        i === index ? { ...p, rotation: ((p.rotation + 90) % 360) as PageState['rotation'] } : p,
      ),
    );

  const toggleDelete = (index: number) =>
    setState((prev) => prev.map((p, i) => (i === index ? { ...p, deleted: !p.deleted } : p)));

  const reorder = (from: number, to: number) =>
    setState((prev) => {
      const next = [...prev];
      const [moved] = next.splice(from, 1);
      if (moved) next.splice(to, 0, moved);
      return next;
    });

  const kept = state.filter((p) => !p.deleted);

  const run = () => {
    const order = kept.map((p) => p.source);
    const rotations: Record<string, 90 | 180 | 270> = {};
    for (const p of kept) {
      if (p.rotation !== 0) rotations[String(p.source)] = p.rotation as 90 | 180 | 270;
    }
    onRun({ order, ...(Object.keys(rotations).length ? { rotations } : {}) });
  };

  if (error) {
    return <p className="rounded-xl border border-destructive/30 bg-destructive/[0.06] p-4 text-sm text-destructive">{error}</p>;
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground">
          {loading
            ? 'Rendering pages…'
            : `${kept.length} of ${state.length} page${state.length === 1 ? '' : 's'} kept · drag to reorder`}
        </p>
        {state.some((p) => p.deleted || p.rotation) && (
          <Button
            variant="ghost"
            size="sm"
            onClick={() => setState((prev) => prev.map((p) => ({ ...p, deleted: false, rotation: 0 })))}
          >
            <Undo2 className="size-4" />
            Reset
          </Button>
        )}
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4">
        {state.map((page, index) => {
          const thumb = thumbBySource.get(page.source);
          return (
            <motion.div
              layout
              key={page.source}
              draggable={!busy}
              onDragStart={() => (dragIndex.current = index)}
              onDragOver={(e) => e.preventDefault()}
              onDrop={() => {
                if (dragIndex.current !== null && dragIndex.current !== index) {
                  reorder(dragIndex.current, index);
                }
                dragIndex.current = null;
              }}
              className={cn(
                'group relative cursor-grab rounded-xl border bg-card p-2 active:cursor-grabbing',
                page.deleted ? 'border-destructive/40 opacity-40' : 'border-border hover:border-primary/40',
              )}
            >
              <div className="relative overflow-hidden rounded-lg bg-secondary">
                {thumb ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={thumb.dataUrl}
                    alt={`Page ${page.source}`}
                    className="mx-auto block transition-transform duration-300"
                    style={{ transform: `rotate(${page.rotation}deg)`, maxHeight: 180 }}
                  />
                ) : (
                  <div className="aspect-[3/4] animate-pulse" />
                )}

                <div className="absolute inset-x-0 top-0 flex justify-between p-1.5 opacity-0 transition-opacity group-hover:opacity-100">
                  <button
                    type="button"
                    onClick={() => rotate(index)}
                    className="flex size-7 items-center justify-center rounded-md bg-background/90 text-foreground shadow-soft hover:bg-primary hover:text-primary-foreground"
                    aria-label={`Rotate page ${page.source}`}
                  >
                    <RotateCw className="size-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => toggleDelete(index)}
                    className={cn(
                      'flex size-7 items-center justify-center rounded-md shadow-soft',
                      page.deleted
                        ? 'bg-primary text-primary-foreground'
                        : 'bg-background/90 text-foreground hover:bg-destructive hover:text-destructive-foreground',
                    )}
                    aria-label={page.deleted ? `Restore page ${page.source}` : `Delete page ${page.source}`}
                  >
                    {page.deleted ? <Undo2 className="size-3.5" /> : <Trash2 className="size-3.5" />}
                  </button>
                </div>
              </div>

              <p className="mt-1.5 text-center text-xs text-muted-foreground">
                {index + 1}
                {page.source !== index + 1 && (
                  <span className="ml-1 text-[10px]">(was {page.source})</span>
                )}
              </p>
            </motion.div>
          );
        })}
      </div>

      <Button size="lg" className="w-full" disabled={busy || loading || kept.length === 0} onClick={run}>
        <Play />
        Apply changes
      </Button>
      {kept.length === 0 && !loading && (
        <p className="text-center text-sm text-muted-foreground">Keep at least one page.</p>
      )}
    </div>
  );
}
