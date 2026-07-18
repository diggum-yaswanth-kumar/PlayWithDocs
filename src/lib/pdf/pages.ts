/** Page-range parsing shared by every page-aware tool. */

/**
 * Expands "all" | "3" | "1-3,7,12-14" into 0-based page indices.
 * Throws on out-of-range input so a bad range fails the job loudly rather
 * than silently doing nothing.
 */
export function parsePageRange(spec: string, pageCount: number): number[] {
  const trimmed = spec.trim().toLowerCase();
  if (trimmed === 'all') {
    return Array.from({ length: pageCount }, (_, i) => i);
  }

  const indices = new Set<number>();
  for (const part of trimmed.split(',')) {
    const chunk = part.trim();
    if (!chunk) continue;

    const dash = chunk.indexOf('-');
    if (dash > 0) {
      const start = Number(chunk.slice(0, dash));
      const end = Number(chunk.slice(dash + 1));
      if (!Number.isInteger(start) || !Number.isInteger(end)) {
        throw new Error(`Invalid page range: "${chunk}"`);
      }
      const [lo, hi] = start <= end ? [start, end] : [end, start];
      if (lo < 1 || hi > pageCount) {
        throw new Error(
          `Range "${chunk}" is outside the document (1–${pageCount}).`,
        );
      }
      for (let p = lo; p <= hi; p++) indices.add(p - 1);
    } else {
      const page = Number(chunk);
      if (!Number.isInteger(page)) throw new Error(`Invalid page: "${chunk}"`);
      if (page < 1 || page > pageCount) {
        throw new Error(`Page ${page} is outside the document (1–${pageCount}).`);
      }
      indices.add(page - 1);
    }
  }

  if (indices.size === 0) throw new Error('No pages selected.');
  return [...indices].sort((a, b) => a - b);
}

/** #rrggbb -> {r,g,b} in 0..1, for pdf-lib's rgb(). */
export function hexToRgb(hex: string): { r: number; g: number; b: number } {
  const clean = hex.replace('#', '');
  return {
    r: parseInt(clean.slice(0, 2), 16) / 255,
    g: parseInt(clean.slice(2, 4), 16) / 255,
    b: parseInt(clean.slice(4, 6), 16) / 255,
  };
}
