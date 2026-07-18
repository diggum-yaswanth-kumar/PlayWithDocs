import type { AttachmentKind } from '@/types/ai';

/**
 * Content sniffing. The client-supplied MIME type and filename are treated as
 * claims, never as truth: the real type is derived from magic bytes, and the
 * extension we store is derived from the sniffed type.
 */

export interface SniffedType {
  mime: string;
  ext: string;
  kind: AttachmentKind;
}

function startsWith(buf: Buffer, bytes: number[], offset = 0): boolean {
  if (buf.length < offset + bytes.length) return false;
  return bytes.every((b, i) => buf[offset + i] === b);
}

const OFFICE_ZIP_CLAIMS: Record<string, SniffedType> = {
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': {
    mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    ext: 'docx',
    kind: 'word',
  },
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': {
    mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    ext: 'xlsx',
    kind: 'excel',
  },
  'application/vnd.openxmlformats-officedocument.presentationml.presentation': {
    mime: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    ext: 'pptx',
    kind: 'powerpoint',
  },
};

const LEGACY_OFFICE_CLAIMS: Record<string, SniffedType> = {
  'application/msword': { mime: 'application/msword', ext: 'doc', kind: 'word' },
  'application/vnd.ms-excel': {
    mime: 'application/vnd.ms-excel',
    ext: 'xls',
    kind: 'excel',
  },
  'application/vnd.ms-powerpoint': {
    mime: 'application/vnd.ms-powerpoint',
    ext: 'ppt',
    kind: 'powerpoint',
  },
};

/** Extension-based fallback claims for zip/CFB containers. */
const EXT_TO_OFFICE: Record<string, string> = {
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  doc: 'application/msword',
  xls: 'application/vnd.ms-excel',
  ppt: 'application/vnd.ms-powerpoint',
};

/**
 * Sniffs a buffer. `claimedMime`/`claimedExt` are only consulted to
 * disambiguate container formats (OOXML and legacy Office files are zip/CFB
 * archives — telling a .docx from a .xlsx requires unzipping, which we avoid;
 * instead the claim narrows the container to a specific allowed Office type).
 * Returns null for anything unrecognized — the upload is then rejected.
 */
export function sniffType(
  buf: Buffer,
  claimedMime: string,
  claimedExt: string,
): SniffedType | null {
  // PDF: "%PDF"
  if (startsWith(buf, [0x25, 0x50, 0x44, 0x46])) {
    return { mime: 'application/pdf', ext: 'pdf', kind: 'pdf' };
  }
  // PNG
  if (startsWith(buf, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) {
    return { mime: 'image/png', ext: 'png', kind: 'image' };
  }
  // JPEG
  if (startsWith(buf, [0xff, 0xd8, 0xff])) {
    return { mime: 'image/jpeg', ext: 'jpg', kind: 'image' };
  }
  // WEBP: "RIFF" .... "WEBP"
  if (
    startsWith(buf, [0x52, 0x49, 0x46, 0x46]) &&
    startsWith(buf, [0x57, 0x45, 0x42, 0x50], 8)
  ) {
    return { mime: 'image/webp', ext: 'webp', kind: 'image' };
  }
  // TIFF: "II*\0" or "MM\0*"
  if (
    startsWith(buf, [0x49, 0x49, 0x2a, 0x00]) ||
    startsWith(buf, [0x4d, 0x4d, 0x00, 0x2a])
  ) {
    return { mime: 'image/tiff', ext: 'tiff', kind: 'image' };
  }
  // ZIP container: "PK\x03\x04" — OOXML or plain zip.
  if (startsWith(buf, [0x50, 0x4b, 0x03, 0x04])) {
    const claim = OFFICE_ZIP_CLAIMS[claimedMime] ?? OFFICE_ZIP_CLAIMS[EXT_TO_OFFICE[claimedExt] ?? ''];
    if (claim) return claim;
    return { mime: 'application/zip', ext: 'zip', kind: 'archive' };
  }
  // CFB container (legacy Office): D0 CF 11 E0 A1 B1 1A E1
  if (startsWith(buf, [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1])) {
    const claim =
      LEGACY_OFFICE_CLAIMS[claimedMime] ??
      LEGACY_OFFICE_CLAIMS[EXT_TO_OFFICE[claimedExt] ?? ''];
    return claim ?? null;
  }

  // Text-like: no magic bytes. Accept only if it decodes as text (no NULs in
  // the first 8KB) AND the claim is a text type we allow.
  const textMimes: Record<string, SniffedType> = {
    'text/plain': { mime: 'text/plain', ext: 'txt', kind: 'text' },
    'text/csv': { mime: 'text/csv', ext: 'csv', kind: 'text' },
    'text/html': { mime: 'text/html', ext: 'html', kind: 'text' },
  };
  const byExt: Record<string, string> = {
    txt: 'text/plain',
    csv: 'text/csv',
    html: 'text/html',
    htm: 'text/html',
  };
  const textClaim = textMimes[claimedMime] ?? textMimes[byExt[claimedExt] ?? ''];
  if (textClaim) {
    const head = buf.subarray(0, 8192);
    if (!head.includes(0)) return textClaim;
  }

  return null;
}
