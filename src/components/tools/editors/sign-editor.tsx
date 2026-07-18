'use client';

import * as React from 'react';
import { Eraser, Pen, Play, Type, Upload } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { usePdfPages } from '@/hooks/use-pdf-pages';
import { cn } from '@/lib/utils';
import type { EditorProps } from '@/components/tools/editors/types';

type Mode = 'draw' | 'type' | 'upload';

/**
 * Sign editor: draw / type / upload a signature, then click on a page preview to
 * place it. Emits sign_pdf options (image id or text + %-position + width).
 */
export function SignEditor({ file, busy, onRun, uploadAux }: EditorProps) {
  const { pages, error } = usePdfPages(file.id, 0.7);
  const [mode, setMode] = React.useState<Mode>('draw');
  const [typed, setTyped] = React.useState('');
  const [uploaded, setUploaded] = React.useState<{ id: string; url: string } | null>(null);
  const [pageIndex, setPageIndex] = React.useState(0);
  const [placement, setPlacement] = React.useState({ x: 60, y: 12, width: 28 });
  const [drawn, setDrawn] = React.useState(false);

  const padRef = React.useRef<HTMLCanvasElement>(null);
  const drawing = React.useRef(false);

  // Signature pad drawing.
  const padPos = (e: React.PointerEvent) => {
    const rect = padRef.current!.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  };
  const startDraw = (e: React.PointerEvent) => {
    drawing.current = true;
    const ctx = padRef.current!.getContext('2d')!;
    const { x, y } = padPos(e);
    ctx.beginPath();
    ctx.moveTo(x, y);
    padRef.current!.setPointerCapture(e.pointerId);
  };
  const moveDraw = (e: React.PointerEvent) => {
    if (!drawing.current) return;
    const ctx = padRef.current!.getContext('2d')!;
    ctx.strokeStyle = '#0b1e6b';
    ctx.lineWidth = 2.5;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    const { x, y } = padPos(e);
    ctx.lineTo(x, y);
    ctx.stroke();
    setDrawn(true);
  };
  const clearPad = () => {
    const ctx = padRef.current!.getContext('2d')!;
    ctx.clearRect(0, 0, padRef.current!.width, padRef.current!.height);
    setDrawn(false);
  };

  const page = pages[pageIndex];

  const placeOnClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!page) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const xPct = ((e.clientX - rect.left) / rect.width) * 100;
    const yFromTop = ((e.clientY - rect.top) / rect.height) * 100;
    // Store as % from bottom (PDF origin) and keep width.
    setPlacement((p) => ({ ...p, x: clamp(xPct - p.width / 2, 0, 100), y: clamp(100 - yFromTop, 0, 100) }));
  };

  const run = async () => {
    const base = { page: pageIndex + 1, x: placement.x, y: placement.y, widthPercent: placement.width };
    if (mode === 'type') {
      if (!typed.trim()) return;
      onRun({ ...base, signatureText: typed.trim() });
      return;
    }
    // draw or upload → we need an image file id
    if (mode === 'upload') {
      if (!uploaded) return;
      onRun({ ...base, signatureImageFileId: uploaded.id });
      return;
    }
    // draw: export the pad to a PNG blob and upload it as an aux file
    const blob = await new Promise<Blob | null>((resolve) => padRef.current!.toBlob(resolve, 'image/png'));
    if (!blob) return;
    const id = await uploadAux(blob, 'signature.png');
    onRun({ ...base, signatureImageFileId: id });
  };

  const onUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    if (!f) return;
    const id = await uploadAux(f, f.name);
    setUploaded({ id, url: URL.createObjectURL(f) });
  };

  const canRun =
    (mode === 'draw' && drawn) || (mode === 'type' && typed.trim()) || (mode === 'upload' && uploaded);

  if (error) {
    return <p className="rounded-xl border border-destructive/30 bg-destructive/[0.06] p-4 text-sm text-destructive">{error}</p>;
  }

  return (
    <div className="space-y-5">
      {/* Mode tabs */}
      <div className="flex gap-2">
        <ModeTab active={mode === 'draw'} onClick={() => setMode('draw')} icon={<Pen className="size-4" />}>Draw</ModeTab>
        <ModeTab active={mode === 'type'} onClick={() => setMode('type')} icon={<Type className="size-4" />}>Type</ModeTab>
        <ModeTab active={mode === 'upload'} onClick={() => setMode('upload')} icon={<Upload className="size-4" />}>Upload</ModeTab>
      </div>

      {mode === 'draw' && (
        <div className="space-y-2">
          <div className="relative rounded-xl border-2 border-dashed border-border bg-card">
            <canvas
              ref={padRef}
              width={520}
              height={180}
              className="h-[180px] w-full touch-none rounded-xl"
              onPointerDown={startDraw}
              onPointerMove={moveDraw}
              onPointerUp={() => (drawing.current = false)}
            />
            {!drawn && (
              <span className="pointer-events-none absolute inset-0 flex items-center justify-center text-sm text-muted-foreground">
                Draw your signature here
              </span>
            )}
          </div>
          <Button variant="ghost" size="sm" onClick={clearPad}>
            <Eraser className="size-4" />
            Clear
          </Button>
        </div>
      )}

      {mode === 'type' && (
        <Input
          value={typed}
          onChange={(e) => setTyped(e.target.value)}
          placeholder="Type your name"
          className="text-lg"
          style={{ fontFamily: 'cursive' }}
        />
      )}

      {mode === 'upload' && (
        <div>
          <label className="flex cursor-pointer flex-col items-center gap-2 rounded-xl border-2 border-dashed border-border p-6 text-center hover:border-primary/50">
            <Upload className="size-6 text-muted-foreground" />
            <span className="text-sm text-muted-foreground">
              {uploaded ? 'Signature uploaded — choose another' : 'Upload a signature image (PNG works best)'}
            </span>
            <input type="file" accept="image/png,image/jpeg" className="hidden" onChange={onUpload} />
          </label>
          {uploaded && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={uploaded.url} alt="signature" className="mt-3 max-h-20 rounded border border-border bg-white p-2" />
          )}
        </div>
      )}

      {/* Placement */}
      <div>
        <p className="mb-2 text-sm font-medium">Click where to place the signature</p>
        {page ? (
          <div className="flex justify-center overflow-auto rounded-xl border border-border bg-secondary/40 p-4">
            <div className="relative cursor-crosshair shadow-soft" onClick={placeOnClick}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={page.dataUrl} alt={`Page ${pageIndex + 1}`} className="block rounded" style={{ maxHeight: 360 }} />
              <div
                className="pointer-events-none absolute rounded border-2 border-dashed border-primary bg-primary/15"
                style={{
                  left: `${placement.x}%`,
                  bottom: `${placement.y}%`,
                  width: `${placement.width}%`,
                  height: '8%',
                }}
              />
            </div>
          </div>
        ) : (
          <div className="h-40 animate-pulse rounded-xl bg-secondary" />
        )}
      </div>

      <div className="flex items-center gap-3">
        <span className="text-sm text-muted-foreground">Size</span>
        <input
          type="range"
          min={10}
          max={60}
          value={placement.width}
          onChange={(e) => setPlacement((p) => ({ ...p, width: Number(e.target.value) }))}
          className="flex-1 accent-[hsl(var(--primary))]"
        />
        <span className="w-10 text-sm tabular-nums">{placement.width}%</span>
      </div>

      {pages.length > 1 && (
        <div className="flex items-center justify-center gap-3">
          <Button variant="outline" size="sm" disabled={pageIndex <= 0} onClick={() => setPageIndex((p) => p - 1)}>
            Prev
          </Button>
          <span className="text-sm tabular-nums">Page {pageIndex + 1} / {pages.length}</span>
          <Button variant="outline" size="sm" disabled={pageIndex >= pages.length - 1} onClick={() => setPageIndex((p) => p + 1)}>
            Next
          </Button>
        </div>
      )}

      <Button size="lg" className="w-full" disabled={busy || !canRun} onClick={run}>
        <Play />
        Sign PDF
      </Button>
    </div>
  );
}

function ModeTab({ active, onClick, icon, children }: { active: boolean; onClick: () => void; icon: React.ReactNode; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        'flex flex-1 items-center justify-center gap-1.5 rounded-lg border py-2 text-sm font-medium transition-colors',
        active ? 'border-primary bg-primary text-primary-foreground' : 'border-border text-muted-foreground hover:bg-secondary',
      )}
    >
      {icon}
      {children}
    </button>
  );
}

function clamp(n: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, n));
}
