import { nanoid } from 'nanoid';

/**
 * Filename handling. Uploaded names are display-only; on disk every file gets
 * a generated name, so path traversal, reserved device names (CON, NUL…),
 * unicode tricks and duplicate names simply cannot reach the filesystem.
 */

/** Name used on disk: 16-char nanoid + extension derived from sniffed type. */
export function generateStoredName(ext: string): string {
  const safeExt = ext.replace(/[^a-z0-9]/gi, '').toLowerCase() || 'bin';
  return `${nanoid(16)}.${safeExt}`;
}

const CONTROL_CHARS = new RegExp('[\\u0000-\\u001f\\u007f]', 'g');
const NON_ASCII = new RegExp('[^\\u0020-\\u007e]', 'g');

/**
 * Cleans a user-supplied name for *display* and for the download
 * Content-Disposition header. Never used to address the filesystem.
 */
export function sanitizeDisplayName(name: string, maxLength = 180): string {
  const cleaned = name
    .replace(/[/\\]/g, '_') // path separators
    .replace(CONTROL_CHARS, '')
    .replace(/^\.+/, '') // leading dots
    .trim();
  if (!cleaned) return 'file';
  if (cleaned.length <= maxLength) return cleaned;
  // Preserve the extension when truncating.
  const dot = cleaned.lastIndexOf('.');
  if (dot > 0 && cleaned.length - dot <= 10) {
    const ext = cleaned.slice(dot);
    return cleaned.slice(0, maxLength - ext.length) + ext;
  }
  return cleaned.slice(0, maxLength);
}

/** RFC 6266 / 5987 Content-Disposition with a safe ASCII fallback. */
export function contentDisposition(filename: string): string {
  const display = sanitizeDisplayName(filename);
  const ascii = display.replace(NON_ASCII, '_').replace(/"/g, "'");
  const encoded = encodeURIComponent(display).replace(/['()]/g, (c) =>
    '%' + c.charCodeAt(0).toString(16).toUpperCase(),
  );
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encoded}`;
}
