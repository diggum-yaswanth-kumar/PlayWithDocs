import fs from 'node:fs/promises';
import path from 'node:path';

import JSZip from 'jszip';

/** Bundles generated files into a zip inside the job's work directory. */
export async function zipFiles(
  workDir: string,
  zipName: string,
  files: { path: string; name: string }[],
): Promise<string> {
  const zip = new JSZip();
  for (const file of files) {
    zip.file(file.name, await fs.readFile(file.path));
  }
  const buffer = await zip.generateAsync({
    type: 'nodebuffer',
    compression: 'DEFLATE',
    compressionOptions: { level: 6 },
  });

  const out = path.join(workDir, zipName);
  await fs.writeFile(out, buffer);
  return out;
}
