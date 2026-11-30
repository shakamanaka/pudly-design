// Verifies image-bank/files against image-bank/manifest.json and re-downloads any missing or mismatched file.
// Usage: npm run image-bank:fetch. Exits non-zero if any file cannot be produced and verified.
import { stat, readFile } from 'node:fs/promises';
import path from 'node:path';
import {
  FILES_DIR, sha256, sleep, isJpeg, downloadJpeg, atomicWrite, readManifest,
} from './lib.mjs';

const DOWNLOAD_GAP_MS = 300;

async function localOk(entry) {
  const dest = path.join(FILES_DIR, entry.file);
  try {
    const info = await stat(dest);
    if (!info.isFile()) return false;
    const buf = await readFile(dest);
    return isJpeg(buf) && sha256(buf) === entry.sha256;
  } catch {
    return false;
  }
}

async function main() {
  const manifest = await readManifest();
  const failures = [];
  let fetched = 0;
  let ok = 0;

  for (const entry of manifest.images) {
    if (await localOk(entry)) { ok++; continue; }
    if (fetched > 0) await sleep(DOWNLOAD_GAP_MS);
    fetched++;
    try {
      const buf = await downloadJpeg(entry.downloadUrl);
      const digest = sha256(buf);
      if (digest !== entry.sha256) throw new Error(`sha256 mismatch (got ${digest.slice(0, 12)}…)`);
      // Atomic: temp file in the same folder, renamed only after verification.
      await atomicWrite(path.join(FILES_DIR, entry.file), buf);
      ok++;
      console.log(`fetched ${entry.id}`);
    } catch (err) {
      failures.push({ id: entry.id, reason: err.message });
      console.error(`FAILED ${entry.id}: ${err.message}`);
    }
  }

  console.log(`\nVerified ${ok} of ${manifest.images.length}; downloaded ${fetched}; failures ${failures.length}`);
  if (failures.length) {
    console.error('Failed ids: ' + failures.map((f) => f.id).join(', '));
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
