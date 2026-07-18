'use client';

import * as React from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Eraser,
  Play,
  Square,
  Trash2,
  Type,
} from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { loadPdfDocument, renderPageToCanvas, type PDFDocumentProxy } from '@/lib/pdf/pdfjs-client';
import { cn } from '@/lib/utils';
import type { EditorProps } from '@/components/tools/editors/types';

type Tool = 'text' | 'whiteout' | 'rect';

interface Element {
  id: string;
  type: Tool;
  page: number;
  x: number; // screen px, from page top-left at current scale
  y: number;
  w: number;
  h: number;
  text?: string;
  color: string;
  fontSize: number; // screen px
}

const DISPLAY_SCALE = 1.4;
let uid = 0;

/** In-browser PDF editor. Emits pdf-lib edit ops in PDF coordinates. */
export function PdfEditor({ file, busy, onRun }: EditorProps) {
  const [doc, setDoc] = React.useState<PDFDocumentProxy | null>(null);
  const [pageNum, setPageNum] = React.useState(1);
  const [numPages, setNumPages] = React.useState(0);
  const [tool, setTool] = React.useState<Tool>('text');
  const [color, setColor] = React.useState('#1a1a1a');
  const [elements, setElements] = React.useState<Element[]>([]);
  const [selected, setSelected] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);

  const canvasRef = React.useRef<HTMLCanvasElement>(null);
  const overlayRef = React.useRef<HTMLDivElement>(null);
  // Per-page PDF point size, keyed by page number, for coordinate mapping.
  const pageDims = React.useRef<Map<number, { w: number; h: number; cssW: number; cssH: number }>>(
    new Map(),
  );
  const drag = React.useRef<{ id: string; offX: number; offY: number } | null>(null);

  // Load the document once.
  React.useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(`/api/download/${file.id}`);
        const buffer = await res.arrayBuffer();
        const document = await loadPdfDocument(buffer);
        if (cancelled) return;
        setDoc(document);
        setNumPages(document.numPages);
      } catch {
        if (!cancelled) setError('Could not open this PDF.');
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [file.id]);

  // Render the current page whenever it changes.
  React.useEffect(() => {
    if (!doc || !canvasRef.current) return;
    let cancelled = false;
    (async () => {
      const dims = await renderPageToCanvas(doc, pageNum, canvasRef.current!, DISPLAY_SCALE);
      if (cancelled) return;
      pageDims.current.set(pageNum, {
        w: dims.viewportWidth,
        h: dims.viewportHeight,
        cssW: dims.width,
        cssH: dims.height,
      });
    })();
    return () => {
      cancelled = true;
    };
  }, [doc, pageNum]);

  const addAt = (clientX: number, clientY: number) => {
    const rect = overlayRef.current?.getBoundingClientRect();
    if (!rect) return;
    const x = clientX - rect.left;
    const y = clientY - rect.top;

    const el: Element = {
      id: `e${uid++}`,
      type: tool,
      page: pageNum,
      x,
      y,
      w: tool === 'text' ? 160 : 120,
      h: tool === 'text' ? 24 : 40,
      text: tool === 'text' ? 'Edit me' : undefined,
      color: tool === 'whiteout' ? '#ffffff' : color,
      fontSize: 18,
    };
    setElements((prev) => [...prev, el]);
    setSelected(el.id);
  };

  const pageElements = elements.filter((e) => e.page === pageNum);

  const onPointerDownEl = (e: React.PointerEvent, el: Element) => {
    e.stopPropagation();
    setSelected(el.id);
    const rect = overlayRef.current!.getBoundingClientRect();
    drag.current = { id: el.id, offX: e.clientX - rect.left - el.x, offY: e.clientY - rect.top - el.y };
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
  };

  const onPointerMove = (e: React.PointerEvent) => {
    if (!drag.current) return;
    const rect = overlayRef.current!.getBoundingClientRect();
    const x = e.clientX - rect.left - drag.current.offX;
    const y = e.clientY - rect.top - drag.current.offY;
    setElements((prev) => prev.map((el) => (el.id === drag.current!.id ? { ...el, x, y } : el)));
  };

  const onPointerUp = () => {
    drag.current = null;
  };

  const removeSelected = () => {
    if (!selected) return;
    setElements((prev) => prev.filter((e) => e.id !== selected));
    setSelected(null);
  };

  /** Convert screen elements into pdf-lib ops (PDF points, Y from bottom). */
  const buildOps = () => {
    const ops: Record<string, unknown>[] = [];
    for (const el of elements) {
      const dims = pageDims.current.get(el.page);
      if (!dims) continue;
      const sx = dims.w / dims.cssW; // px → pt
      const xPt = el.x * sx;
      const wPt = el.w * sx;
      const hPt = el.h * sx;
      const topPt = el.y * sx;

      if (el.type === 'text') {
        const fontPt = el.fontSize * sx;
        ops.push({
          type: 'add-text',
          page: el.page,
          x: round(xPt),
          y: round(dims.h - topPt - fontPt),
          text: el.text || ' ',
          fontSize: round(fontPt),
          color: el.color,
          fontFamily: 'helvetica',
        });
      } else if (el.type === 'whiteout') {
        ops.push({
          type: 'whiteout',
          page: el.page,
          x: round(xPt),
          y: round(dims.h - topPt - hPt),
          width: round(wPt),
          height: round(hPt),
          color: el.color,
        });
      } else {
        ops.push({
          type: 'add-rect',
          page: el.page,
          x: round(xPt),
          y: round(dims.h - topPt - hPt),
          width: round(wPt),
          height: round(hPt),
          strokeColor: el.color,
          strokeWidth: 1.5,
        });
      }
    }
    return ops;
  };

  if (error) {
    return <p className="rounded-xl border border-destructive/30 bg-destructive/[0.06] p-4 text-sm text-destructive">{error}</p>;
  }

  return (
    <div className="space-y-4">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center gap-2 rounded-xl border border-border bg-card p-2">
        <ToolButton active={tool === 'text'} onClick={() => setTool('text')} icon={<Type className="size-4" />}>
          Text
        </ToolButton>
        <ToolButton active={tool === 'whiteout'} onClick={() => setTool('whiteout')} icon={<Eraser className="size-4" />}>
          Whiteout
        </ToolButton>
        <ToolButton active={tool === 'rect'} onClick={() => setTool('rect')} icon={<Square className="size-4" />}>
          Box
        </ToolButton>

        <div className="mx-1 h-6 w-px bg-border" />
        <label className="flex items-center gap-1.5 text-sm text-muted-foreground">
          Color
          <input
            type="color"
            value={color}
            onChange={(e) => {
              setColor(e.target.value);
              if (selected) setElements((prev) => prev.map((el) => (el.id === selected && el.type !== 'whiteout' ? { ...el, color: e.target.value } : el)));
            }}
            className="size-7 cursor-pointer rounded border border-border bg-transparent"
          />
        </label>

        {selected && (
          <Button variant="ghost" size="sm" onClick={removeSelected} className="ml-auto text-destructive">
            <Trash2 className="size-4" />
            Delete
          </Button>
        )}
      </div>

      <p className="text-xs text-muted-foreground">
        Click on the page to place a {tool === 'text' ? 'text box' : tool === 'whiteout' ? 'white cover' : 'box'}. Drag to move. Double-click text to edit.
      </p>

      {/* Page canvas + overlay */}
      <div className="flex justify-center overflow-auto rounded-xl border border-border bg-secondary/40 p-4">
        <div className="relative shadow-lift" style={{ lineHeight: 0 }}>
          <canvas ref={canvasRef} className="rounded" />
          <div
            ref={overlayRef}
            className="absolute inset-0"
            style={{ cursor: 'crosshair' }}
            onPointerDown={(e) => {
              if (e.target === overlayRef.current) {
                setSelected(null);
                addAt(e.clientX, e.clientY);
              }
            }}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
          >
            {pageElements.map((el) => (
              <div
                key={el.id}
                onPointerDown={(e) => onPointerDownEl(e, el)}
                className={cn(
                  'absolute touch-none select-none',
                  selected === el.id && 'outline outline-2 outline-primary outline-offset-1',
                )}
                style={{ left: el.x, top: el.y, width: el.w, height: el.h, cursor: 'move' }}
              >
                {el.type === 'text' ? (
                  <div
                    contentEditable={!busy}
                    suppressContentEditableWarning
                    onBlur={(e) =>
                      setElements((prev) =>
                        prev.map((x) => (x.id === el.id ? { ...x, text: e.currentTarget.textContent ?? '' } : x)),
                      )
                    }
                    onPointerDown={(e) => e.stopPropagation()}
                    className="w-full whitespace-nowrap outline-none"
                    style={{ color: el.color, fontSize: el.fontSize, fontFamily: 'Helvetica, Arial, sans-serif', lineHeight: 1.1 }}
                  >
                    {el.text}
                  </div>
                ) : (
                  <div
                    className="size-full"
                    style={
                      el.type === 'whiteout'
                        ? { background: el.color }
                        : { border: `1.5px solid ${el.color}` }
                    }
                  />
                )}
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Page nav */}
      {numPages > 1 && (
        <div className="flex items-center justify-center gap-4">
          <Button variant="outline" size="icon" disabled={pageNum <= 1} onClick={() => setPageNum((p) => p - 1)}>
            <ChevronLeft />
          </Button>
          <span className="text-sm tabular-nums">
            Page {pageNum} / {numPages}
          </span>
          <Button variant="outline" size="icon" disabled={pageNum >= numPages} onClick={() => setPageNum((p) => p + 1)}>
            <ChevronRight />
          </Button>
        </div>
      )}

      <Button
        size="lg"
        className="w-full"
        disabled={busy || elements.length === 0}
        onClick={() => onRun({ ops: buildOps() })}
      >
        <Play />
        Save edits ({elements.length})
      </Button>
      {elements.length === 0 && (
        <p className="text-center text-sm text-muted-foreground">Add at least one edit to save.</p>
      )}
    </div>
  );
}

function ToolButton({
  active,
  onClick,
  icon,
  children,
}: {
  active: boolean;
  onClick: () => void;
  icon: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        'flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium transition-colors',
        active ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:bg-secondary',
      )}
    >
      {icon}
      {children}
    </button>
  );
}

function round(n: number): number {
  return Math.round(n * 100) / 100;
}
