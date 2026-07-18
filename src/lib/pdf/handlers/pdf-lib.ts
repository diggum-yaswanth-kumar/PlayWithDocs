import fs from 'node:fs/promises';
import path from 'node:path';

import {
  degrees,
  PDFDocument,
  StandardFonts,
  rgb,
  type PDFFont,
  type PDFImage,
} from 'pdf-lib';
import sharp from 'sharp';

import { attachHandler, type ToolRunContext } from '@/lib/tools/registry';
import { hexToRgb, parsePageRange } from '@/lib/pdf/pages';
import { zipFiles } from '@/lib/pdf/zip';
import { splitExtension } from '@/lib/utils';

/**
 * Pure-JS tool handlers (pdf-lib + sharp). These run everywhere — no external
 * binaries — so they are always available, on Windows dev boxes included.
 */

async function loadPdf(filePath: string) {
  const bytes = await fs.readFile(filePath);
  return PDFDocument.load(bytes, { ignoreEncryption: true, updateMetadata: false });
}

function baseName(name: string): string {
  return splitExtension(name)[0];
}

async function writePdf(ctx: ToolRunContext, doc: PDFDocument, name: string) {
  const out = path.join(ctx.workDir, name);
  await fs.writeFile(out, await doc.save());
  return out;
}

function checkCancelled(ctx: ToolRunContext) {
  if (ctx.signal.aborted) throw new Error('Cancelled');
}

// ---------------------------------------------------------------------------
// merge
// ---------------------------------------------------------------------------

attachHandler('merge', async (ctx) => {
  const merged = await PDFDocument.create();
  let totalPages = 0;

  for (const [i, input] of ctx.inputPaths.entries()) {
    checkCancelled(ctx);
    await ctx.report(
      Math.round((i / ctx.inputPaths.length) * 90),
      `Merging ${ctx.inputNames[i]}`,
    );
    const src = await loadPdf(input);
    const copied = await merged.copyPages(src, src.getPageIndices());
    for (const page of copied) merged.addPage(page);
    totalPages += copied.length;
  }

  await ctx.report(95, 'Writing merged PDF');
  const name = 'merged.pdf';
  const out = await writePdf(ctx, merged, name);

  return {
    outputs: [{ path: out, name, mime: 'application/pdf' }],
    summary: `Merged ${ctx.inputPaths.length} PDFs into one document of ${totalPages} pages`,
  };
});

// ---------------------------------------------------------------------------
// split
// ---------------------------------------------------------------------------

attachHandler<{ mode: 'ranges' | 'every' | 'single-pages'; ranges?: string; everyN?: number }>(
  'split',
  async (ctx, params) => {
    const src = await loadPdf(ctx.inputPaths[0]!);
    const pageCount = src.getPageCount();
    const stem = baseName(ctx.inputNames[0]!);

    // Build the chunks of page indices that each become one output PDF.
    let chunks: number[][];
    if (params.mode === 'single-pages') {
      chunks = Array.from({ length: pageCount }, (_, i) => [i]);
    } else if (params.mode === 'every') {
      const size = params.everyN!;
      chunks = [];
      for (let i = 0; i < pageCount; i += size) {
        chunks.push(
          Array.from({ length: Math.min(size, pageCount - i) }, (_, k) => i + k),
        );
      }
    } else {
      chunks = params.ranges!.split(',').map((range) => parsePageRange(range.trim(), pageCount));
    }

    const files: { path: string; name: string }[] = [];
    for (const [i, indices] of chunks.entries()) {
      checkCancelled(ctx);
      await ctx.report(Math.round((i / chunks.length) * 90), `Writing part ${i + 1} of ${chunks.length}`);

      const doc = await PDFDocument.create();
      const copied = await doc.copyPages(src, indices);
      for (const page of copied) doc.addPage(page);

      const label =
        indices.length === 1
          ? `${indices[0]! + 1}`
          : `${indices[0]! + 1}-${indices[indices.length - 1]! + 1}`;
      const name = `${stem}-${label}.pdf`;
      files.push({ path: await writePdf(ctx, doc, name), name });
    }

    // A single chunk needs no zip — hand back the PDF directly.
    if (files.length === 1) {
      return {
        outputs: [{ path: files[0]!.path, name: files[0]!.name, mime: 'application/pdf' }],
        summary: `Split into 1 PDF (${pageCount} pages in)`,
      };
    }

    await ctx.report(95, 'Zipping parts');
    const zipName = `${stem}-split.zip`;
    const zipPath = await zipFiles(ctx.workDir, zipName, files);
    return {
      outputs: [{ path: zipPath, name: zipName, mime: 'application/zip' }],
      summary: `Split ${pageCount} pages into ${files.length} PDFs`,
    };
  },
);

// ---------------------------------------------------------------------------
// rotate
// ---------------------------------------------------------------------------

attachHandler<{ angle: 90 | 180 | 270; pages: string }>('rotate', async (ctx, params) => {
  const doc = await loadPdf(ctx.inputPaths[0]!);
  const indices = parsePageRange(params.pages, doc.getPageCount());

  for (const index of indices) {
    const page = doc.getPage(index);
    // Preserve any rotation already baked into the page.
    const current = page.getRotation().angle;
    page.setRotation(degrees((current + params.angle) % 360));
  }

  await ctx.report(90, 'Writing PDF');
  const name = `${baseName(ctx.inputNames[0]!)}-rotated.pdf`;
  return {
    outputs: [{ path: await writePdf(ctx, doc, name), name, mime: 'application/pdf' }],
    summary: `Rotated ${indices.length} page${indices.length === 1 ? '' : 's'} by ${params.angle}°`,
  };
});

// ---------------------------------------------------------------------------
// delete-pages
// ---------------------------------------------------------------------------

attachHandler<{ pages: string }>('delete-pages', async (ctx, params) => {
  const doc = await loadPdf(ctx.inputPaths[0]!);
  const pageCount = doc.getPageCount();
  const toDelete = parsePageRange(params.pages, pageCount);

  if (toDelete.length >= pageCount) {
    throw new Error('That would delete every page. Keep at least one.');
  }

  // Remove from the end so earlier indices stay valid.
  for (const index of [...toDelete].sort((a, b) => b - a)) {
    doc.removePage(index);
  }

  await ctx.report(90, 'Writing PDF');
  const name = `${baseName(ctx.inputNames[0]!)}-edited.pdf`;
  return {
    outputs: [{ path: await writePdf(ctx, doc, name), name, mime: 'application/pdf' }],
    summary: `Deleted ${toDelete.length} page${toDelete.length === 1 ? '' : 's'}; ${pageCount - toDelete.length} remain`,
  };
});

// ---------------------------------------------------------------------------
// extract-pages
// ---------------------------------------------------------------------------

attachHandler<{ pages: string; separateFiles: boolean }>(
  'extract-pages',
  async (ctx, params) => {
    const src = await loadPdf(ctx.inputPaths[0]!);
    const indices = parsePageRange(params.pages, src.getPageCount());
    const stem = baseName(ctx.inputNames[0]!);

    if (!params.separateFiles) {
      const doc = await PDFDocument.create();
      const copied = await doc.copyPages(src, indices);
      for (const page of copied) doc.addPage(page);

      await ctx.report(90, 'Writing PDF');
      const name = `${stem}-extracted.pdf`;
      return {
        outputs: [{ path: await writePdf(ctx, doc, name), name, mime: 'application/pdf' }],
        summary: `Extracted ${indices.length} page${indices.length === 1 ? '' : 's'}`,
      };
    }

    const files: { path: string; name: string }[] = [];
    for (const [i, index] of indices.entries()) {
      checkCancelled(ctx);
      await ctx.report(Math.round((i / indices.length) * 90), `Extracting page ${index + 1}`);
      const doc = await PDFDocument.create();
      const [page] = await doc.copyPages(src, [index]);
      doc.addPage(page!);
      const name = `${stem}-page-${index + 1}.pdf`;
      files.push({ path: await writePdf(ctx, doc, name), name });
    }

    await ctx.report(95, 'Zipping pages');
    const zipName = `${stem}-pages.zip`;
    return {
      outputs: [
        { path: await zipFiles(ctx.workDir, zipName, files), name: zipName, mime: 'application/zip' },
      ],
      summary: `Extracted ${indices.length} pages as separate PDFs`,
    };
  },
);

// ---------------------------------------------------------------------------
// organize-pages
// ---------------------------------------------------------------------------

attachHandler<{ order: number[]; rotations?: Record<string, 90 | 180 | 270> }>(
  'organize-pages',
  async (ctx, params) => {
    const src = await loadPdf(ctx.inputPaths[0]!);
    const pageCount = src.getPageCount();

    for (const page of params.order) {
      if (page < 1 || page > pageCount) {
        throw new Error(`Page ${page} is outside the document (1–${pageCount}).`);
      }
    }

    const doc = await PDFDocument.create();
    const copied = await doc.copyPages(src, params.order.map((p) => p - 1));
    copied.forEach((page, i) => {
      const sourcePage = params.order[i]!;
      const rotation = params.rotations?.[String(sourcePage)];
      if (rotation) {
        page.setRotation(degrees((page.getRotation().angle + rotation) % 360));
      }
      doc.addPage(page);
    });

    await ctx.report(90, 'Writing PDF');
    const name = `${baseName(ctx.inputNames[0]!)}-organized.pdf`;
    const removed = pageCount - params.order.length;
    return {
      outputs: [{ path: await writePdf(ctx, doc, name), name, mime: 'application/pdf' }],
      summary: `Reordered to ${params.order.length} pages${removed > 0 ? `, removed ${removed}` : ''}`,
    };
  },
);

// ---------------------------------------------------------------------------
// crop
// ---------------------------------------------------------------------------

attachHandler<{ top: number; right: number; bottom: number; left: number; pages: string }>(
  'crop',
  async (ctx, params) => {
    const doc = await loadPdf(ctx.inputPaths[0]!);
    const indices = parsePageRange(params.pages, doc.getPageCount());

    if (params.top + params.bottom >= 100 || params.left + params.right >= 100) {
      throw new Error('Those insets would crop the page away entirely.');
    }

    for (const index of indices) {
      const page = doc.getPage(index);
      const { width, height } = page.getSize();
      // MediaBox may not start at (0,0) — respect its origin.
      const box = page.getMediaBox();

      const left = (params.left / 100) * width;
      const right = (params.right / 100) * width;
      const top = (params.top / 100) * height;
      const bottom = (params.bottom / 100) * height;

      const cropX = box.x + left;
      const cropY = box.y + bottom;
      const cropW = width - left - right;
      const cropH = height - top - bottom;

      // Set BOTH boxes. Plenty of viewers, printers and downstream processors
      // key off MediaBox, so a CropBox-only crop looks like it did nothing.
      page.setCropBox(cropX, cropY, cropW, cropH);
      page.setMediaBox(cropX, cropY, cropW, cropH);
    }

    await ctx.report(90, 'Writing PDF');
    const name = `${baseName(ctx.inputNames[0]!)}-cropped.pdf`;
    return {
      outputs: [{ path: await writePdf(ctx, doc, name), name, mime: 'application/pdf' }],
      summary: `Cropped ${indices.length} page${indices.length === 1 ? '' : 's'}`,
    };
  },
);

// ---------------------------------------------------------------------------
// add-page-numbers
// ---------------------------------------------------------------------------

type NumberFormat = 'n' | 'n-of-total' | 'page-n' | 'page-n-of-total';

function renderPageLabel(format: NumberFormat, n: number, total: number): string {
  switch (format) {
    case 'n':
      return String(n);
    case 'n-of-total':
      return `${n} / ${total}`;
    case 'page-n':
      return `Page ${n}`;
    case 'page-n-of-total':
      return `Page ${n} of ${total}`;
  }
}

attachHandler<{
  position: string;
  format: NumberFormat;
  startAt: number;
  pages: string;
  fontSize: number;
}>('add-page-numbers', async (ctx, params) => {
  const doc = await loadPdf(ctx.inputPaths[0]!);
  const indices = parsePageRange(params.pages, doc.getPageCount());
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const margin = 28;

  indices.forEach((index, i) => {
    const page = doc.getPage(index);
    const { width, height } = page.getSize();
    // "of total" means the whole document, not the size of the selection —
    // numbering pages 3-7 of a 40-page file must not read "Page 3 of 5".
    const label = renderPageLabel(params.format, params.startAt + i, doc.getPageCount());
    const textWidth = font.widthOfTextAtSize(label, params.fontSize);

    const isTop = params.position.startsWith('top');
    const y = isTop ? height - margin - params.fontSize : margin;
    const x = params.position.endsWith('left')
      ? margin
      : params.position.endsWith('right')
        ? width - margin - textWidth
        : (width - textWidth) / 2;

    page.drawText(label, {
      x,
      y,
      size: params.fontSize,
      font,
      color: rgb(0.1, 0.1, 0.1),
    });
  });

  await ctx.report(90, 'Writing PDF');
  const name = `${baseName(ctx.inputNames[0]!)}-numbered.pdf`;
  return {
    outputs: [{ path: await writePdf(ctx, doc, name), name, mime: 'application/pdf' }],
    summary: `Numbered ${indices.length} page${indices.length === 1 ? '' : 's'}`,
  };
});

// ---------------------------------------------------------------------------
// watermark
// ---------------------------------------------------------------------------

attachHandler<{
  text?: string;
  imageFileId?: string;
  opacity: number;
  rotation: number;
  fontSize: number;
  color: string;
  layout: 'center' | 'tile';
  pages: string;
}>('watermark', async (ctx, params) => {
  const doc = await loadPdf(ctx.inputPaths[0]!);
  const indices = parsePageRange(params.pages, doc.getPageCount());

  // An image watermark arrives as a second input file (resolved by the worker).
  let image: PDFImage | undefined;
  if (params.imageFileId) {
    const imagePath = ctx.inputPaths[1];
    if (!imagePath) throw new Error('Watermark image was not provided to the job.');
    const bytes = await fs.readFile(imagePath);
    const png = await sharp(bytes).png().toBuffer();
    image = await doc.embedPng(png);
  }

  const font = await doc.embedFont(StandardFonts.HelveticaBold);
  const { r, g, b } = hexToRgb(params.color);

  for (const index of indices) {
    checkCancelled(ctx);
    const page = doc.getPage(index);
    const { width, height } = page.getSize();

    // pdf-lib rotates about the DRAW ORIGIN, not the content's centre. Naively
    // passing `x = cx - w/2` therefore swings the watermark away from the point
    // it should be centred on — visibly off with the default -45°, and enough
    // to throw tiles off the page entirely. Rotate the half-extent vector
    // ourselves and offset the origin by it.
    const theta = (params.rotation * Math.PI) / 180;
    const cos = Math.cos(theta);
    const sin = Math.sin(theta);
    const originFor = (cx: number, cy: number, w: number, h: number) => ({
      x: cx - (w / 2) * cos + (h / 2) * sin,
      y: cy - (w / 2) * sin - (h / 2) * cos,
    });

    const draw = (cx: number, cy: number) => {
      if (image) {
        const w = width * 0.4;
        const h = (image.height / image.width) * w;
        page.drawImage(image, {
          ...originFor(cx, cy, w, h),
          width: w,
          height: h,
          opacity: params.opacity,
          rotate: degrees(params.rotation),
        });
      } else {
        const text = params.text!;
        const textWidth = font.widthOfTextAtSize(text, params.fontSize);
        page.drawText(text, {
          // Text draws from its baseline, so the vertical half-extent is the
          // cap height (~0.7em), not the full font size.
          ...originFor(cx, cy, textWidth, params.fontSize * 0.7),
          size: params.fontSize,
          font,
          color: rgb(r, g, b),
          opacity: params.opacity,
          rotate: degrees(params.rotation),
        });
      }
    };

    if (params.layout === 'tile') {
      const stepX = width / 3;
      const stepY = height / 4;
      for (let row = 0; row < 4; row++) {
        for (let col = 0; col < 3; col++) {
          draw(stepX * (col + 0.5), stepY * (row + 0.5));
        }
      }
    } else {
      draw(width / 2, height / 2);
    }
  }

  await ctx.report(90, 'Writing PDF');
  const name = `${baseName(ctx.inputNames[0]!)}-watermarked.pdf`;
  return {
    outputs: [{ path: await writePdf(ctx, doc, name), name, mime: 'application/pdf' }],
    summary: `Watermarked ${indices.length} page${indices.length === 1 ? '' : 's'}`,
  };
});

// ---------------------------------------------------------------------------
// sign
// ---------------------------------------------------------------------------

attachHandler<{
  signatureImageFileId?: string;
  signatureText?: string;
  page: number | 'last';
  x: number;
  y: number;
  widthPercent: number;
}>('sign', async (ctx, params) => {
  const doc = await loadPdf(ctx.inputPaths[0]!);
  const pageCount = doc.getPageCount();

  const pageIndex = params.page === 'last' ? pageCount - 1 : params.page - 1;
  if (pageIndex < 0 || pageIndex >= pageCount) {
    throw new Error(`Page ${params.page} is outside the document (1–${pageCount}).`);
  }

  const page = doc.getPage(pageIndex);
  const { width, height } = page.getSize();
  const x = (params.x / 100) * width;
  const y = (params.y / 100) * height;
  const targetWidth = (params.widthPercent / 100) * width;

  if (params.signatureImageFileId) {
    const imagePath = ctx.inputPaths[1];
    if (!imagePath) throw new Error('Signature image was not provided to the job.');
    // Normalize to PNG so transparency survives regardless of source format.
    const png = await sharp(await fs.readFile(imagePath)).png().toBuffer();
    const image = await doc.embedPng(png);
    const h = (image.height / image.width) * targetWidth;
    page.drawImage(image, { x, y, width: targetWidth, height: h });
  } else {
    const font = await doc.embedFont(StandardFonts.HelveticaOblique);
    // Size the text so it spans roughly the requested width.
    const text = params.signatureText!;
    const baseSize = 24;
    const naturalWidth = font.widthOfTextAtSize(text, baseSize);
    const size = Math.min(72, (targetWidth / naturalWidth) * baseSize);
    page.drawText(text, { x, y, size, font, color: rgb(0.05, 0.05, 0.3) });
  }

  await ctx.report(90, 'Writing PDF');
  const name = `${baseName(ctx.inputNames[0]!)}-signed.pdf`;
  return {
    outputs: [{ path: await writePdf(ctx, doc, name), name, mime: 'application/pdf' }],
    summary: `Signed on page ${pageIndex + 1}`,
  };
});

// ---------------------------------------------------------------------------
// fill-forms
// ---------------------------------------------------------------------------

attachHandler<{ fields: Record<string, string | boolean>; flatten: boolean }>(
  'fill-forms',
  async (ctx, params) => {
    const doc = await loadPdf(ctx.inputPaths[0]!);
    const form = doc.getForm();
    const available = form.getFields().map((f) => f.getName());

    if (available.length === 0) {
      throw new Error('This PDF has no fillable form fields.');
    }

    const filled: string[] = [];
    const unknown: string[] = [];

    for (const [name, value] of Object.entries(params.fields)) {
      if (!available.includes(name)) {
        unknown.push(name);
        continue;
      }
      try {
        if (typeof value === 'boolean') {
          const box = form.getCheckBox(name);
          if (value) box.check();
          else box.uncheck();
        } else {
          // Try text first, fall back to dropdown/radio.
          try {
            form.getTextField(name).setText(value);
          } catch {
            try {
              form.getDropdown(name).select(value);
            } catch {
              form.getRadioGroup(name).select(value);
            }
          }
        }
        filled.push(name);
      } catch (error) {
        throw new Error(
          `Could not set field "${name}": ${error instanceof Error ? error.message : 'unsupported field type'}`,
        );
      }
    }

    // Only fail outright when nothing could be filled. Discarding an otherwise
    // good result because one name was mistyped loses all the user's work.
    if (unknown.length > 0 && filled.length === 0) {
      // Name a few candidates to help, but never dump the whole field list —
      // for a form filled from user data those names are themselves sensitive.
      const hint = available.slice(0, 8).join(', ');
      throw new Error(
        `No matching fields. Looked for: ${unknown.slice(0, 8).join(', ')}. ` +
          `This form has ${available.length} field${available.length === 1 ? '' : 's'}` +
          (hint ? `, including: ${hint}${available.length > 8 ? ', …' : ''}` : ''),
      );
    }

    if (params.flatten) form.flatten();

    await ctx.report(90, 'Writing PDF');
    const name = `${baseName(ctx.inputNames[0]!)}-filled.pdf`;
    const skipped =
      unknown.length > 0
        ? ` (skipped ${unknown.length} unknown field${unknown.length === 1 ? '' : 's'}: ${unknown.slice(0, 5).join(', ')})`
        : '';
    return {
      outputs: [{ path: await writePdf(ctx, doc, name), name, mime: 'application/pdf' }],
      summary: `Filled ${filled.length} field${filled.length === 1 ? '' : 's'}${params.flatten ? ' and flattened' : ''}${skipped}`,
    };
  },
);

// ---------------------------------------------------------------------------
// edit-text (live editor save target)
// ---------------------------------------------------------------------------

type EditOp =
  | { type: 'add-text'; page: number; x: number; y: number; text: string; fontSize: number; color: string; fontFamily: 'helvetica' | 'times' | 'courier' }
  | { type: 'whiteout'; page: number; x: number; y: number; width: number; height: number; color: string }
  | { type: 'add-image'; page: number; x: number; y: number; width: number; height: number; imageFileId: string }
  | { type: 'add-rect'; page: number; x: number; y: number; width: number; height: number; strokeColor: string; strokeWidth: number; fillColor?: string };

attachHandler<{ ops: EditOp[] }>('edit-text', async (ctx, params) => {
  const doc = await loadPdf(ctx.inputPaths[0]!);
  const pageCount = doc.getPageCount();

  const fontCache = new Map<string, PDFFont>();
  const fontFor = async (family: string) => {
    if (!fontCache.has(family)) {
      const std =
        family === 'times'
          ? StandardFonts.TimesRoman
          : family === 'courier'
            ? StandardFonts.Courier
            : StandardFonts.Helvetica;
      fontCache.set(family, await doc.embedFont(std));
    }
    return fontCache.get(family)!;
  };

  // Images referenced by ops arrive as extra inputs, aligned by the worker.
  const imageCache = new Map<string, PDFImage>();
  const imageIds = [...new Set(params.ops.filter((o) => o.type === 'add-image').map((o) => o.imageFileId))];
  for (const [i, id] of imageIds.entries()) {
    const imagePath = ctx.inputPaths[i + 1];
    if (!imagePath) throw new Error(`Image for edit op was not provided: ${id}`);
    const png = await sharp(await fs.readFile(imagePath)).png().toBuffer();
    imageCache.set(id, await doc.embedPng(png));
  }

  for (const [i, op] of params.ops.entries()) {
    checkCancelled(ctx);
    if (op.page < 1 || op.page > pageCount) {
      throw new Error(`Edit targets page ${op.page}, outside the document (1–${pageCount}).`);
    }
    await ctx.report(Math.round((i / params.ops.length) * 90), `Applying edit ${i + 1} of ${params.ops.length}`);
    const page = doc.getPage(op.page - 1);

    if (op.type === 'add-text') {
      const { r, g, b } = hexToRgb(op.color);
      page.drawText(op.text, {
        x: op.x,
        y: op.y,
        size: op.fontSize,
        font: await fontFor(op.fontFamily),
        color: rgb(r, g, b),
      });
    } else if (op.type === 'whiteout') {
      const { r, g, b } = hexToRgb(op.color);
      page.drawRectangle({
        x: op.x,
        y: op.y,
        width: op.width,
        height: op.height,
        color: rgb(r, g, b),
      });
    } else if (op.type === 'add-image') {
      const image = imageCache.get(op.imageFileId);
      if (!image) throw new Error(`Missing image: ${op.imageFileId}`);
      page.drawImage(image, { x: op.x, y: op.y, width: op.width, height: op.height });
    } else {
      const stroke = hexToRgb(op.strokeColor);
      const fill = op.fillColor ? hexToRgb(op.fillColor) : undefined;
      page.drawRectangle({
        x: op.x,
        y: op.y,
        width: op.width,
        height: op.height,
        borderColor: rgb(stroke.r, stroke.g, stroke.b),
        borderWidth: op.strokeWidth,
        ...(fill ? { color: rgb(fill.r, fill.g, fill.b) } : {}),
      });
    }
  }

  await ctx.report(95, 'Writing PDF');
  const name = `${baseName(ctx.inputNames[0]!)}-edited.pdf`;
  return {
    outputs: [{ path: await writePdf(ctx, doc, name), name, mime: 'application/pdf' }],
    // Whiteout paints over text; the original glyphs remain in the content
    // stream and are still selectable and copyable. Users reach for it to hide
    // sensitive data, so say plainly that it is not redaction.
    summary:
      `Applied ${params.ops.length} edit${params.ops.length === 1 ? '' : 's'}` +
      (params.ops.some((op) => op.type === 'whiteout')
        ? ' — note: whiteout covers text visually but does not remove it. Use Redact PDF to delete it permanently.'
        : ''),
  };
});

// ---------------------------------------------------------------------------
// jpg-to-pdf  /  scan-to-pdf
// ---------------------------------------------------------------------------

const PAGE_SIZES = {
  a4: [595.28, 841.89],
  letter: [612, 792],
} as const;

/**
 * Embeds a raster image, keeping JPEG data as JPEG.
 *
 * Re-encoding a photo to PNG is lossless but catastrophic for size — a 3 MB
 * JPEG becomes ~30 MB of PNG inside the PDF, so "images to PDF" produced files
 * an order of magnitude larger than they should be. PNG is only used where it
 * is actually required: WEBP/TIFF (pdf-lib cannot embed those) and any pipeline
 * that altered the pixels.
 *
 * Returns the pixel density too, so callers can size pages in real-world units
 * instead of treating pixels as PDF points.
 */
async function embedRaster(
  doc: PDFDocument,
  bytes: Buffer,
  transform?: (pipeline: sharp.Sharp) => sharp.Sharp,
): Promise<{ image: PDFImage; dpi: number }> {
  const meta = await sharp(bytes).metadata();
  const dpi = meta.density && meta.density >= 36 ? meta.density : 72;
  const upright = !meta.orientation || meta.orientation === 1;

  if (meta.format === 'jpeg' && !transform && upright) {
    // Untouched JPEG: embed the original bytes, no re-encode at all.
    return { image: await doc.embedJpg(bytes), dpi };
  }

  const base = sharp(bytes).rotate();
  const pipeline = transform ? transform(base) : base;

  if (meta.format === 'jpeg' && !meta.hasAlpha) {
    const jpg = await pipeline.jpeg({ quality: 92, mozjpeg: true }).toBuffer();
    return { image: await doc.embedJpg(jpg), dpi };
  }
  return { image: await doc.embedPng(await pipeline.png().toBuffer()), dpi };
}

attachHandler<{
  pageSize: 'auto' | 'a4' | 'letter';
  orientation: 'auto' | 'portrait' | 'landscape';
  marginPt: number;
}>('jpg-to-pdf', async (ctx, params) => {
  const doc = await PDFDocument.create();

  for (const [i, input] of ctx.inputPaths.entries()) {
    checkCancelled(ctx);
    await ctx.report(Math.round((i / ctx.inputPaths.length) * 90), `Adding ${ctx.inputNames[i]}`);

    const { image, dpi } = await embedRaster(doc, await fs.readFile(input));

    let pageWidth: number;
    let pageHeight: number;

    if (params.pageSize === 'auto') {
      // Pixels are not points. A 3000 px photo is a 10 in / 720 pt page at
      // 300 dpi — treating it as 3000 pt yields an absurd 41-inch page.
      const toPt = 72 / dpi;
      pageWidth = image.width * toPt + params.marginPt * 2;
      pageHeight = image.height * toPt + params.marginPt * 2;
    } else {
      const [w, h] = PAGE_SIZES[params.pageSize];
      const landscape =
        params.orientation === 'landscape' ||
        (params.orientation === 'auto' && image.width > image.height);
      pageWidth = landscape ? h : w;
      pageHeight = landscape ? w : h;
    }

    const page = doc.addPage([pageWidth, pageHeight]);
    const availW = pageWidth - params.marginPt * 2;
    const availH = pageHeight - params.marginPt * 2;
    const scale = Math.min(availW / image.width, availH / image.height);
    const drawW = image.width * scale;
    const drawH = image.height * scale;

    page.drawImage(image, {
      x: (pageWidth - drawW) / 2,
      y: (pageHeight - drawH) / 2,
      width: drawW,
      height: drawH,
    });
  }

  await ctx.report(95, 'Writing PDF');
  const name = 'images.pdf';
  return {
    outputs: [{ path: await writePdf(ctx, doc, name), name, mime: 'application/pdf' }],
    summary: `Converted ${ctx.inputPaths.length} image${ctx.inputPaths.length === 1 ? '' : 's'} into a ${ctx.inputPaths.length}-page PDF`,
  };
});

attachHandler<{
  enhance: 'document' | 'photo' | 'grayscale' | 'black-and-white';
  pageSize: 'a4' | 'letter';
}>('scan-to-pdf', async (ctx, params) => {
  const doc = await PDFDocument.create();
  const [w, h] = PAGE_SIZES[params.pageSize];

  for (const [i, input] of ctx.inputPaths.entries()) {
    checkCancelled(ctx);
    await ctx.report(Math.round((i / ctx.inputPaths.length) * 90), `Cleaning up ${ctx.inputNames[i]}`);

    const bytes = await fs.readFile(input);

    const enhance = (pipeline: sharp.Sharp): sharp.Sharp => {
      if (params.enhance === 'document') {
        // Normalize lighting, then lift contrast so paper reads as white.
        return pipeline.normalize().linear(1.15, -12).sharpen();
      }
      if (params.enhance === 'grayscale') return pipeline.grayscale().normalize();
      if (params.enhance === 'black-and-white') {
        // A fixed global threshold burns out one side of an unevenly-lit phone
        // photo and blacks out the other. `normalize` per-channel first, then
        // `clahe` equalises local contrast — the trick real scanner apps use —
        // so the threshold sees an evenly-lit page.
        return pipeline
          .grayscale()
          .normalize()
          .clahe({ width: 64, height: 64, maxSlope: 3 })
          .threshold(150);
      }
      return pipeline;
    };

    const { image } = await embedRaster(doc, bytes, enhance);

    const landscape = image.width > image.height;
    const pageWidth = landscape ? h : w;
    const pageHeight = landscape ? w : h;
    const page = doc.addPage([pageWidth, pageHeight]);

    const scale = Math.min(pageWidth / image.width, pageHeight / image.height);
    const drawW = image.width * scale;
    const drawH = image.height * scale;
    page.drawImage(image, {
      x: (pageWidth - drawW) / 2,
      y: (pageHeight - drawH) / 2,
      width: drawW,
      height: drawH,
    });
  }

  await ctx.report(95, 'Writing PDF');
  const name = 'scan.pdf';
  return {
    outputs: [{ path: await writePdf(ctx, doc, name), name, mime: 'application/pdf' }],
    summary: `Scanned ${ctx.inputPaths.length} image${ctx.inputPaths.length === 1 ? '' : 's'} (${params.enhance})`,
  };
});

// ---------------------------------------------------------------------------
// compare (text diff via pdf-parse)
// ---------------------------------------------------------------------------

attachHandler<{ mode: 'text' | 'visual' }>('compare', async (ctx) => {
  // Use pdfjs-dist (not pdf-parse) — it reads modern PDFs, including our own
  // pdf-lib outputs, which pdf-parse rejects as "Invalid PDF structure".
  const { extractPdfText } = await import('@/lib/pdf/extract-text');

  await ctx.report(30, 'Reading both documents');
  const [a, b] = await Promise.all([
    extractPdfText(await fs.readFile(ctx.inputPaths[0]!)),
    extractPdfText(await fs.readFile(ctx.inputPaths[1]!)),
  ]);

  await ctx.report(70, 'Diffing text');
  const wordsA = a.text.split(/\s+/).filter(Boolean);
  const wordsB = b.text.split(/\s+/).filter(Boolean);

  // Longest-common-subsequence diff at word granularity.
  const diff = diffWords(wordsA, wordsB);
  const added = diff.filter((d) => d.type === 'added').length;
  const removed = diff.filter((d) => d.type === 'removed').length;

  const report = {
    left: { name: ctx.inputNames[0], pages: a.pages.length, words: wordsA.length },
    right: { name: ctx.inputNames[1], pages: b.pages.length, words: wordsB.length },
    added,
    removed,
    identical: added === 0 && removed === 0,
    diff: diff.slice(0, 5000),
  };

  const name = 'comparison.json';
  const out = path.join(ctx.workDir, name);
  await fs.writeFile(out, JSON.stringify(report, null, 2));

  return {
    outputs: [{ path: out, name, mime: 'application/json' }],
    summary: report.identical
      ? 'The documents are textually identical'
      : `${added} word${added === 1 ? '' : 's'} added, ${removed} removed`,
  };
});

type WordDiff = { type: 'same' | 'added' | 'removed'; text: string };

function diffWords(a: string[], b: string[]): WordDiff[] {
  const n = a.length;
  const m = b.length;

  // Guard: full LCS is O(n*m); bail out to a coarse diff on very large inputs.
  if (n * m > 4_000_000) {
    return [
      { type: 'removed', text: `${n} words` },
      { type: 'added', text: `${m} words` },
    ];
  }

  const lcs: number[][] = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      lcs[i]![j] = a[i] === b[j] ? lcs[i + 1]![j + 1]! + 1 : Math.max(lcs[i + 1]![j]!, lcs[i]![j + 1]!);
    }
  }

  const result: WordDiff[] = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) {
      result.push({ type: 'same', text: a[i]! });
      i++;
      j++;
    } else if (lcs[i + 1]![j]! >= lcs[i]![j + 1]!) {
      result.push({ type: 'removed', text: a[i]! });
      i++;
    } else {
      result.push({ type: 'added', text: b[j]! });
      j++;
    }
  }
  while (i < n) result.push({ type: 'removed', text: a[i++]! });
  while (j < m) result.push({ type: 'added', text: b[j++]! });
  return result;
}

export const PDF_LIB_HANDLERS_LOADED = true;
