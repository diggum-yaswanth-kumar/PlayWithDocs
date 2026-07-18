/**
 * Server-side PDF text extraction via pdfjs-dist's legacy build.
 *
 * NOTE: no `import 'server-only'` here — this module is imported by the
 * standalone worker (plain Node via tsx), where the `server-only` guard has no
 * React-Server-Components condition set and would throw on import. It is only
 * ever imported from server/worker code paths regardless.
 *
 * We deliberately do NOT use pdf-parse: its bundled pdf.js is years old and
 * throws "Invalid PDF structure" on modern documents — including PDFs produced
 * by pdf-lib (i.e. this app's own tool outputs).
 */

/** A reconstructed line of text with the geometry needed to rebuild layout. */
export interface TextLine {
  text: string;
  /** Left edge, in PDF points. */
  x: number;
  /** Baseline Y, in PDF points (origin bottom-left). */
  y: number;
  /** Dominant font size on the line, in points. */
  fontSize: number;
  /** True when most of the line's glyphs come from a bold font. */
  bold: boolean;
  /** The line split into runs of consistent styling, so "**Label:** value"
   *  survives instead of the whole line inheriting one bold flag. */
  runs: { text: string; bold: boolean }[];
  /** Cell texts split on wide horizontal gaps — a table-column guess. */
  cells: string[];
}

export interface PageLayout {
  width: number;
  height: number;
  lines: TextLine[];
}

interface RawItem {
  str: string;
  x: number;
  y: number;
  fontSize: number;
  width: number;
  bold: boolean;
}

async function loadDoc(data: Buffer | Uint8Array) {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  // pdfjs rejects a Node Buffer outright ("provide a Uint8Array, not Buffer") —
  // and a Buffer IS a Uint8Array subclass, so an instanceof check is not enough.
  const bytes = new Uint8Array(data.byteLength);
  bytes.set(data);
  return pdfjs.getDocument({
    data: bytes,
    useSystemFonts: true,
    isEvalSupported: false,
    useWorkerFetch: false,
  }).promise;
}

/**
 * Reconstructs page layout: groups glyph runs into lines by their baseline,
 * orders them top-to-bottom / left-to-right, and preserves font size + bold so
 * a converter can rebuild headings and columns instead of emitting a text blob.
 */
export async function extractPdfLayout(data: Buffer | Uint8Array): Promise<PageLayout[]> {
  const doc = await loadDoc(data);
  const pages: PageLayout[] = [];

  for (let n = 1; n <= doc.numPages; n++) {
    const page = await doc.getPage(n);
    const viewport = page.getViewport({ scale: 1 });

    // getTextContent() only exposes an opaque font id ("g_d0_f1") and a useless
    // fontFamily ("sans-serif"). The REAL PostScript name ("Helvetica-Bold")
    // lives in commonObjs, which is only populated once the operator list is
    // built — so do that first. It needs no canvas, just costs a parse.
    await page.getOperatorList().catch(() => undefined);
    const content = await page.getTextContent();

    const boldCache = new Map<string, boolean>();
    const isBoldFont = (fontId: string): boolean => {
      if (boldCache.has(fontId)) return boldCache.get(fontId)!;
      let bold = false;
      try {
        if (page.commonObjs.has(fontId)) {
          const font = page.commonObjs.get(fontId) as
            | { name?: string; bold?: boolean; black?: boolean }
            | undefined;
          bold =
            font?.bold === true ||
            font?.black === true ||
            /bold|black|heavy|semib/i.test(font?.name ?? '');
        }
      } catch {
        bold = false; // font not resolved — fall back to "not bold"
      }
      boldCache.set(fontId, bold);
      return bold;
    };

    const items: RawItem[] = [];
    for (const item of content.items) {
      if (!('str' in item) || !item.str) continue;
      const t = item.transform as number[];
      // transform = [a,b,c,d,e,f]; e,f are x,y. Font size ≈ |d| (vertical scale).
      const fontSize = Math.abs(t[3]!) || Math.abs(t[0]!) || 10;
      items.push({
        str: item.str,
        x: t[4]!,
        y: t[5]!,
        fontSize,
        width: item.width ?? 0,
        bold: isBoldFont(String(item.fontName ?? '')),
      });
    }

    pages.push({
      width: viewport.width,
      height: viewport.height,
      lines: buildLines(items),
    });
  }

  await doc.destroy();
  return pages;
}

/** Groups glyph runs sharing a baseline into ordered lines. */
function buildLines(items: RawItem[]): TextLine[] {
  if (items.length === 0) return [];

  // Bucket by baseline Y — same line if within half the glyph height.
  const buckets: RawItem[][] = [];
  const sorted = [...items].sort((a, b) => b.y - a.y || a.x - b.x);

  for (const item of sorted) {
    const tolerance = Math.max(2, item.fontSize * 0.5);
    const bucket = buckets.find((b) => Math.abs(b[0]!.y - item.y) <= tolerance);
    if (bucket) bucket.push(item);
    else buckets.push([item]);
  }

  const lines: TextLine[] = [];
  for (const bucket of buckets) {
    bucket.sort((a, b) => a.x - b.x);

    // Join runs, inserting a space when there is a visible gap, and splitting
    // into "cells" when the gap is wide enough to look like a column break.
    let text = '';
    const cells: string[] = [];
    let cell = '';
    const runs: { text: string; bold: boolean }[] = [];

    bucket.forEach((item, i) => {
      const prev = bucket[i - 1];
      let gap = 0;
      if (prev) gap = item.x - (prev.x + prev.width);

      const space = gap > item.fontSize * 0.18 ? ' ' : '';
      // A gap wider than ~1.5 characters reads as a column boundary.
      const isColumnBreak = prev != null && gap > item.fontSize * 1.5;

      if (isColumnBreak) {
        if (cell.trim()) cells.push(cell.trim());
        cell = item.str;
      } else {
        cell += space + item.str;
      }
      text += space + item.str;

      // Merge into the previous run while the bold state is unchanged.
      const last = runs[runs.length - 1];
      if (last && last.bold === item.bold) last.text += space + item.str;
      else runs.push({ text: space + item.str, bold: item.bold });
    });
    if (cell.trim()) cells.push(cell.trim());

    const cleaned = text.replace(/\s+/g, ' ').trim();
    if (!cleaned) continue;

    const boldCount = bucket.filter((b) => b.bold).length;
    lines.push({
      text: cleaned,
      x: bucket[0]!.x,
      y: bucket[0]!.y,
      fontSize: median(bucket.map((b) => b.fontSize)),
      bold: boldCount > bucket.length / 2,
      runs: runs.filter((r) => r.text.trim()).map((r) => ({ ...r, text: r.text.replace(/\s+/g, ' ') })),
      cells: cells.length > 1 ? cells : [cleaned],
    });
  }

  return lines;
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)] ?? 10;
}

/**
 * Plain text per page (layout-aware: real line breaks, blank line between
 * visually separated blocks). Used for compare and for feeding the AI.
 */
export async function extractPdfText(
  data: Buffer | Uint8Array,
): Promise<{ text: string; pages: string[] }> {
  const layout = await extractPdfLayout(data);

  const pages = layout.map((page) => {
    const out: string[] = [];
    page.lines.forEach((line, i) => {
      const prev = page.lines[i - 1];
      if (prev) {
        // A vertical gap much larger than the line height means a new block.
        const gap = prev.y - line.y;
        if (gap > line.fontSize * 1.8) out.push('');
      }
      out.push(line.text);
    });
    return out.join('\n').trim();
  });

  return { text: pages.join('\n\n'), pages };
}
