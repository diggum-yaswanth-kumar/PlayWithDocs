import fs from 'node:fs/promises';
import path from 'node:path';

import { attachHandler, type ToolRunContext } from '@/lib/tools/registry';
import { extractPdfLayout, type PageLayout, type TextLine } from '@/lib/pdf/extract-text';
import { formatBytes, splitExtension } from '@/lib/utils';

/**
 * PDF → Word / Excel, reconstructed from pdfjs layout data (NOT LibreOffice).
 *
 * LibreOffice imports a PDF as vector graphics (Draw), and Draw → Writer/Calc
 * is not a valid conversion path — it produces no output or crashes soffice.
 * Instead we rebuild the document from glyph positions: lines are grouped by
 * baseline, font size drives heading levels, bold is carried through, and wide
 * horizontal gaps become table columns. Pure JS, so it also works with no
 * external binaries installed.
 */

function baseName(name: string): string {
  return splitExtension(name)[0];
}

const DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

/** The most common font size on the page — i.e. body text. */
function bodySize(pages: PageLayout[]): number {
  const counts = new Map<number, number>();
  for (const page of pages) {
    for (const line of page.lines) {
      const key = Math.round(line.fontSize);
      counts.set(key, (counts.get(key) ?? 0) + line.text.length);
    }
  }
  let best = 11;
  let top = 0;
  for (const [size, weight] of counts) {
    if (weight > top) {
      top = weight;
      best = size;
    }
  }
  return best;
}

/** A paragraph rebuilt from one or more wrapped PDF lines. */
interface Block {
  text: string;
  runs: { text: string; bold: boolean }[];
  fontSize: number;
  bold: boolean;
  x: number;
  /** Baseline Y of the block's first line, in PDF points (origin bottom-left). */
  y: number;
  /** Vertical gap above the block's first line, in points. */
  gapBefore: number;
  /** True when the block is a bullet / numbered list item. */
  listItem: boolean;
  /** Column cells, when the source line looked tabular. */
  cells: string[];
}

const BULLET = /^\s*[•·▪◦‣∙*•▪◦-]\s+/;
const NUMBERED = /^\s*(\d{1,2}|[a-z]|[ivx]{1,4})[.)]\s+/i;

/** Right edge of a line, estimated from glyph count (pdfjs gives no line width). */
function rightEdge(line: TextLine): number {
  return line.x + line.text.length * line.fontSize * 0.5;
}

/**
 * Reassembles visually-wrapped lines into real paragraphs.
 *
 * A PDF has no concept of a paragraph — it stores the *rendered* lines, so
 * "…strong foundation in SQL, Python, and data" / "analytics." are two separate
 * lines. Emitting one Word paragraph per PDF line freezes those breaks: the text
 * stops reflowing when the user edits or changes the page width, which is the
 * entire reason to convert to Word. So we merge a line into the previous one
 * only when the evidence says it is a continuation rather than a new thought.
 */
function groupBlocks(page: PageLayout, body: number): Block[] {
  const blocks: Block[] = [];
  // The text column's right margin: the furthest any body line reaches. Lines
  // that stop well short of it ended deliberately (they are not wraps).
  const margin = Math.max(
    ...page.lines.filter((l) => l.fontSize <= body * 1.2).map(rightEdge),
    page.width * 0.5,
  );

  page.lines.forEach((line, i) => {
    const prev = page.lines[i - 1];
    const last = blocks[blocks.length - 1];
    const gap = prev ? prev.y - line.y : 0;
    const listItem = BULLET.test(line.text) || NUMBERED.test(line.text);

    const continuation =
      last != null &&
      prev != null &&
      // Same type size — a size change always starts something new.
      Math.abs(prev.fontSize - line.fontSize) < 0.6 &&
      // Body text only: headings are never merged into a paragraph.
      line.fontSize <= body * 1.2 &&
      // Consecutive leading, not a blank-line break between blocks.
      gap > 0 &&
      gap < line.fontSize * 1.6 &&
      // The previous line ran to the margin, i.e. it wrapped rather than ended.
      rightEdge(prev) > margin - line.fontSize * 2.5 &&
      // A trailing colon ends a line on purpose ("Tech Stack:").
      !/[:;]$/.test(prev.text) &&
      // Shares the block's left edge — an indented line is a new element.
      Math.abs(line.x - last.x) < line.fontSize * 0.8 &&
      // Bullets and "1." items always start their own block.
      !listItem &&
      // Tabular lines are rows, never prose to be reflowed.
      line.cells.length <= 1 &&
      last.cells.length <= 1 &&
      // A single-line block that is entirely bold reads as a sub-heading.
      !(last.bold && last.runs.length === 1);

    if (continuation && last) {
      // A hyphen at a wrap point is a syllable break — rejoin the word.
      const hyphenated = /[a-z]-$/.test(last.text);
      const joiner = hyphenated ? '' : ' ';
      if (hyphenated) last.text = last.text.slice(0, -1);
      last.text += joiner + line.text;
      last.cells = [last.text];

      for (const run of line.runs) {
        const tail = last.runs[last.runs.length - 1];
        if (tail && tail.bold === run.bold) {
          if (hyphenated) tail.text = tail.text.replace(/-$/, '');
          tail.text += (tail.text.endsWith(' ') || hyphenated ? '' : joiner) + run.text.trim();
        } else {
          last.runs.push({ text: run.text.trim(), bold: run.bold });
        }
      }
      return;
    }

    blocks.push({
      text: line.text,
      runs: (line.runs.length ? line.runs : [{ text: line.text, bold: line.bold }]).map((r) => ({
        text: r.text,
        bold: r.bold,
      })),
      fontSize: line.fontSize,
      bold: line.bold,
      x: line.x,
      y: line.y,
      gapBefore: gap,
      listItem,
      cells: line.cells,
    });
  });

  return blocks;
}

// ---------------------------------------------------------------------------
// PDF → Word
// ---------------------------------------------------------------------------

attachHandler('pdf-to-word', async (ctx: ToolRunContext) => {
  const { Document, Packer, Paragraph, TextRun, PageBreak, HeadingLevel, AlignmentType } =
    await import('docx');

  await ctx.report(30, 'Reading page layout');
  const pages = await extractPdfLayout(await fs.readFile(ctx.inputPaths[0]!));

  if (pages.every((p) => p.lines.length === 0)) {
    throw new Error(
      'No selectable text found — this looks like a scanned PDF. Run OCR first, then convert to Word.',
    );
  }

  await ctx.report(65, 'Rebuilding document');
  const body = bodySize(pages);
  const children: object[] = [];

  pages.forEach((page, pageIndex) => {
    for (const block of groupBlocks(page, body)) {
      const ratio = block.fontSize / body;
      const heading =
        ratio >= 1.5
          ? HeadingLevel.HEADING_1
          : ratio >= 1.25
            ? HeadingLevel.HEADING_2
            : block.bold && ratio >= 1.05
              ? HeadingLevel.HEADING_3
              : undefined;

      // Centre lines that sit roughly mid-page (titles, headers).
      const centre =
        block.x > page.width * 0.28 &&
        block.x + block.text.length * block.fontSize * 0.5 < page.width * 0.78;

      // Strip the PDF's literal bullet glyph — Word draws its own.
      const bulleted = block.listItem && BULLET.test(block.text);
      const runs = block.runs.map((r, i) => ({
        ...r,
        text: i === 0 && bulleted ? r.text.replace(BULLET, '') : r.text,
      }));

      children.push(
        new Paragraph({
          heading,
          alignment: heading && centre ? AlignmentType.CENTER : undefined,
          bullet: bulleted ? { level: 0 } : undefined,
          // Real paragraph spacing beats emitting empty paragraphs: it survives
          // editing and doesn't leave stray blank lines when text reflows.
          spacing: {
            before: block.gapBefore > block.fontSize * 1.8 ? 160 : 0,
            after: heading ? 80 : 120,
            line: 276,
          },
          // One run per styling change, so "**Languages:** Python, SQL" keeps
          // its bold label instead of the whole line going bold.
          children: runs
            .filter((r) => r.text.trim())
            .map(
              (run, r) =>
                new TextRun({
                  text: r === 0 ? run.text.trimStart() : run.text,
                  bold: run.bold || undefined,
                  // docx sizes are half-points.
                  size: heading ? undefined : Math.round(block.fontSize * 2),
                }),
            ),
        }),
      );
    }

    if (pageIndex < pages.length - 1) {
      children.push(new Paragraph({ children: [new PageBreak()] }));
    }
  });

  const doc = new Document({
    creator: 'PlayWithDocs',
    sections: [{ children: children as never[] }],
  });
  const buffer = await Packer.toBuffer(doc);

  const name = `${baseName(ctx.inputNames[0]!)}.docx`;
  const out = path.join(ctx.workDir, name);
  await fs.writeFile(out, buffer);

  const lineCount = pages.reduce((n, p) => n + p.lines.length, 0);
  await ctx.report(95, 'Finishing');
  return {
    outputs: [{ path: out, name, mime: DOCX }],
    summary: `Converted ${pages.length} page${pages.length === 1 ? '' : 's'} (${lineCount} lines) to editable Word — ${formatBytes(buffer.length)}`,
  };
});

// ---------------------------------------------------------------------------
// PDF → Excel
// ---------------------------------------------------------------------------

attachHandler('pdf-to-excel', async (ctx: ToolRunContext) => {
  const ExcelJS = (await import('exceljs')).default;

  await ctx.report(30, 'Reading page layout');
  const pages = await extractPdfLayout(await fs.readFile(ctx.inputPaths[0]!));

  if (pages.every((p) => p.lines.length === 0)) {
    throw new Error(
      'No selectable text found — this looks like a scanned PDF. Run OCR first, then convert to Excel.',
    );
  }

  await ctx.report(65, 'Building spreadsheet');
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'PlayWithDocs';
  const body = bodySize(pages);

  pages.forEach((page, index) => {
    const sheet = workbook.addWorksheet(`Page ${index + 1}`);
    const widths: number[] = [];

    // Blocks, not raw lines: a wrapped sentence is one cell, not two rows.
    for (const block of groupBlocks(page, body)) {
      // `cells` are already split on wide gaps — the table-column guess.
      const row = sheet.addRow(block.cells);
      block.cells.forEach((text, c) => {
        widths[c] = Math.min(60, Math.max(widths[c] ?? 10, text.length + 2));
      });
      if (block.bold) row.font = { bold: true };
      // Long prose gets wrapped rather than bleeding across empty neighbours.
      if (block.cells.length === 1 && block.text.length > 60) {
        row.alignment = { wrapText: true, vertical: 'top' };
      }
    }

    widths.forEach((w, c) => {
      sheet.getColumn(c + 1).width = w;
    });
  });

  const name = `${baseName(ctx.inputNames[0]!)}.xlsx`;
  const out = path.join(ctx.workDir, name);
  await workbook.xlsx.writeFile(out);

  await ctx.report(95, 'Finishing');
  const size = (await fs.stat(out)).size;
  return {
    outputs: [{ path: out, name, mime: XLSX }],
    summary: `Extracted ${pages.length} page${pages.length === 1 ? '' : 's'} into a spreadsheet — ${formatBytes(size)}`,
  };
});

// ---------------------------------------------------------------------------
// PDF → PowerPoint
// ---------------------------------------------------------------------------

const PPTX = 'application/vnd.openxmlformats-officedocument.presentationml.presentation';

/**
 * Builds real, editable slides from the PDF's text geometry.
 *
 * The obvious route — LibreOffice `--convert-to pptx` — imports the PDF as Draw
 * graphics and emits slides containing one flat picture each. They look right
 * and are completely uneditable, which defeats the point of converting. Here
 * every text block becomes a positioned text box the user can click and retype.
 */
attachHandler('pdf-to-powerpoint', async (ctx: ToolRunContext) => {
  const PptxGenJS = (await import('pptxgenjs')).default;

  await ctx.report(30, 'Reading page layout');
  const pages = await extractPdfLayout(await fs.readFile(ctx.inputPaths[0]!));

  if (pages.every((p) => p.lines.length === 0)) {
    throw new Error(
      'No selectable text found — this looks like a scanned PDF. Run OCR first, then convert to PowerPoint.',
    );
  }

  await ctx.report(60, 'Building slides');
  const pptx = new PptxGenJS();
  const body = bodySize(pages);

  // Slides are sized in inches; PDF units are points (72 per inch). Match the
  // source page so nothing is stretched or letterboxed.
  const first = pages[0]!;
  pptx.defineLayout({
    name: 'PDF',
    width: first.width / 72,
    height: first.height / 72,
  });
  pptx.layout = 'PDF';

  for (const page of pages) {
    if (ctx.signal.aborted) throw new Error('Cancelled');
    const slide = pptx.addSlide();

    for (const block of groupBlocks(page, body)) {
      const size = Math.max(8, Math.round(block.fontSize));
      // PDF y is the baseline measured from the BOTTOM; PowerPoint measures
      // the box top from the TOP. Convert, and lift by one line height so the
      // box encloses the text rather than starting at its baseline.
      const top = (page.height - block.y - block.fontSize) / 72;

      slide.addText(
        block.runs
          .filter((r) => r.text.trim())
          .map((r) => ({ text: r.text, options: { bold: r.bold } })),
        {
          x: block.x / 72,
          y: Math.max(0, top),
          // Run to the page edge so long lines wrap inside the slide instead
          // of being clipped.
          w: Math.max(0.5, (page.width - block.x) / 72 - 0.1),
          h: (block.fontSize * 1.4) / 72,
          fontSize: size,
          bold: block.bold,
          valign: 'top',
          margin: 0,
          // Let the box grow if the user types more — it stays editable.
          autoFit: true,
        },
      );
    }
  }

  const name = `${baseName(ctx.inputNames[0]!)}.pptx`;
  const out = path.join(ctx.workDir, name);
  await pptx.writeFile({ fileName: out });

  await ctx.report(95, 'Finishing');
  const size = (await fs.stat(out)).size;
  return {
    outputs: [{ path: out, name, mime: PPTX }],
    summary: `Built ${pages.length} editable slide${pages.length === 1 ? '' : 's'} — ${formatBytes(size)}`,
  };
});

export const CONVERT_FROM_PDF_LOADED = true;
