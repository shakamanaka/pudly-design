// Shared helpers for the curated CC0 image bank (Node ESM, no dependencies).
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { readFile, rename, unlink, writeFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
export const ROOT = path.resolve(here, '..', '..');
export const BANK_DIR = path.join(ROOT, 'image-bank');
export const FILES_DIR = path.join(BANK_DIR, 'files');
export const MANIFEST_PATH = path.join(BANK_DIR, 'manifest.json');
export const CONTACT_SHEET_PATH = path.join(BANK_DIR, 'contact-sheet.html');
export const USER_AGENT = 'Pudly-image-bank/0.1';
export const MAX_BYTES = 1.5 * 1024 * 1024;
export const DOWNLOAD_HOST = 'cdn.stocksnap.io';

export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export function isJpeg(buf) {
  return buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
}

// Reads pixel width/height from the first SOFn marker of a JPEG.
export function jpegSize(buf) {
  let i = 2;
  while (i + 4 <= buf.length) {
    if (buf[i] !== 0xff) { i++; continue; }
    const m = buf[i + 1];
    if (m === 0xff) { i++; continue; }
    if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) {
      if (i + 9 > buf.length) return null;
      return { width: buf.readUInt16BE(i + 7), height: buf.readUInt16BE(i + 5) };
    }
    if (m === 0xd8 || m === 0x01 || (m >= 0xd0 && m <= 0xd7)) { i += 2; continue; }
    if (m === 0xd9 || m === 0xda) return null;
    i += 2 + buf.readUInt16BE(i + 2);
  }
  return null;
}

export const sha256 = (buf) => createHash('sha256').update(buf).digest('hex');

export function orientationOf(width, height) {
  const r = width / height;
  if (r > 1.15) return 'landscape';
  if (r < 0.87) return 'portrait';
  return 'square';
}

// Average-ish color: resample the image to 1x1 with macOS sips, read the BMP pixel.
// Returns "#rrggbb" or null when sips is unavailable.
export function dominantColor(filePath) {
  const out = path.join(path.dirname(filePath), `.dom-${process.pid}-${path.basename(filePath)}.bmp`);
  try {
    execFileSync('sips', ['-s', 'format', 'bmp', '-z', '1', '1', filePath, '--out', out], { stdio: 'ignore' });
    const bmp = readFileSync(out);
    const off = bmp.readUInt32LE(10);
    const b = bmp[off], g = bmp[off + 1], r = bmp[off + 2];
    return '#' + [r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('');
  } catch {
    return null;
  } finally {
    try { execFileSync('rm', ['-f', out]); } catch { /* ignore */ }
  }
}
// Atomic write: temp file in the same directory, then rename. Never leaves a partial target.
export async function atomicWrite(dest, buf) {
  const tmp = path.join(path.dirname(dest), `.${path.basename(dest)}.${process.pid}.${Date.now()}.tmp`);
  try {
    await writeFile(tmp, buf);
    await rename(tmp, dest);
  } catch (err) {
    await unlink(tmp).catch(() => {});
    throw err;
  }
}

// Downloads a CDN file into memory with size and JPEG checks. Throws on failure.
export async function downloadJpeg(url) {
  const u = new URL(url);
  if (u.protocol !== 'https:' || u.hostname !== DOWNLOAD_HOST) throw new Error(`refusing download host ${u.hostname}`);
  const res = await fetch(u, { headers: { 'User-Agent': USER_AGENT, Accept: 'image/jpeg' } });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length > MAX_BYTES) throw new Error(`file too large (${buf.length} bytes)`);
  if (!isJpeg(buf)) throw new Error('not a JPEG (magic bytes)');
  return buf;
}

export async function readManifest() {
  return JSON.parse(await readFile(MANIFEST_PATH, 'utf8'));
}

export async function writeManifest(manifest) {
  await atomicWrite(MANIFEST_PATH, Buffer.from(JSON.stringify(manifest, null, 2) + '\n', 'utf8'));
}

export async function listFiles() {
  try { return await readdir(FILES_DIR); } catch { return []; }
}
