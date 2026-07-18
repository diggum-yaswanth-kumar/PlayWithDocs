import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

import type { ToolEngine } from '@/types';

const execFileAsync = promisify(execFile);

/**
 * External binary discovery.
 *
 * A binary counts as available ONLY if executing it with a version flag
 * produces output matching its expected signature. Name matching alone is
 * dangerously wrong: on Windows, `C:\WINDOWS\system32\convert.exe` is the
 * FAT→NTFS volume converter, not ImageMagick. For the same reason `magick`
 * is the only accepted ImageMagick entrypoint — never bare `convert`.
 *
 * Results are cached for the process lifetime. Tools whose engine is missing
 * are shown as unavailable in the UI and omitted from the AI's tool schema.
 */

interface BinarySpec {
  /** Env var that pins an explicit path, e.g. GHOSTSCRIPT_PATH. */
  envVar: string;
  /** Candidate commands/paths, tried in order. */
  candidates: string[];
  /** Args that make the binary print its version. */
  versionArgs: string[];
  /** Signature that must appear in stdout+stderr. */
  expect: RegExp;
}

export type BinaryName =
  | 'libreoffice'
  | 'ghostscript'
  | 'imagemagick'
  | 'tesseract'
  | 'qpdf'
  | 'chromium';

const win = process.platform === 'win32';

const SPECS: Record<BinaryName, BinarySpec> = {
  libreoffice: {
    envVar: 'LIBREOFFICE_PATH',
    candidates: [
      'soffice',
      ...(win
        ? [
            'C:\\Program Files\\LibreOffice\\program\\soffice.exe',
            'C:\\Program Files (x86)\\LibreOffice\\program\\soffice.exe',
          ]
        : ['libreoffice']),
    ],
    versionArgs: ['--version'],
    expect: /libreoffice/i,
  },
  ghostscript: {
    envVar: 'GHOSTSCRIPT_PATH',
    candidates: win ? ['gswin64c', 'gswin32c', 'gs'] : ['gs'],
    versionArgs: ['-v'],
    expect: /ghostscript/i,
  },
  imagemagick: {
    envVar: 'IMAGEMAGICK_PATH',
    // Never 'convert': see module comment.
    candidates: ['magick'],
    versionArgs: ['--version'],
    expect: /imagemagick/i,
  },
  tesseract: {
    envVar: 'TESSERACT_PATH',
    candidates: [
      'tesseract',
      ...(win ? ['C:\\Program Files\\Tesseract-OCR\\tesseract.exe'] : []),
    ],
    versionArgs: ['--version'],
    expect: /tesseract/i,
  },
  qpdf: {
    envVar: 'QPDF_PATH',
    candidates: ['qpdf'],
    versionArgs: ['--version'],
    expect: /qpdf/i,
  },
  chromium: {
    envVar: 'CHROMIUM_PATH',
    candidates: [
      'chromium',
      'chromium-browser',
      'google-chrome',
      ...(win
        ? [
            'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
            'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
          ]
        : ['/usr/bin/chromium']),
    ],
    versionArgs: ['--version'],
    // Chrome, Chromium and Edge all print "<Name> <version>" and all speak CDP.
    expect: /chrom|edge/i,
  },
};

const cache = new Map<BinaryName, string | null>();

/**
 * Expands a bare command name to its absolute path.
 *
 * `execFile` happily resolves a bare name through PATH, but not every consumer
 * does — puppeteer's `executablePath` requires a real path and fails with
 * "Browser was not found" when handed `chromium`. Resolving once here keeps
 * that class of bug out of the callers.
 */
async function toAbsolute(command: string): Promise<string> {
  if (command.includes('/') || command.includes('\\')) return command;
  try {
    const { stdout } = await execFileAsync(
      win ? 'where' : 'sh',
      win ? [command] : ['-c', `command -v ${command}`],
      { timeout: 5_000, windowsHide: true },
    );
    const resolved = stdout.split(/\r?\n/).find((line) => line.trim());
    return resolved?.trim() || command;
  } catch {
    return command; // PATH lookup failed; the bare name still works for execFile
  }
}

async function probe(spec: BinarySpec): Promise<string | null> {
  const pinned = process.env[spec.envVar]?.trim();
  const candidates = pinned ? [pinned, ...spec.candidates] : spec.candidates;

  for (const candidate of candidates) {
    try {
      const { stdout, stderr } = await execFileAsync(candidate, spec.versionArgs, {
        timeout: 10_000,
        windowsHide: true,
      });
      if (spec.expect.test(`${stdout}\n${stderr}`)) return await toAbsolute(candidate);
    } catch {
      // Not present / not executable / wrong binary — try the next candidate.
    }
  }
  return null;
}

/** Resolved command for a binary, or null if genuinely unavailable. */
export async function getBinary(name: BinaryName): Promise<string | null> {
  if (!cache.has(name)) cache.set(name, await probe(SPECS[name]));
  return cache.get(name) ?? null;
}

/** Availability of every engine, JS engines included. Used by the registry. */
export async function checkEngines(): Promise<Record<ToolEngine, boolean>> {
  const [libreoffice, ghostscript, imagemagick, tesseract, qpdf, chromium] =
    await Promise.all([
      getBinary('libreoffice'),
      getBinary('ghostscript'),
      getBinary('imagemagick'),
      getBinary('tesseract'),
      getBinary('qpdf'),
      getBinary('chromium'),
    ]);

  return {
    'pdf-lib': true,
    pdfjs: true,
    sharp: true,
    libreoffice: libreoffice !== null,
    ghostscript: ghostscript !== null,
    imagemagick: imagemagick !== null,
    tesseract: tesseract !== null,
    qpdf: qpdf !== null,
    chromium: chromium !== null,
  };
}

/** Test hook: forget probe results so the next call re-detects. */
export function resetBinaryCache(): void {
  cache.clear();
}
