import dns from 'node:dns/promises';
import fs from 'node:fs/promises';
import net from 'node:net';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

import { getBinary } from '@/lib/binaries';
import { attachHandler, type ToolRunContext } from '@/lib/tools/registry';
import { formatBytes } from '@/lib/utils';
import { splitExtension } from '@/lib/utils';

/**
 * HTML → PDF through headless Chromium.
 *
 * LibreOffice Writer/Web was the previous engine and is simply not a browser:
 * no flexbox, no grid, no web fonts, no JavaScript. Any real-world page came
 * out as unstyled text. Chromium renders exactly what a user would see.
 *
 * SECURITY: we are rendering UNTRUSTED HTML on the server, which turns the
 * renderer into a confused deputy. Two attacks matter and both are blocked
 * below by request interception:
 *   1. Local file read — `<iframe src="file:///etc/passwd">` would paint the
 *      file's contents straight into the returned PDF.
 *   2. SSRF — `<img src="http://169.254.169.254/...">` reaches cloud metadata
 *      and other services on the private network the browser can see.
 * Only the uploaded document itself may load over file://, and every other
 * request must be http(s) to a public address.
 */

const PDF = 'application/pdf';

function baseName(name: string): string {
  return splitExtension(name)[0];
}

/** True for loopback, link-local, and RFC1918-style addresses. */
function isPrivateAddress(ip: string): boolean {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split('.').map(Number) as [number, number];
    if (a === 10 || a === 127 || a === 0) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    // 169.254.0.0/16 — link-local, includes the cloud metadata endpoint.
    if (a === 169 && b === 254) return true;
    if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
    return false;
  }
  const lower = ip.toLowerCase();
  if (lower === '::1' || lower === '::') return true;
  if (lower.startsWith('fe80') || lower.startsWith('fc') || lower.startsWith('fd')) return true;
  // IPv4-mapped IPv6, e.g. ::ffff:127.0.0.1
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(lower);
  return mapped ? isPrivateAddress(mapped[1]!) : false;
}

async function resolvesToPrivate(hostname: string): Promise<boolean> {
  if (net.isIP(hostname)) return isPrivateAddress(hostname);
  if (/^localhost$/i.test(hostname) || hostname.endsWith('.localhost')) return true;
  try {
    const records = await dns.lookup(hostname, { all: true });
    // Any private answer disqualifies the host — a DNS-rebinding record can
    // return both a public and a private address.
    return records.some((r) => isPrivateAddress(r.address));
  } catch {
    return true; // unresolvable — refuse rather than let the browser retry
  }
}

attachHandler<{
  pageSize: 'a4' | 'letter';
  orientation: 'portrait' | 'landscape';
  marginMm: number;
  printBackground: boolean;
}>('html-to-pdf', async (ctx: ToolRunContext, params) => {
  const executablePath = await getBinary('chromium');
  if (!executablePath) {
    throw new Error(
      'Chromium is not installed on the server, so HTML cannot be rendered. Install it (the Docker image bundles it) and try again.',
    );
  }

  const puppeteer = await import('puppeteer-core');
  const input = ctx.inputPaths[0]!;
  const documentUrl = pathToFileURL(input).href;

  await ctx.report(20, 'Starting the browser');
  const browser = await puppeteer.launch({
    executablePath,
    headless: true,
    args: [
      // The container runs as root and has no user namespaces; without this
      // Chromium refuses to start. The sandbox loss is mitigated by the
      // request filtering below plus the job's own temp-dir isolation.
      '--no-sandbox',
      '--disable-setuid-sandbox',
      // /dev/shm is tiny in containers; Chromium crashes on bigger pages.
      '--disable-dev-shm-usage',
      '--disable-gpu',
      '--hide-scrollbars',
      // Memory trimming. A 512 MB instance (Render's free tier) also hosts
      // Next.js and the worker, so Chromium must stay lean or the whole
      // container is OOM-killed mid-job.
      '--disable-extensions',
      '--disable-background-networking',
      '--disable-background-timer-throttling',
      '--disable-breakpad',
      '--disable-sync',
      '--no-first-run',
      '--no-default-browser-check',
      '--js-flags=--max-old-space-size=256',
    ],
  });

  try {
    const page = await browser.newPage();
    await page.setJavaScriptEnabled(true);

    const blocked: string[] = [];
    await page.setRequestInterception(true);
    page.on('request', (request) => {
      void (async () => {
        try {
          const url = request.url();
          if (url === documentUrl) return void request.continue();

          let parsed: URL;
          try {
            parsed = new URL(url);
          } catch {
            return void request.abort();
          }

          if (parsed.protocol === 'data:' || parsed.protocol === 'blob:') {
            return void request.continue();
          }
          if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
            // file://, ftp://, chrome-extension:// … — never for sub-resources.
            blocked.push(parsed.protocol);
            return void request.abort();
          }
          if (await resolvesToPrivate(parsed.hostname)) {
            blocked.push(parsed.hostname);
            return void request.abort();
          }
          request.continue();
        } catch {
          request.abort().catch(() => undefined);
        }
      })();
    });

    await ctx.report(45, 'Rendering the page');
    // `networkidle0` waits for web fonts and lazy assets so they appear in the
    // PDF; the timeout keeps a hostile page from hanging the worker forever.
    await page.goto(documentUrl, { waitUntil: 'networkidle0', timeout: 60_000 });
    // Give webfont swap a moment so text isn't captured in the fallback face.
    await page.evaluate(() => document.fonts?.ready).catch(() => undefined);

    await ctx.report(75, 'Writing PDF');
    const margin = `${params.marginMm}mm`;
    const buffer = await page.pdf({
      format: params.pageSize === 'letter' ? 'Letter' : 'A4',
      landscape: params.orientation === 'landscape',
      printBackground: params.printBackground,
      margin: { top: margin, right: margin, bottom: margin, left: margin },
      // Honour the page's own @page/print CSS rather than overriding it.
      preferCSSPageSize: true,
    });

    const name = `${baseName(ctx.inputNames[0]!)}.pdf`;
    const out = path.join(ctx.workDir, name);
    await fs.writeFile(out, buffer);

    const uniqueBlocked = [...new Set(blocked)];
    return {
      outputs: [{ path: out, name, mime: PDF }],
      summary:
        `Rendered with Chromium — ${formatBytes(buffer.length)}` +
        (uniqueBlocked.length
          ? ` (blocked ${uniqueBlocked.length} unsafe resource request${uniqueBlocked.length === 1 ? '' : 's'})`
          : ''),
    };
  } finally {
    await browser.close().catch(() => undefined);
  }
});

export const BROWSER_HANDLERS_LOADED = true;
