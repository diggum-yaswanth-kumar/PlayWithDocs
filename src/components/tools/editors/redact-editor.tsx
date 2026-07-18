'use client';

import * as React from 'react';
import { ChevronLeft, ChevronRight, Play, Trash2 } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { usePdfPages } from '@/hooks/use-pdf-pages';
import type { EditorProps } from '@/components/tools/editors/types';

interface Box {
  id: string;
  page: number; // 1-based
  x: number; // % from left
  y: number; // % from top
  width: number;
  height: number;
}

let bid = 0;

/** Redact editor: drag rectangles over content to permanently black out. */
export function RedactEditor({ file, busy, onRun }: EditorProps) {
  const { pages, error } = usePdfPages(file.id, 0.9);
  const [pageIndex, setPageIndex] = React.useState(0);
  const [boxes, setBoxes] = React.useState<Box[]>([]);
  const [draft, setDraft] = React.useState<Box | null>(null);
  const start = React.useRef<{ x: number; y: number } | null>(null);
  const areaRef = React.useRef<HTMLDivElement>(null);

  const page = pages[pageIndex];
  const pageNum = pageIndex + 1;

  const pct = (e: React.PointerEvent) => {
    const rect = areaRef.current!.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / rect.width) * 100,
      y: ((e.clientY - rect.top) / rect.height) * 100,
    };
  };

  const down = (e: React.PointerEvent) => {
    if (busy) return;
    const p = pct(e);
    start.current = p;
    setDraft({ id: 'draft', page: pageNum, x: p.x, y: p.y, width: 0, height: 0 });
    areaRef.current!.setPointerCapture(e.pointerId);
  };
  const move = (e: React.PointerEvent) => {
    if (!start.current) return;
    const p = pct(e);
    setDraft({
      id: 'draft',
      page: pageNum,
      x: Math.min(start.current.x, p.x),
      y: Math.min(start.current.y, p.y),
      width: Math.abs(p.x - start.current.x),
      height: Math.abs(p.y - start.current.y),
    });
  };
  const up = () => {
    if (draft && draft.width > 1 && draft.height > 1) {
      setBoxes((prev) => [...prev, { ...draft, id: `b${bid++}` }]);
    }
    setDraft(null);
    start.current = null;
  };

  const pageBoxes = boxes.filter((b) => b.page === pageNum);

  if (error) {
    return <p className="rounded-xl border border-destructive/30 bg-destructive/[0.06] p-4 text-sm text-destructive">{error}</p>;
  }

  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">
        Drag to draw black boxes over anything to remove. The output is rasterized, so redacted content
        cannot be recovered.
      </p>

      <div className="flex justify-center overflow-auto rounded-xl border border-border bg-secondary/40 p-4">
        {page ? (
          <div
            ref={areaRef}
            className="relative touch-none shadow-soft"
            style={{ cursor: 'crosshair' }}
            onPointerDown={down}
            onPointerMove={move}
            onPointerUp={up}
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={page.dataUrl} alt={`Page ${pageNum}`} className="block rounded" style={{ maxHeight: 480 }} draggable={false} />
            {[...pageBoxes, ...(draft ? [draft] : [])].map((b) => (
              <div
                key={b.id}
                className="absolute bg-black"
                style={{ left: `${b.x}%`, top: `${b.y}%`, width: `${b.width}%`, height: `${b.height}%` }}
              >
                {b.id !== 'draft' && (
                  <button
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      setBoxes((prev) => prev.filter((x) => x.id !== b.id));
                    }}
                    className="absolute -right-2 -top-2 flex size-5 items-center justify-center rounded-full bg-destructive text-destructive-foreground shadow"
                    aria-label="Remove box"
                  >
                    <Trash2 className="size-3" />
                  </button>
                )}
              </div>
            ))}
          </div>
        ) : (
          <div className="h-64 w-48 animate-pulse rounded bg-secondary" />
        )}
      </div>

      {pages.length > 1 && (
        <div className="flex items-center justify-center gap-4">
          <Button variant="outline" size="icon" disabled={pageIndex <= 0} onClick={() => setPageIndex((p) => p - 1)}>
            <ChevronLeft />
          </Button>
          <span className="text-sm tabular-nums">Page {pageNum} / {pages.length}</span>
          <Button variant="outline" size="icon" disabled={pageIndex >= pages.length - 1} onClick={() => setPageIndex((p) => p + 1)}>
            <ChevronRight />
          </Button>
        </div>
      )}

      <Button
        size="lg"
        className="w-full"
        disabled={busy || boxes.length === 0}
        onClick={() =>
          onRun({
            areas: boxes.map(({ page, x, y, width, height }) => ({ page, x, y, width, height })),
          })
        }
      >
        <Play />
        Redact {boxes.length} area{boxes.length === 1 ? '' : 's'}
      </Button>
    </div>
  );
}
