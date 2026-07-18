'use client';

import * as React from 'react';

import { loadPdfDocument, type PDFDocumentProxy } from '@/lib/pdf/pdfjs-client';

export interface PageThumb {
  pageNumber: number;
  dataUrl: string;
  width: number;
  height: number;
}

/**
 * Loads a PDF (by file id) in the browser and rasterizes each page to a small
 * thumbnail data URL. Used by the visual editors (organize, redact, sign, edit).
 */
export function usePdfPages(fileId: string | null, thumbScale = 0.4) {
  const [pages, setPages] = React.useState<PageThumb[]>([]);
  const [doc, setDoc] = React.useState<PDFDocumentProxy | null>(null);
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (!fileId) return;
    let cancelled = false;
    setLoading(true);
    setError(null);
    setPages([]);

    (async () => {
      try {
        const res = await fetch(`/api/download/${fileId}`);
        if (!res.ok) throw new Error('Could not load the PDF.');
        const buffer = await res.arrayBuffer();
        const document = await loadPdfDocument(buffer);
        if (cancelled) return;
        setDoc(document);

        const thumbs: PageThumb[] = [];
        for (let n = 1; n <= document.numPages; n++) {
          if (cancelled) return;
          const page = await document.getPage(n);
          const viewport = page.getViewport({ scale: thumbScale });
          const canvas = document_createCanvas(viewport.width, viewport.height);
          const ctx = canvas.getContext('2d')!;
          await page.render({ canvasContext: ctx, viewport }).promise;
          thumbs.push({
            pageNumber: n,
            dataUrl: canvas.toDataURL('image/jpeg', 0.7),
            width: viewport.width,
            height: viewport.height,
          });
          // Publish incrementally so the grid fills in as it renders.
          if (!cancelled) setPages([...thumbs]);
        }
      } catch (e) {
        if (!cancelled) setError(e instanceof Error ? e.message : 'Failed to render the PDF.');
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [fileId, thumbScale]);

  return { pages, doc, loading, error };
}

function document_createCanvas(width: number, height: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.floor(width));
  canvas.height = Math.max(1, Math.floor(height));
  return canvas;
}
