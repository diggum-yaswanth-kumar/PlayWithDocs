import { execFile } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';

import { PDFDocument } from 'pdf-lib';

import { getBinary, type BinaryName } from '@/lib/binaries';
import { parsePageRange } from '@/lib/pdf/pages';
import { zipFiles } from '@/lib/pdf/zip';
import { attachHandler, type ToolRunContext } from '@/lib/tools/registry';
import { formatBytes, splitExtension } from '@/lib/utils';

const execFileAsync = promisify(execFile);

/**
 * Handlers backed by external binaries. Each one resolves its binary through
 * the verified probe; if it is missing the job fails with an actionable
 * message rather than a spawn ENOENT. (In practice `enqueueJob` already
 * refuses these tools when the engine is absent — this is the second gate.)
 */

async function requireBinary(name: BinaryName): Promise<string> {
  const bin = await getBinary(name);
  if (!bin) {
    throw new Error(
      `${name} is not installed on this server, so this tool cannot run. It is included in the Docker image.`,
    );
  }
  return bin;
}

/** Runs a binary, surfacing stderr in the error so failures are debuggable. */
async function run(
  bin: string,
  args: string[],
  ctx: ToolRunContext,
  timeoutMs = 240_000,
): Promise<string> {
  try {
    const { stdout, stderr } = await execFileAsync(bin, args, {
      timeout: timeoutMs,
      windowsHide: true,
      maxBuffer: 32 * 1024 * 1024,
      signal: ctx.signal,
    });
    return `${stdout}\n${stderr}`;
  } catch (error) {
    const err = error as NodeJS.ErrnoException & { stderr?: string; killed?: boolean };
    if (ctx.signal.aborted) throw new Error('Cancelled');
    if (err.killed) throw new Error('The operation timed out.');
    const detail = (err.stderr ?? err.message ?? '').trim().split('\n').slice(-4).join(' ');
    throw new Error(detail || 'The conversion tool failed.');
  }
}

function baseName(name: string): string {
  return splitExtension(name)[0];
}

// ---------------------------------------------------------------------------
// Ghostscript: compress, repair, pdf-to-pdfa, pdf-to-jpg
// ---------------------------------------------------------------------------

const GS_QUALITY = {
  extreme: '/screen', // 72 dpi
  recommended: '/ebook', // 150 dpi
  'high-quality': '/prepress', // 300 dpi
} as const;

attachHandler<{ quality: keyof typeof GS_QUALITY; targetSizeMb?: number }>(
  'compress',
  async (ctx, params) => {
    const gs = await requireBinary('ghostscript');
    const input = ctx.inputPaths[0]!;
    const originalSize = (await fs.stat(input)).size;
    const name = `${baseName(ctx.inputNames[0]!)}-compressed.pdf`;
    const out = path.join(ctx.workDir, name);

    // Image resolution per preset. The bare PDFSETTINGS presets are far less
    // aggressive than users expect — without explicit downsampling a
    // photo-heavy PDF barely shrinks, which reads as "compress does nothing".
    const DPI: Record<string, number> = { '/prepress': 200, '/ebook': 150, '/screen': 96 };

    const compressWith = async (preset: string) => {
      const dpi = DPI[preset] ?? 150;
      await run(gs, [
        '-sDEVICE=pdfwrite',
        '-dCompatibilityLevel=1.4',
        `-dPDFSETTINGS=${preset}`,
        '-dNOPAUSE',
        '-dQUIET',
        '-dBATCH',
        '-dSAFER',
        // Collapse repeated images (scans of the same letterhead, logos) and
        // subset fonts — both are large, safe wins the presets don't guarantee.
        '-dDetectDuplicateImages=true',
        '-dSubsetFonts=true',
        '-dCompressFonts=true',
        '-dDownsampleColorImages=true',
        '-dDownsampleGrayImages=true',
        '-dDownsampleMonoImages=true',
        '-dColorImageDownsampleType=/Bicubic',
        '-dGrayImageDownsampleType=/Bicubic',
        `-dColorImageResolution=${dpi}`,
        `-dGrayImageResolution=${dpi}`,
        `-dMonoImageResolution=${Math.max(dpi * 2, 300)}`,
        `-sOutputFile=${out}`,
        input,
      ], ctx);
      return (await fs.stat(out)).size;
    };

    await ctx.report(30, 'Compressing');
    let size = await compressWith(GS_QUALITY[params.quality]);

    // If a target size was requested, escalate through stronger presets.
    if (params.targetSizeMb) {
      const target = params.targetSizeMb * 1024 * 1024;
      // Only presets *below* the one already tried — a fixed ['/ebook','/screen']
      // list means picking "extreme" (/screen) then escalates to the WEAKER
      // /ebook, growing the file and wasting a pass.
      const ladder = ['/prepress', '/ebook', '/screen'] as const;
      const startedAt = ladder.indexOf(GS_QUALITY[params.quality] as (typeof ladder)[number]);
      const escalation = ladder.slice(startedAt + 1);
      let step = 0;
      while (size > target && step < escalation.length) {
        await ctx.report(50 + step * 20, `Still ${formatBytes(size)} — trying harder`);
        size = await compressWith(escalation[step]!);
        step++;
      }
      if (size > target) {
        throw new Error(
          `Could not reach ${params.targetSizeMb} MB. The smallest achievable size was ${formatBytes(size)} — the document is probably image-heavy.`,
        );
      }
    }

    await ctx.report(95, 'Finishing');

    // Ghostscript routinely *inflates* an already-optimised PDF (re-encoding
    // streams it cannot improve). Handing that back while reporting success is
    // the "compress made my file bigger" complaint — return the original instead.
    if (size >= originalSize) {
      await fs.copyFile(input, out);
      return {
        outputs: [{ path: out, name, mime: 'application/pdf' }],
        summary: `Already well optimized — kept the original at ${formatBytes(originalSize)}`,
      };
    }

    const saved = originalSize - size;
    const percent = Math.round((saved / originalSize) * 100);
    return {
      outputs: [{ path: out, name, mime: 'application/pdf' }],
      summary: `Compressed ${formatBytes(originalSize)} → ${formatBytes(size)} (${percent}% smaller)`,
    };
  },
);

attachHandler('repair', async (ctx) => {
  const gs = await requireBinary('ghostscript');
  const name = `${baseName(ctx.inputNames[0]!)}-repaired.pdf`;
  const out = path.join(ctx.workDir, name);

  await ctx.report(40, 'Rebuilding document structure');
  await run(gs, [
    '-sDEVICE=pdfwrite',
    '-dNOPAUSE',
    '-dQUIET',
    '-dBATCH',
    '-dSAFER',
    '-dPDFSTOPONERROR=false',
    `-sOutputFile=${out}`,
    ctx.inputPaths[0]!,
  ], ctx);

  await ctx.report(90, 'Verifying');
  const pageCount = (await PDFDocument.load(await fs.readFile(out), { ignoreEncryption: true }))
    .getPageCount();

  return {
    outputs: [{ path: out, name, mime: 'application/pdf' }],
    summary: `Rebuilt the PDF — ${pageCount} page${pageCount === 1 ? '' : 's'} recovered`,
  };
});

/** Locations Debian/Ghostscript keep an sRGB ICC profile in. */
const ICC_CANDIDATES = [
  '/usr/share/color/icc/ghostscript/srgb.icc',
  '/usr/share/color/icc/sRGB.icc',
  '/usr/share/color/icc/colord/sRGB.icc',
  '/usr/share/ghostscript/current/iccprofiles/srgb.icc',
];

async function findIccProfile(): Promise<string | null> {
  const pinned = process.env.SRGB_ICC_PATH?.trim();
  for (const candidate of [pinned, ...ICC_CANDIDATES].filter(Boolean) as string[]) {
    try {
      await fs.access(candidate);
      return candidate;
    } catch {
      // keep looking
    }
  }
  // Ghostscript ships profiles under a versioned dir; find one at runtime.
  try {
    const root = '/usr/share/ghostscript';
    for (const version of await fs.readdir(root)) {
      const candidate = path.join(root, version, 'iccprofiles', 'srgb.icc');
      try {
        await fs.access(candidate);
        return candidate;
      } catch {
        // next version dir
      }
    }
  } catch {
    // no ghostscript share dir
  }
  return null;
}

attachHandler('pdf-to-pdfa', async (ctx) => {
  const gs = await requireBinary('ghostscript');
  const name = `${baseName(ctx.inputNames[0]!)}-pdfa.pdf`;
  const out = path.join(ctx.workDir, name);

  // PDF/A REQUIRES an OutputIntent naming the destination colour space.
  // `-dPDFA=2` alone yields a file that *claims* conformance but has no output
  // intent, which veraPDF and Acrobat preflight both reject — so the tool used
  // to report success while producing an invalid archival file.
  const icc = await findIccProfile();
  if (!icc) {
    throw new Error(
      'No sRGB ICC profile found on the server, which PDF/A requires for its output intent. Install the `icc-profiles-free` package (the Docker image includes it).',
    );
  }

  // Ghostscript takes the intent through a PostScript prologue.
  const defPath = path.join(ctx.workDir, 'PDFA_def.ps');
  const iccForPs = icc.replaceAll('\\', '/');
  await fs.writeFile(
    defPath,
    `%!
% PDF/A definition: attaches an sRGB OutputIntent.
% Deliberately no /DOCINFO pdfmark here — Ghostscript cannot represent it in
% XMP for PDF/A and logs "discarding DOCINFO" on every run.
[/_objdef {icc_PDFA} /type /stream /OBJ pdfmark
[{icc_PDFA} <</N 3>> /PUT pdfmark
[{icc_PDFA} (${iccForPs}) (r) file /PUT pdfmark
[/_objdef {OutputIntent_PDFA} /type /dict /OBJ pdfmark
[{OutputIntent_PDFA} <<
  /Type /OutputIntent
  /S /GTS_PDFA1
  /DestOutputProfile {icc_PDFA}
  /OutputConditionIdentifier (sRGB)
  /Info (sRGB IEC61966-2.1)
>> /PUT pdfmark
[{Catalog} <</OutputIntents [ {OutputIntent_PDFA} ]>> /PUT pdfmark
`,
    'utf8',
  );

  await ctx.report(40, 'Converting to PDF/A-2b');
  await run(gs, [
    // The prologue opens the ICC profile with PostScript `file`, which -dSAFER
    // blocks by default in Ghostscript 10 — the conversion dies with
    // "Unrecoverable error". Grant read access to exactly that one profile
    // rather than weakening SAFER globally with -dNOSAFER.
    `--permit-file-read=${icc}`,
    '-dPDFA=2',
    '-dBATCH',
    '-dNOPAUSE',
    '-dQUIET',
    '-dSAFER',
    // Fonts MUST be embedded for PDF/A; refuse rather than silently emit an
    // invalid file if one cannot be.
    '-dEmbedAllFonts=true',
    '-dSubsetFonts=true',
    '-sColorConversionStrategy=RGB',
    '-sDEVICE=pdfwrite',
    // 1 = drop content that cannot be made conformant, rather than pretending.
    '-dPDFACompatibilityPolicy=1',
    `-sOutputFile=${out}`,
    defPath,
    ctx.inputPaths[0]!,
  ], ctx);

  await ctx.report(85, 'Verifying conformance');
  // Cheap structural check: the output must actually carry the OutputIntent we
  // asked for. Better to fail than to hand back a file that fails validation
  // months later in an archive.
  const produced = await fs.readFile(out);
  if (!produced.toString('latin1').includes('OutputIntent')) {
    throw new Error(
      'Ghostscript produced a file without a PDF/A output intent — the source may use features that cannot be made conformant.',
    );
  }

  return {
    outputs: [{ path: out, name, mime: 'application/pdf' }],
    summary: `Converted to PDF/A-2b with an embedded sRGB output intent — ${formatBytes(produced.length)}`,
  };
});

attachHandler<{ format: 'jpg' | 'png'; dpi: number; pages: string }>(
  'pdf-to-jpg',
  async (ctx, params) => {
    const gs = await requireBinary('ghostscript');
    const input = ctx.inputPaths[0]!;
    const stem = baseName(ctx.inputNames[0]!);

    const doc = await PDFDocument.load(await fs.readFile(input), { ignoreEncryption: true });
    const indices = parsePageRange(params.pages, doc.getPageCount());

    await ctx.report(20, `Rendering ${indices.length} page${indices.length === 1 ? '' : 's'} at ${params.dpi} dpi`);

    const device = params.format === 'png' ? 'png16m' : 'jpeg';
    const ext = params.format;
    const pattern = path.join(ctx.workDir, `${stem}-page-%d.${ext}`);

    // Ghostscript page numbers are 1-based and contiguous; render the span we
    // need, then keep only the requested pages.
    const first = indices[0]! + 1;
    const last = indices[indices.length - 1]! + 1;

    await run(gs, [
      `-sDEVICE=${device}`,
      `-r${params.dpi}`,
      `-dFirstPage=${first}`,
      `-dLastPage=${last}`,
      '-dNOPAUSE',
      '-dQUIET',
      '-dBATCH',
      '-dSAFER',
      // Without these, glyph and vector edges are hard-aliased — the single
      // biggest cause of "the exported image looks bad" at normal DPI.
      '-dTextAlphaBits=4',
      '-dGraphicsAlphaBits=4',
      // Honour the visible page area; otherwise cropped pages render their full
      // MediaBox, reintroducing bleed and printer marks the author removed.
      '-dUseCropBox',
      ...(params.format === 'jpg' ? ['-dJPEGQ=95'] : []),
      `-sOutputFile=${pattern}`,
      input,
    ], ctx);

    await ctx.report(80, 'Collecting images');
    const wanted = new Set(indices.map((i) => i + 1));
    const files: { path: string; name: string }[] = [];

    // Ghostscript numbers output sequentially from 1 within the rendered span,
    // so file N holds source page (first + N - 1). Renaming in place would
    // clobber not-yet-processed files whenever the span does not start at page
    // 1 (e.g. pages "5-9": page-1 → page-5 destroys gs's page-5), silently
    // returning duplicated and missing pages. Stage through a distinct prefix.
    for (let offset = 0; offset <= last - first; offset++) {
      const actualPage = first + offset;
      const produced = path.join(ctx.workDir, `${stem}-page-${offset + 1}.${ext}`);
      if (!wanted.has(actualPage)) {
        await fs.rm(produced, { force: true });
        continue;
      }
      const finalName = `${stem}-page-${actualPage}.${ext}`;
      const stagedPath = path.join(ctx.workDir, `out-${finalName}`);
      await fs.rename(produced, stagedPath);
      files.push({ path: stagedPath, name: finalName });
    }

    if (files.length === 0) throw new Error('Ghostscript produced no images.');

    if (files.length === 1) {
      return {
        outputs: [
          {
            path: files[0]!.path,
            name: files[0]!.name,
            mime: params.format === 'png' ? 'image/png' : 'image/jpeg',
          },
        ],
        summary: `Rendered 1 page as ${params.format.toUpperCase()}`,
      };
    }

    await ctx.report(92, 'Zipping images');
    const zipName = `${stem}-${params.format}.zip`;
    return {
      outputs: [
        { path: await zipFiles(ctx.workDir, zipName, files), name: zipName, mime: 'application/zip' },
      ],
      summary: `Rendered ${files.length} pages as ${params.format.toUpperCase()} at ${params.dpi} dpi`,
    };
  },
);

// ---------------------------------------------------------------------------
// qpdf: protect, unlock
// ---------------------------------------------------------------------------

attachHandler<{
  password: string;
  allowPrinting: boolean;
  allowCopying: boolean;
  allowModification: boolean;
}>('protect', async (ctx, params) => {
  const qpdf = await requireBinary('qpdf');
  const name = `${baseName(ctx.inputNames[0]!)}-protected.pdf`;
  const out = path.join(ctx.workDir, name);

  // The owner password must NOT equal the user password: whoever can open the
  // file would then also hold owner rights and could strip the print/copy
  // restrictions with a single qpdf call. A random owner password nobody knows
  // makes the permission flags actually enforceable.
  const ownerPassword = randomBytes(24).toString('base64url');

  await ctx.report(40, 'Encrypting with AES-256');
  await run(qpdf, [
    '--encrypt',
    params.password, // user password — what the recipient types
    ownerPassword, // owner password — random, so permissions stick
    '256',
    `--print=${params.allowPrinting ? 'full' : 'none'}`,
    `--extract=${params.allowCopying ? 'y' : 'n'}`,
    `--modify=${params.allowModification ? 'all' : 'none'}`,
    '--',
    ctx.inputPaths[0]!,
    out,
  ], ctx);

  return {
    outputs: [{ path: out, name, mime: 'application/pdf' }],
    summary: 'Encrypted with AES-256. Keep the password safe — it cannot be recovered.',
  };
});

attachHandler<{ password: string }>('unlock', async (ctx, params) => {
  const qpdf = await requireBinary('qpdf');
  const name = `${baseName(ctx.inputNames[0]!)}-unlocked.pdf`;
  const out = path.join(ctx.workDir, name);

  await ctx.report(40, 'Removing protection');
  try {
    await run(qpdf, [
      `--password=${params.password}`,
      '--decrypt',
      ctx.inputPaths[0]!,
      out,
    ], ctx);
  } catch (error) {
    const message = error instanceof Error ? error.message : '';
    if (/invalid password/i.test(message)) {
      throw new Error('That password is incorrect.');
    }
    throw error;
  }

  return {
    outputs: [{ path: out, name, mime: 'application/pdf' }],
    summary: 'Password protection removed',
  };
});

// ---------------------------------------------------------------------------
// LibreOffice: office <-> pdf conversions
// ---------------------------------------------------------------------------

/**
 * LibreOffice writes `<input-stem>.<ext>` into --outdir. It also needs a
 * private profile dir, otherwise concurrent jobs fight over the default one
 * and silently produce nothing.
 */
async function libreConvert(
  ctx: ToolRunContext,
  input: string,
  convertTo: string,
): Promise<string> {
  const soffice = await requireBinary('libreoffice');
  const profileDir = path.join(ctx.workDir, '.lo-profile');
  await fs.mkdir(profileDir, { recursive: true });

  await run(
    soffice,
    [
      '--headless',
      '--norestore',
      '--invisible',
      `-env:UserInstallation=file:///${profileDir.replaceAll('\\', '/')}`,
      '--convert-to',
      convertTo,
      '--outdir',
      ctx.workDir,
      input,
    ],
    ctx,
    300_000,
  );

  const targetExt = convertTo.split(':')[0]!;
  const produced = path.join(
    ctx.workDir,
    `${path.basename(input, path.extname(input))}.${targetExt}`,
  );

  try {
    await fs.access(produced);
  } catch {
    throw new Error(
      'LibreOffice did not produce an output file. The document may be corrupt or password-protected.',
    );
  }
  return produced;
}

function officeHandler(
  toolId: Parameters<typeof attachHandler>[0],
  convertTo: string,
  outExt: string,
  outMime: string,
  label: string,
) {
  attachHandler(toolId, async (ctx) => {
    await ctx.report(30, `Converting with LibreOffice`);
    const produced = await libreConvert(ctx, ctx.inputPaths[0]!, convertTo);

    const name = `${baseName(ctx.inputNames[0]!)}.${outExt}`;
    const out = path.join(ctx.workDir, name);
    if (produced !== out) await fs.rename(produced, out);

    await ctx.report(95, 'Finishing');
    const size = (await fs.stat(out)).size;
    return {
      outputs: [{ path: out, name, mime: outMime }],
      summary: `${label} — ${formatBytes(size)}`,
    };
  });
}

// Office → PDF only: the reverse directions (PDF → Word/Excel/PowerPoint) are
// all implemented in convert-from-pdf.ts, since LibreOffice cannot do them.
const PDF = 'application/pdf';

officeHandler('word-to-pdf', 'pdf', 'pdf', PDF, 'Converted Word document to PDF');
officeHandler('excel-to-pdf', 'pdf', 'pdf', PDF, 'Converted spreadsheet to PDF');
officeHandler('powerpoint-to-pdf', 'pdf', 'pdf', PDF, 'Converted presentation to PDF');
// html-to-pdf is NOT here: LibreOffice has no modern CSS/JS support, so real
// pages came out unstyled. It renders in headless Chromium — see browser.ts.
// pdf-to-powerpoint is NOT here either: LibreOffice imports PDF as Draw
// graphics, producing flat image slides. See convert-from-pdf.ts.
// NOTE: pdf-to-word and pdf-to-excel are NOT handled here. LibreOffice cannot
// convert PDF → Writer/Calc formats (PDF imports as Draw graphics). They are
// implemented via text extraction in ./convert-from-pdf.ts instead.

// ---------------------------------------------------------------------------
// Tesseract: OCR (rasterize with Ghostscript, recognize, rebuild searchable PDF)
// ---------------------------------------------------------------------------

attachHandler<{ language: string }>('ocr', async (ctx, params) => {
  const gs = await requireBinary('ghostscript');
  const tesseract = await requireBinary('tesseract');

  const input = ctx.inputPaths[0]!;
  const stem = baseName(ctx.inputNames[0]!);
  const doc = await PDFDocument.load(await fs.readFile(input), { ignoreEncryption: true });
  const pageCount = doc.getPageCount();

  await ctx.report(10, `Rasterizing ${pageCount} page${pageCount === 1 ? '' : 's'}`);
  const imagePattern = path.join(ctx.workDir, 'ocr-page-%d.png');
  await run(gs, [
    '-sDEVICE=png16m',
    '-r300', // 300 dpi is what Tesseract wants
    '-dNOPAUSE',
    '-dQUIET',
    '-dBATCH',
    '-dSAFER',
    `-sOutputFile=${imagePattern}`,
    input,
  ], ctx);

  // Tesseract emits one searchable single-page PDF per image; merge at the end.
  const pagePdfs: string[] = [];
  for (let page = 1; page <= pageCount; page++) {
    if (ctx.signal.aborted) throw new Error('Cancelled');
    const image = path.join(ctx.workDir, `ocr-page-${page}.png`);
    try {
      await fs.access(image);
    } catch {
      continue;
    }

    await ctx.report(
      10 + Math.round((page / pageCount) * 75),
      `Recognizing text on page ${page} of ${pageCount}`,
    );

    const outStem = path.join(ctx.workDir, `ocr-out-${page}`);
    await run(tesseract, [image, outStem, '-l', params.language, 'pdf'], ctx);
    pagePdfs.push(`${outStem}.pdf`);
  }

  if (pagePdfs.length === 0) throw new Error('OCR produced no output.');

  await ctx.report(90, 'Assembling searchable PDF');
  const merged = await PDFDocument.create();
  for (const pdfPath of pagePdfs) {
    const src = await PDFDocument.load(await fs.readFile(pdfPath));
    const copied = await merged.copyPages(src, src.getPageIndices());
    for (const p of copied) merged.addPage(p);
  }

  const name = `${stem}-searchable.pdf`;
  const out = path.join(ctx.workDir, name);
  await fs.writeFile(out, await merged.save());

  return {
    outputs: [{ path: out, name, mime: PDF }],
    summary: `Added a searchable text layer to ${pagePdfs.length} page${pagePdfs.length === 1 ? '' : 's'} (${params.language})`,
  };
});

// ---------------------------------------------------------------------------
// redact: rasterize so removed content is unrecoverable
// ---------------------------------------------------------------------------

attachHandler<{
  searchTerms?: string[];
  areas?: { page: number; x: number; y: number; width: number; height: number }[];
}>('redact', async (ctx, params) => {
  const gs = await requireBinary('ghostscript');
  const sharp = (await import('sharp')).default;

  const input = ctx.inputPaths[0]!;
  const stem = baseName(ctx.inputNames[0]!);

  if (params.searchTerms?.length) {
    // Locating glyph positions needs a text-layer engine; the visual-area path
    // is the one that guarantees unrecoverable removal. Be explicit rather than
    // pretend to redact and leave text behind.
    throw new Error(
      'Search-term redaction is not available yet — use the visual editor to draw redaction boxes, which guarantees the content is destroyed.',
    );
  }
  if (!params.areas?.length) throw new Error('No redaction areas were provided.');

  const doc = await PDFDocument.load(await fs.readFile(input), { ignoreEncryption: true });
  const pageCount = doc.getPageCount();

  const byPage = new Map<number, typeof params.areas>();
  for (const area of params.areas) {
    if (area.page < 1 || area.page > pageCount) {
      throw new Error(`Redaction targets page ${area.page}, outside the document (1–${pageCount}).`);
    }
    byPage.set(area.page, [...(byPage.get(area.page) ?? []), area]);
  }

  // Rasterizing is what makes removal unrecoverable, but it also destroys
  // selectable text, links and print sharpness — so pay that cost ONLY on the
  // pages that actually carry a redaction. Untouched pages are copied through
  // as real vector PDF, exactly as the user supplied them.
  const targets = [...byPage.keys()].sort((a, b) => a - b);
  await ctx.report(15, `Rasterizing ${targets.length} page${targets.length === 1 ? '' : 's'}`);

  for (const page of targets) {
    if (ctx.signal.aborted) throw new Error('Cancelled');
    await run(gs, [
      '-sDEVICE=png16m',
      // 300 dpi: 150 is visibly soft once printed, and these pages have lost
      // their vector text so the raster is all the fidelity that remains.
      '-r300',
      '-dTextAlphaBits=4',
      '-dGraphicsAlphaBits=4',
      '-dUseCropBox',
      `-dFirstPage=${page}`,
      `-dLastPage=${page}`,
      '-dNOPAUSE',
      '-dQUIET',
      '-dBATCH',
      '-dSAFER',
      `-sOutputFile=${path.join(ctx.workDir, `redact-${page}.png`)}`,
      input,
    ], ctx);
  }

  const output = await PDFDocument.create();
  for (let page = 1; page <= pageCount; page++) {
    if (ctx.signal.aborted) throw new Error('Cancelled');
    await ctx.report(15 + Math.round((page / pageCount) * 70), `Redacting page ${page} of ${pageCount}`);

    const areas = byPage.get(page);
    if (!areas?.length) {
      const [copied] = await output.copyPages(doc, [page - 1]);
      output.addPage(copied!);
      continue;
    }

    const imagePath = path.join(ctx.workDir, `redact-${page}.png`);
    let image = sharp(await fs.readFile(imagePath));
    const meta = await image.metadata();
    const width = meta.width!;
    const height = meta.height!;

    {
      // Percentages are measured from the TOP-left in the UI; raster images
      // share that origin, so no flip is needed here.
      const boxes = areas.map((a) => ({
        input: {
          create: {
            width: Math.max(1, Math.round((a.width / 100) * width)),
            height: Math.max(1, Math.round((a.height / 100) * height)),
            channels: 3 as const,
            background: { r: 0, g: 0, b: 0 },
          },
        },
        left: Math.round((a.x / 100) * width),
        top: Math.round((a.y / 100) * height),
      }));
      image = image.composite(boxes);
    }

    const png = await image.png().toBuffer();
    const embedded = await output.embedPng(png);
    // Size the page in POINTS from the source page, not in pixels — a 300 dpi
    // raster used as point dimensions would produce a page four times too big.
    const { width: ptW, height: ptH } = doc.getPage(page - 1).getSize();
    const outPage = output.addPage([ptW, ptH]);
    outPage.drawImage(embedded, { x: 0, y: 0, width: ptW, height: ptH });
  }

  await ctx.report(92, 'Writing redacted PDF');
  const name = `${stem}-redacted.pdf`;
  const out = path.join(ctx.workDir, name);
  await fs.writeFile(out, await output.save());

  const total = params.areas.length;
  return {
    outputs: [{ path: out, name, mime: PDF }],
    summary:
      `Permanently removed ${total} area${total === 1 ? '' : 's'} across ${targets.length} page${targets.length === 1 ? '' : 's'} — ` +
      `the content cannot be recovered. The other ${pageCount - targets.length} page${pageCount - targets.length === 1 ? '' : 's'} kept selectable text.`,
  };
});

export const EXTERNAL_HANDLERS_LOADED = true;
