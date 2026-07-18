'use client';

import * as pdfjs from 'pdfjs-dist';
import type { PDFDocumentProxy } from 'pdfjs-dist';

/**
 * Browser-side PDF.js setup. The worker is served from /public (copied at
 * build time) so nothing is fetched from a CDN — matching the "no external
 * requests" rule that also governs Artifacts and CSP.
 */
if (typeof window !== 'undefined') {
  pdfjs.GlobalWorkerOptions.workerSrc = '/pdf.worker.min.mjs';
}

export async function loadPdfDocument(data: ArrayBuffer): Promise<PDFDocumentProxy> {
  return pdfjs.getDocument({ data }).promise;
}

/** Renders a page to a canvas at the given scale, returning its CSS size. */
export async function renderPageToCanvas(
  doc: PDFDocumentProxy,
  pageNumber: number,
  canvas: HTMLCanvasElement,
  scale: number,
): Promise<{ width: number; height: number; viewportWidth: number; viewportHeight: number }> {
  const page = await doc.getPage(pageNumber);
  const viewport = page.getViewport({ scale });

  // Render crisply on high-DPI screens without blowing up the CSS box.
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Canvas 2D context unavailable.');

  canvas.width = Math.floor(viewport.width * dpr);
  canvas.height = Math.floor(viewport.height * dpr);
  canvas.style.width = `${Math.floor(viewport.width)}px`;
  canvas.style.height = `${Math.floor(viewport.height)}px`;
  context.setTransform(dpr, 0, 0, dpr, 0, 0);

  await page.render({ canvasContext: context, viewport }).promise;

  // Unscaled dimensions in PDF points — needed to map screen → PDF coordinates.
  const base = page.getViewport({ scale: 1 });
  return {
    width: viewport.width,
    height: viewport.height,
    viewportWidth: base.width,
    viewportHeight: base.height,
  };
}

export type { PDFDocumentProxy };
