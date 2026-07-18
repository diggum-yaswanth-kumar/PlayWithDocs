import { z } from 'zod';

import { registerTool } from './registry';

/**
 * All tool definitions: metadata + option schemas. Handlers are attached by
 * the PDF engine (`lib/pdf/handlers`) — this module stays importable from
 * client components and from the AI layer.
 *
 * Every `.describe()` string doubles as documentation for the AI's
 * function-calling schema, so write them for a model, not just for humans.
 */

// ---------------------------------------------------------------------------
// Shared schema fragments
// ---------------------------------------------------------------------------

/** "all" | "3" | "1-5" | "1-3,7,12-14" (1-based, inclusive). */
export const pageRange = z
  .string()
  .regex(/^(all|\d+(-\d+)?(\s*,\s*\d+(-\d+)?)*)$/i, {
    message: 'Use "all", a page number, or ranges like "1-3,7,12-14"',
  })
  .describe(
    'Pages to affect: "all", a single page like "3", or ranges like "1-3,7,12-14". 1-based.',
  );

const hexColor = z
  .string()
  .regex(/^#[0-9a-f]{6}$/i)
  .describe('Hex color like "#1a1a1a"');

const MIME = {
  pdf: 'application/pdf',
  zip: 'application/zip',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
} as const;

const PDF_IN = ['application/pdf'];
const IMAGE_IN = ['image/jpeg', 'image/png', 'image/webp', 'image/tiff'];

// ---------------------------------------------------------------------------
// Organize
// ---------------------------------------------------------------------------

registerTool({
  def: {
    id: 'merge',
    name: 'Merge PDF',
    description: 'Combine multiple PDFs into a single document, in the order you choose.',
    category: 'organize',
    icon: 'Combine',
    engines: ['pdf-lib'],
    inputArity: 'multiple',
    accept: PDF_IN,
    outputMime: MIME.pdf,
    async: true,
    featured: true,
  },
  aiName: 'merge_pdf',
  params: z.object({}).describe('Merges all input PDFs in the order they were provided.'),
});

registerTool({
  def: {
    id: 'split',
    name: 'Split PDF',
    description: 'Split one PDF into several — by ranges, every N pages, or one file per page.',
    category: 'organize',
    icon: 'Scissors',
    engines: ['pdf-lib'],
    inputArity: 'single',
    accept: PDF_IN,
    outputMime: MIME.zip,
    async: true,
    featured: true,
  },
  aiName: 'split_pdf',
  params: z
    .object({
      mode: z
        .enum(['ranges', 'every', 'single-pages'])
        .describe(
          '"ranges": split at custom ranges; "every": chunks of N pages; "single-pages": one PDF per page.',
        ),
      ranges: z
        .string()
        .regex(/^\d+(-\d+)?(\s*,\s*\d+(-\d+)?)*$/)
        .optional()
        .describe('For mode "ranges": e.g. "1-3,4-9,10-12". Each range becomes one output PDF.'),
      everyN: z
        .number()
        .int()
        .min(1)
        .max(500)
        .optional()
        .describe('For mode "every": chunk size in pages.'),
    })
    .refine((v) => (v.mode === 'ranges' ? !!v.ranges : true), {
      message: 'ranges is required when mode is "ranges"',
    })
    .refine((v) => (v.mode === 'every' ? !!v.everyN : true), {
      message: 'everyN is required when mode is "every"',
    }),
});

registerTool({
  def: {
    id: 'organize-pages',
    name: 'Organize Pages',
    description: 'Reorder, rotate, and remove pages in one visual pass.',
    category: 'organize',
    icon: 'LayoutGrid',
    engines: ['pdf-lib'],
    inputArity: 'single',
    accept: PDF_IN,
    outputMime: MIME.pdf,
    async: true,
  },
  aiName: 'organize_pages',
  params: z.object({
    order: z
      .array(z.number().int().min(1))
      .min(1)
      .describe(
        'New page order as 1-based source page numbers, e.g. [3,1,2]. Pages omitted from the list are removed.',
      ),
    rotations: z
      .record(z.string(), z.union([z.literal(90), z.literal(180), z.literal(270)]))
      .optional()
      .describe('Optional per-page rotation, keyed by source page number: {"2": 90}.'),
  }),
});

registerTool({
  def: {
    id: 'delete-pages',
    name: 'Delete Pages',
    description: 'Remove specific pages from a PDF.',
    category: 'organize',
    icon: 'FileMinus',
    engines: ['pdf-lib'],
    inputArity: 'single',
    accept: PDF_IN,
    outputMime: MIME.pdf,
    async: true,
  },
  aiName: 'delete_pages',
  params: z.object({
    pages: pageRange.describe('Pages to delete, e.g. "5" or "2-4,9". Cannot be "all".'),
  }),
});

registerTool({
  def: {
    id: 'extract-pages',
    name: 'Extract Pages',
    description: 'Pull selected pages out into a new PDF (or one PDF per page).',
    category: 'organize',
    icon: 'FileOutput',
    engines: ['pdf-lib'],
    inputArity: 'single',
    accept: PDF_IN,
    outputMime: MIME.pdf,
    async: true,
  },
  aiName: 'extract_pages',
  params: z.object({
    pages: pageRange,
    separateFiles: z
      .boolean()
      .default(false)
      .describe('true: one PDF per extracted page (zipped); false: single combined PDF.'),
  }),
});

registerTool({
  def: {
    id: 'rotate',
    name: 'Rotate PDF',
    description: 'Rotate all pages or a selection by 90°, 180°, or 270°.',
    category: 'organize',
    icon: 'RotateCw',
    engines: ['pdf-lib'],
    inputArity: 'single',
    accept: PDF_IN,
    outputMime: MIME.pdf,
    async: true,
  },
  aiName: 'rotate_pdf',
  params: z.object({
    angle: z
      .union([z.literal(90), z.literal(180), z.literal(270)])
      .describe('Clockwise rotation in degrees.'),
    pages: pageRange.default('all'),
  }),
});

registerTool({
  def: {
    id: 'crop',
    name: 'Crop PDF',
    description: 'Trim page margins or crop to a custom box.',
    category: 'organize',
    icon: 'Crop',
    engines: ['pdf-lib'],
    inputArity: 'single',
    accept: PDF_IN,
    outputMime: MIME.pdf,
    async: true,
  },
  aiName: 'crop_pdf',
  params: z.object({
    top: z.number().min(0).max(100).default(0).describe('Top inset, % of page height.'),
    right: z.number().min(0).max(100).default(0).describe('Right inset, % of page width.'),
    bottom: z.number().min(0).max(100).default(0).describe('Bottom inset, % of page height.'),
    left: z.number().min(0).max(100).default(0).describe('Left inset, % of page width.'),
    pages: pageRange.default('all'),
  }),
});

// ---------------------------------------------------------------------------
// Optimize
// ---------------------------------------------------------------------------

registerTool({
  def: {
    id: 'compress',
    name: 'Compress PDF',
    description: 'Shrink file size with a quality/size trade-off you control.',
    category: 'optimize',
    icon: 'FileArchive',
    engines: ['ghostscript'],
    inputArity: 'single',
    accept: PDF_IN,
    outputMime: MIME.pdf,
    async: true,
    featured: true,
  },
  aiName: 'compress_pdf',
  params: z.object({
    quality: z
      .enum(['extreme', 'recommended', 'high-quality'])
      .default('recommended')
      .describe(
        '"extreme": smallest file (72 dpi images); "recommended": good balance (150 dpi); "high-quality": light touch (300 dpi).',
      ),
    targetSizeMb: z
      .number()
      .positive()
      .optional()
      .describe(
        'Optional target size in MB. The engine tries progressively stronger settings until the file fits or options run out.',
      ),
  }),
});

registerTool({
  def: {
    id: 'repair',
    name: 'Repair PDF',
    description: 'Rebuild a damaged or non-standard PDF so it opens cleanly.',
    category: 'optimize',
    icon: 'Wrench',
    engines: ['ghostscript'],
    inputArity: 'single',
    accept: PDF_IN,
    outputMime: MIME.pdf,
    async: true,
  },
  aiName: 'repair_pdf',
  params: z.object({}),
});

registerTool({
  def: {
    id: 'ocr',
    name: 'OCR PDF',
    description: 'Recognize text in scanned documents and add an invisible, searchable text layer.',
    category: 'optimize',
    icon: 'ScanText',
    engines: ['ghostscript', 'tesseract'],
    inputArity: 'single',
    accept: PDF_IN,
    outputMime: MIME.pdf,
    async: true,
    featured: true,
  },
  aiName: 'ocr_pdf',
  params: z.object({
    language: z
      .string()
      .regex(/^[a-z]{3}(\+[a-z]{3})*$/)
      .default('eng')
      .describe('Tesseract language codes, e.g. "eng", "deu", or combined "eng+fra".'),
  }),
});

registerTool({
  def: {
    id: 'pdf-to-pdfa',
    name: 'PDF to PDF/A',
    description: 'Convert to the ISO archival format (PDF/A-2b) for long-term storage.',
    category: 'optimize',
    icon: 'Archive',
    engines: ['ghostscript'],
    inputArity: 'single',
    accept: PDF_IN,
    outputMime: MIME.pdf,
    async: true,
  },
  aiName: 'pdf_to_pdfa',
  params: z.object({}),
});

// ---------------------------------------------------------------------------
// Edit
// ---------------------------------------------------------------------------

registerTool({
  def: {
    id: 'edit-text',
    name: 'Edit PDF',
    description:
      'Open a PDF in the live editor: add or cover text, insert images and shapes — directly on the page.',
    category: 'edit',
    icon: 'PenLine',
    engines: ['pdf-lib'],
    inputArity: 'single',
    accept: PDF_IN,
    outputMime: MIME.pdf,
    async: true,
    featured: true,
  },
  aiName: 'apply_pdf_edits',
  params: z.object({
    ops: z
      .array(
        z.discriminatedUnion('type', [
          z.object({
            type: z.literal('add-text'),
            page: z.number().int().min(1),
            x: z.number().describe('PDF points from the left edge.'),
            y: z.number().describe('PDF points from the BOTTOM edge (PDF coordinates).'),
            text: z.string().min(1).max(5000),
            fontSize: z.number().min(4).max(144).default(14),
            color: hexColor.default('#1a1a1a'),
            fontFamily: z.enum(['helvetica', 'times', 'courier']).default('helvetica'),
          }),
          z.object({
            type: z.literal('whiteout'),
            page: z.number().int().min(1),
            x: z.number(),
            y: z.number(),
            width: z.number().positive(),
            height: z.number().positive(),
            color: hexColor.default('#ffffff').describe('Cover color; white mimics erasing.'),
          }),
          z.object({
            type: z.literal('add-image'),
            page: z.number().int().min(1),
            x: z.number(),
            y: z.number(),
            width: z.number().positive(),
            height: z.number().positive(),
            imageFileId: z.string().describe('Id of an uploaded PNG/JPG to place.'),
          }),
          z.object({
            type: z.literal('add-rect'),
            page: z.number().int().min(1),
            x: z.number(),
            y: z.number(),
            width: z.number().positive(),
            height: z.number().positive(),
            strokeColor: hexColor.default('#1a1a1a'),
            strokeWidth: z.number().min(0.25).max(20).default(1.5),
            fillColor: hexColor.optional(),
          }),
        ]),
      )
      .min(1)
      .max(500)
      .describe('Edit operations produced by the live editor overlay, applied in order.'),
  }),
});

registerTool({
  def: {
    id: 'add-page-numbers',
    name: 'Add Page Numbers',
    description: 'Stamp page numbers in the position and format you want.',
    category: 'edit',
    icon: 'ListOrdered',
    engines: ['pdf-lib'],
    inputArity: 'single',
    accept: PDF_IN,
    outputMime: MIME.pdf,
    async: true,
  },
  aiName: 'add_page_numbers',
  params: z.object({
    position: z
      .enum(['bottom-center', 'bottom-right', 'bottom-left', 'top-center', 'top-right', 'top-left'])
      .default('bottom-center'),
    format: z
      .enum(['n', 'n-of-total', 'page-n', 'page-n-of-total'])
      .default('n')
      .describe('"n" → "3"; "n-of-total" → "3 / 12"; "page-n" → "Page 3"; "page-n-of-total" → "Page 3 of 12".'),
    startAt: z.number().int().min(1).default(1).describe('Number printed on the first stamped page.'),
    pages: pageRange.default('all'),
    fontSize: z.number().min(6).max(36).default(11),
  }),
});

registerTool({
  def: {
    id: 'watermark',
    name: 'Watermark PDF',
    description: 'Stamp text or an image over every page — diagonal, centered, or tiled.',
    category: 'edit',
    icon: 'Stamp',
    engines: ['pdf-lib'],
    inputArity: 'single',
    accept: PDF_IN,
    outputMime: MIME.pdf,
    async: true,
  },
  aiName: 'watermark_pdf',
  params: z
    .object({
      text: z.string().min(1).max(120).optional().describe('Watermark text, e.g. "CONFIDENTIAL".'),
      imageFileId: z.string().optional().describe('Alternative: id of an uploaded PNG/JPG watermark.'),
      opacity: z.number().min(0.05).max(1).default(0.25),
      rotation: z.number().min(-90).max(90).default(-45).describe('Degrees; -45 is the classic diagonal.'),
      fontSize: z.number().min(8).max(144).default(48),
      color: hexColor.default('#d4183d'),
      layout: z.enum(['center', 'tile']).default('center'),
      pages: pageRange.default('all'),
    })
    .refine((v) => !!v.text || !!v.imageFileId, {
      message: 'Provide either text or imageFileId',
    }),
});

registerTool({
  def: {
    id: 'fill-forms',
    name: 'Fill PDF Forms',
    description: 'Fill AcroForm fields — text boxes, checkboxes, dropdowns — and optionally flatten.',
    category: 'edit',
    icon: 'TextCursorInput',
    engines: ['pdf-lib'],
    inputArity: 'single',
    accept: PDF_IN,
    outputMime: MIME.pdf,
    async: true,
  },
  aiName: 'fill_pdf_form',
  params: z.object({
    fields: z
      .record(z.string(), z.union([z.string(), z.boolean()]))
      .describe('Field name → value. Booleans toggle checkboxes; strings fill text/choice fields.'),
    flatten: z
      .boolean()
      .default(false)
      .describe('true: bake values in so the form is no longer editable.'),
  }),
});

registerTool({
  def: {
    id: 'compare',
    name: 'Compare PDFs',
    description: 'Diff two PDFs — see changed text and pages side by side.',
    category: 'edit',
    icon: 'GitCompare',
    engines: ['pdfjs'],
    inputArity: 'pair',
    accept: PDF_IN,
    outputMime: 'application/json',
    async: true,
  },
  aiName: 'compare_pdfs',
  params: z.object({
    mode: z
      .enum(['text', 'visual'])
      .default('text')
      .describe('"text": word-level text diff; "visual": per-page pixel difference score.'),
  }),
});

// ---------------------------------------------------------------------------
// Security
// ---------------------------------------------------------------------------

registerTool({
  def: {
    id: 'protect',
    name: 'Protect PDF',
    description: 'Encrypt with a password (AES-256) and set permissions.',
    category: 'security',
    icon: 'Lock',
    engines: ['qpdf'],
    inputArity: 'single',
    accept: PDF_IN,
    outputMime: MIME.pdf,
    async: true,
    featured: true,
  },
  aiName: 'protect_pdf',
  params: z.object({
    password: z.string().min(1).max(128).describe('Password required to open the document.'),
    allowPrinting: z.boolean().default(true),
    allowCopying: z.boolean().default(false),
    allowModification: z.boolean().default(false),
  }),
});

registerTool({
  def: {
    id: 'unlock',
    name: 'Unlock PDF',
    description: 'Remove password protection from a PDF you have the password for.',
    category: 'security',
    icon: 'LockOpen',
    engines: ['qpdf'],
    inputArity: 'single',
    accept: PDF_IN,
    outputMime: MIME.pdf,
    async: true,
  },
  aiName: 'unlock_pdf',
  params: z.object({
    password: z.string().max(128).default('').describe('The document password. Empty if only owner-locked.'),
  }),
});

registerTool({
  def: {
    id: 'sign',
    name: 'Sign PDF',
    description: 'Place a drawn, typed, or uploaded signature onto the document.',
    category: 'security',
    icon: 'Signature',
    engines: ['pdf-lib'],
    inputArity: 'single',
    accept: PDF_IN,
    outputMime: MIME.pdf,
    async: true,
  },
  aiName: 'sign_pdf',
  params: z
    .object({
      signatureImageFileId: z
        .string()
        .optional()
        .describe('Id of an uploaded signature image (PNG with transparency works best).'),
      signatureText: z
        .string()
        .max(80)
        .optional()
        .describe('Alternative: typed signature rendered in a script style.'),
      page: z
        .union([z.number().int().min(1), z.literal('last')])
        .default('last')
        .describe('Page to sign; "last" is the usual choice.'),
      x: z.number().min(0).max(100).default(62).describe('Left position, % of page width.'),
      y: z.number().min(0).max(100).default(12).describe('Bottom position, % of page height.'),
      widthPercent: z.number().min(5).max(90).default(28).describe('Signature width, % of page width.'),
    })
    .refine((v) => !!v.signatureImageFileId || !!v.signatureText, {
      message: 'Provide a signature image or signature text',
    }),
});

registerTool({
  def: {
    id: 'redact',
    name: 'Redact PDF',
    description: 'Permanently black out areas or search terms. Output is rasterized so text cannot be recovered.',
    category: 'security',
    icon: 'EyeOff',
    engines: ['pdfjs', 'ghostscript', 'sharp'],
    inputArity: 'single',
    accept: PDF_IN,
    outputMime: MIME.pdf,
    async: true,
  },
  aiName: 'redact_pdf',
  params: z
    .object({
      searchTerms: z
        .array(z.string().min(1).max(200))
        .max(50)
        .optional()
        .describe('Every occurrence of these terms is located and blacked out.'),
      areas: z
        .array(
          z.object({
            page: z.number().int().min(1),
            x: z.number().min(0).max(100).describe('% from left'),
            y: z.number().min(0).max(100).describe('% from top'),
            width: z.number().positive().max(100),
            height: z.number().positive().max(100),
          }),
        )
        .max(500)
        .optional()
        .describe('Manual rectangles to black out, in % of page dimensions.'),
    })
    .refine((v) => (v.searchTerms?.length ?? 0) + (v.areas?.length ?? 0) > 0, {
      message: 'Provide searchTerms and/or areas',
    }),
});

// ---------------------------------------------------------------------------
// Convert to PDF
// ---------------------------------------------------------------------------

registerTool({
  def: {
    id: 'jpg-to-pdf',
    name: 'JPG to PDF',
    description: 'Turn images (JPG, PNG, WEBP, TIFF) into a single PDF.',
    category: 'convert-to-pdf',
    icon: 'Images',
    engines: ['pdf-lib', 'sharp'],
    inputArity: 'multiple',
    accept: IMAGE_IN,
    outputMime: MIME.pdf,
    async: true,
    featured: true,
  },
  aiName: 'images_to_pdf',
  params: z.object({
    pageSize: z.enum(['auto', 'a4', 'letter']).default('auto').describe('"auto" sizes each page to its image.'),
    orientation: z.enum(['auto', 'portrait', 'landscape']).default('auto'),
    marginPt: z.number().min(0).max(144).default(0).describe('Margin in PDF points (72 pt = 1 inch).'),
  }),
});

registerTool({
  def: {
    id: 'scan-to-pdf',
    name: 'Scan to PDF',
    description: 'Camera photos of documents → cleaned-up, high-contrast PDF scans.',
    category: 'convert-to-pdf',
    icon: 'ScanLine',
    engines: ['pdf-lib', 'sharp'],
    inputArity: 'multiple',
    accept: IMAGE_IN,
    outputMime: MIME.pdf,
    async: true,
  },
  aiName: 'scan_to_pdf',
  params: z.object({
    enhance: z
      .enum(['document', 'photo', 'grayscale', 'black-and-white'])
      .default('document')
      .describe('"document": boost contrast + normalize lighting; "black-and-white": crisp 1-bit look.'),
    pageSize: z.enum(['a4', 'letter']).default('a4'),
  }),
});

registerTool({
  def: {
    id: 'word-to-pdf',
    name: 'Word to PDF',
    description: 'Convert DOC/DOCX to PDF with layout preserved.',
    category: 'convert-to-pdf',
    icon: 'FileText',
    engines: ['libreoffice'],
    inputArity: 'single',
    accept: [
      'application/msword',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    ],
    outputMime: MIME.pdf,
    async: true,
    featured: true,
  },
  aiName: 'word_to_pdf',
  params: z.object({}),
});

registerTool({
  def: {
    id: 'excel-to-pdf',
    name: 'Excel to PDF',
    description: 'Convert XLS/XLSX spreadsheets to PDF.',
    category: 'convert-to-pdf',
    icon: 'Table',
    engines: ['libreoffice'],
    inputArity: 'single',
    accept: [
      'application/vnd.ms-excel',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    ],
    outputMime: MIME.pdf,
    async: true,
  },
  aiName: 'excel_to_pdf',
  params: z.object({}),
});

registerTool({
  def: {
    id: 'powerpoint-to-pdf',
    name: 'PowerPoint to PDF',
    description: 'Convert PPT/PPTX presentations to PDF.',
    category: 'convert-to-pdf',
    icon: 'Presentation',
    engines: ['libreoffice'],
    inputArity: 'single',
    accept: [
      'application/vnd.ms-powerpoint',
      'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    ],
    outputMime: MIME.pdf,
    async: true,
  },
  aiName: 'powerpoint_to_pdf',
  params: z.object({}),
});

registerTool({
  def: {
    id: 'html-to-pdf',
    name: 'HTML to PDF',
    description: 'Convert an uploaded HTML file to PDF, rendered by a real browser.',
    category: 'convert-to-pdf',
    icon: 'Globe',
    engines: ['chromium'],
    inputArity: 'single',
    accept: ['text/html'],
    outputMime: MIME.pdf,
    async: true,
  },
  aiName: 'html_to_pdf',
  params: z.object({
    pageSize: z.enum(['a4', 'letter']).default('a4').describe('Paper size for the PDF.'),
    orientation: z
      .enum(['portrait', 'landscape'])
      .default('portrait')
      .describe('Page orientation. Use landscape for wide tables or dashboards.'),
    marginMm: z
      .number()
      .min(0)
      .max(50)
      .default(10)
      .describe('Page margin in millimetres. Use 0 for edge-to-edge designs.'),
    printBackground: z
      .boolean()
      .default(true)
      .describe('Include background colours and images, as seen on screen.'),
  }),
});

// ---------------------------------------------------------------------------
// Convert from PDF
// ---------------------------------------------------------------------------

registerTool({
  def: {
    id: 'pdf-to-word',
    name: 'PDF to Word',
    description: 'Extract a PDF’s text into an editable Word document.',
    category: 'convert-from-pdf',
    icon: 'FileType2',
    engines: ['pdfjs'],
    inputArity: 'single',
    accept: PDF_IN,
    outputMime: MIME.docx,
    async: true,
    featured: true,
  },
  aiName: 'pdf_to_word',
  params: z.object({}),
});

registerTool({
  def: {
    id: 'pdf-to-excel',
    name: 'PDF to Excel',
    description: 'Pull a PDF’s text, page by page, into an XLSX spreadsheet.',
    category: 'convert-from-pdf',
    icon: 'Sheet',
    engines: ['pdfjs'],
    inputArity: 'single',
    accept: PDF_IN,
    outputMime: MIME.xlsx,
    async: true,
  },
  aiName: 'pdf_to_excel',
  params: z.object({}),
});

registerTool({
  def: {
    id: 'pdf-to-powerpoint',
    name: 'PDF to PowerPoint',
    description: 'Turn PDF pages into PPTX slides with editable text.',
    category: 'convert-from-pdf',
    icon: 'MonitorPlay',
    engines: ['pdfjs'],
    inputArity: 'single',
    accept: PDF_IN,
    outputMime: MIME.pptx,
    async: true,
  },
  aiName: 'pdf_to_powerpoint',
  params: z.object({}),
});

registerTool({
  def: {
    id: 'pdf-to-jpg',
    name: 'PDF to JPG',
    description: 'Render each page as a high-resolution JPG or PNG image.',
    category: 'convert-from-pdf',
    icon: 'Image',
    engines: ['ghostscript'],
    inputArity: 'single',
    accept: PDF_IN,
    outputMime: MIME.zip,
    async: true,
    featured: true,
  },
  aiName: 'pdf_to_images',
  params: z.object({
    format: z.enum(['jpg', 'png']).default('jpg'),
    dpi: z.number().int().min(72).max(600).default(150).describe('Render resolution; 150 is crisp for screens, 300 for print.'),
    pages: pageRange.default('all'),
  }),
});
