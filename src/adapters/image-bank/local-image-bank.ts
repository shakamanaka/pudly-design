import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { bankAssetId, BANK_ID_PATTERN } from '../../domain/image-bank';
import type { ImageBankEntry, ImageBankReader, ImageBankSource } from '../../application/image-bank';

export const BANK_FILE_PATTERN = /^[a-z0-9-]{1,40}\.jpg$/;
const ORIENTATIONS = new Set(['landscape', 'portrait', 'square']);

/** Public catalog row served to the browser: never carries download URLs. */
export type PublicImageBankEntry = ImageBankEntry & { available: boolean };

type Verified = { entry: ImageBankEntry; sha256: string; available: boolean; bytes?: Uint8Array };

function text(value: unknown): string { return typeof value === 'string' ? value : ''; }

function parseEntry(value: unknown): (ImageBankEntry & { sha256: string }) | undefined {
  if (value === null || typeof value !== 'object') return undefined;
  const raw = value as Record<string, unknown>;
  const id = text(raw.id);
  const file = text(raw.file);
  if (!BANK_ID_PATTERN.test(id) || !BANK_FILE_PATTERN.test(file)) return undefined;
  if (!ORIENTATIONS.has(text(raw.orientation))) return undefined;
  if (!Number.isInteger(raw.width) || !Number.isInteger(raw.height)) return undefined;
  return {
    id, file, width: raw.width as number, height: raw.height as number, orientation: raw.orientation as ImageBankEntry['orientation'],
    alt: text(raw.alt), tags: Array.isArray(raw.tags) ? raw.tags.filter((tag): tag is string => typeof tag === 'string') : [],
    dominant: text(raw.dominant), license: text(raw.license), creator: text(raw.creator), sourceUrl: text(raw.sourceUrl),
    sha256: text(raw.sha256).toLowerCase(),
  };
}

/**
 * Filesystem-backed image bank. The manifest is read and every file hash is verified once, at construction; the result is
 * cached for the life of the process. A missing or unreadable manifest yields an empty bank. A file that is missing or
 * whose sha256 differs from the manifest is listed as unavailable and is never served or exported.
 */
export class LocalImageBank implements ImageBankSource, ImageBankReader {
  private readonly items: Verified[] = [];

  constructor(readonly root: string) {
    let manifest: unknown;
    try { manifest = JSON.parse(readFileSync(join(root, 'manifest.json'), 'utf8')); } catch { return; }
    const images = (manifest as { images?: unknown } | null)?.images;
    if (!Array.isArray(images)) return;
    const seen = new Set<string>();
    for (const value of images) {
      const parsed = parseEntry(value);
      if (!parsed || seen.has(parsed.id)) continue;
      seen.add(parsed.id);
      const { sha256, ...entry } = parsed;
      const item: Verified = { entry, sha256, available: false };
      const path = join(root, 'files', entry.file);
      if (sha256 && existsSync(path)) {
        try {
          const bytes = readFileSync(path);
          if (createHash('sha256').update(bytes).digest('hex') === sha256) { item.available = true; item.bytes = new Uint8Array(bytes); }
        } catch { /* unreadable: stays unavailable */ }
      }
      this.items.push(item);
    }
  }

  /** Available entries only (ImageBankSource). */
  entries(): readonly ImageBankEntry[] { return this.items.filter(item => item.available).map(item => item.entry); }

  /** Whole catalog for the browser, with `available`, and without download URLs or hashes. */
  catalog(): PublicImageBankEntry[] { return this.items.map(item => ({ ...item.entry, tags: [...item.entry.tags], available: item.available })); }

  /** Bytes of a verified file by `bank:<id>` (ImageBankReader). */
  read(assetId: string): { entry: ImageBankEntry; bytes: Uint8Array } | undefined {
    const item = this.items.find(candidate => candidate.available && bankAssetId(candidate.entry.id) === assetId);
    return item?.bytes ? { entry: item.entry, bytes: item.bytes } : undefined;
  }

  /** Bytes of a verified file by file name, or undefined. */
  readFile(file: string): Uint8Array | undefined {
    if (!BANK_FILE_PATTERN.test(file)) return undefined;
    return this.items.find(item => item.available && item.entry.file === file)?.bytes;
  }

  /** sha256 recorded in the manifest for a verified entry (used for provenance). */
  sha256(assetId: string): string | undefined { return this.items.find(item => item.available && bankAssetId(item.entry.id) === assetId)?.sha256; }
}
