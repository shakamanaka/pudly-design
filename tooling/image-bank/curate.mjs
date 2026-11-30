// Applies the human review in curation.json to image-bank/manifest.json: drops excluded entries (and their files),
// replaces alt text and adds tags. Idempotent. Usage: npm run image-bank:curate
import path from 'node:path';
import { readFile, unlink } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { FILES_DIR, CONTACT_SHEET_PATH, atomicWrite, readManifest, writeManifest } from './lib.mjs';
import { renderContactSheet } from './build.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const curation = JSON.parse(await readFile(path.join(here, 'curation.json'), 'utf8'));
const manifest = await readManifest();
const excluded = new Set(Object.keys(curation.exclude ?? {}));
const kept = [];
for (const entry of manifest.images) {
  if (excluded.has(entry.id)) { await unlink(path.join(FILES_DIR, entry.file)).catch(() => {}); continue; }
  const review = curation.images?.[entry.id];
  if (review?.alt) entry.alt = review.alt;
  if (review?.tags) entry.tags = [...new Set([...entry.tags, ...review.tags])].slice(0, 12);
  kept.push(entry);
}
const unreviewed = kept.filter((entry) => !curation.images?.[entry.id]).map((entry) => entry.id);
manifest.images = kept;
manifest.reviewedAt = new Date().toISOString().slice(0, 10);
await writeManifest(manifest);
await atomicWrite(CONTACT_SHEET_PATH, Buffer.from(renderContactSheet(manifest), 'utf8'));
console.log(`Kept ${kept.length}, excluded ${manifest.images.length === kept.length ? excluded.size : 0}. Unreviewed: ${unreviewed.join(', ') || 'none'}`);
