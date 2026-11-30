import { reactive } from 'vue';
import { isBankAssetId } from '../domain/image-bank';

/** Public catalog entry served by `GET /api/image-bank`. */
export type BankImage = {
  id: string; file: string; width: number; height: number; orientation: string; alt: string; tags: string[];
  dominant: string; license: string; creator: string; sourceUrl: string; available: boolean;
};
export type ResolvedBankImage = BankImage & { url: string };

const state = reactive<{ status: 'idle' | 'loading' | 'ready' | 'unavailable'; images: Record<string, BankImage> }>({ status: 'idle', images: {} });
let pending: Promise<void> | null = null;

export const bankFileUrl = (file: string): string => `/image-bank/files/${encodeURIComponent(file)}`;

function accept(images: unknown): void {
  const next: Record<string, BankImage> = {};
  if (Array.isArray(images)) for (const item of images as BankImage[]) if (item && typeof item.id === 'string' && typeof item.file === 'string') next[item.id] = item;
  state.images = next;
  state.status = 'ready';
}

/** Loads the catalog once per page load; a missing or failing bank leaves every image as a labeled placeholder. */
export function ensureImageBank(): Promise<void> {
  if (state.status === 'ready' || state.status === 'unavailable') return Promise.resolve();
  if (pending) return pending;
  state.status = 'loading';
  pending = (async () => {
    try {
      const response = await fetch('/api/image-bank', { headers: { accept: 'application/json' } });
      if (!response.ok) throw new Error('unavailable');
      accept(((await response.json()) as { images?: unknown }).images);
    } catch { state.status = 'unavailable'; }
  })();
  return pending;
}

/** Resolves `bank:<id>` to its URL and metadata, or null when unknown, not bank-shaped, unavailable or not loaded yet. */
export function resolveBankImage(assetId: string): ResolvedBankImage | null {
  if (!isBankAssetId(assetId)) return null;
  const entry = state.images[assetId.slice('bank:'.length)];
  return entry?.available ? { ...entry, url: bankFileUrl(entry.file) } : null;
}

/** Test and embedding hook: install a catalog without a network call. */
export function primeImageBank(images: readonly BankImage[]): void { accept([...images]); pending = Promise.resolve(); }
export function resetImageBank(): void { state.status = 'idle'; state.images = {}; pending = null; }
