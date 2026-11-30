import { bankAssetId } from '../domain/image-bank';
import type { ImageBankOffer } from '../domain/types';

/** One verified, available entry of the curated image bank (public fields only; never download URLs). */
export type ImageBankEntry = {
  id: string;
  file: string;
  width: number;
  height: number;
  orientation: 'landscape' | 'portrait' | 'square';
  alt: string;
  tags: string[];
  dominant: string;
  license: string;
  creator: string;
  sourceUrl: string;
};

/** Source of available entries, consumed by the application to rank offers. */
export interface ImageBankSource { entries(): readonly ImageBankEntry[] }
/** Bytes of verified files, consumed by exporters. */
export interface ImageBankReader { read(assetId: string): { entry: ImageBankEntry; bytes: Uint8Array } | undefined }

export const MAX_OFFERED_IMAGES = 40;
export const FALLBACK_IMAGES = 6;
const MAX_OFFER_TAGS = 6;
const FALLBACK_TAGS = new Set(['textura', 'texturas', 'abstracto', 'abstractos', 'abstracta', 'texture', 'textures', 'abstract']);
const STOPWORDS = new Set([
  'para', 'una', 'uno', 'unos', 'unas', 'con', 'sin', 'del', 'los', 'las', 'que', 'por', 'sobre', 'como', 'muy', 'mas', 'sus', 'este', 'esta', 'estos', 'estas',
  'the', 'and', 'for', 'with', 'that', 'this', 'from', 'into', 'page', 'site', 'website', 'landing', 'home', 'crea', 'crear', 'create', 'design', 'make', 'build',
  'pagina', 'sitio', 'web', 'quiero', 'necesito', 'hacer', 'haz', 'diseno', 'disena',
]);

/** Lowercase, strip accents, split on non-alphanumerics; short and stop tokens are dropped. */
export function tokenize(text: string): string[] {
  return text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().split(/[^a-z0-9]+/).filter(token => token.length >= 3 && !STOPWORDS.has(token));
}
const stem = (token: string): string => token.length >= 5 ? token.slice(0, 5) : token;

function score(entry: ImageBankEntry, promptTokens: readonly string[]): number {
  if (promptTokens.length === 0) return 0;
  const tagTokens = entry.tags.flatMap(tag => tokenize(tag));
  const altTokens = tokenize(entry.alt);
  let total = 0;
  for (const token of new Set(promptTokens)) {
    if (tagTokens.includes(token)) total += 3;
    else if (token.length >= 5 && tagTokens.some(tag => tag.length >= 5 && stem(tag) === stem(token))) total += 2;
    if (altTokens.includes(token)) total += 1;
  }
  return total;
}

/**
 * Ranks entries by accent-insensitive token overlap with the prompt, returns at most `limit` entries and always
 * includes up to `fallbacks` neutral texture/abstract entries. Deterministic; remaining slots alternate orientations.
 */
export function rankImageBank(entries: readonly ImageBankEntry[], prompt: string, limit = MAX_OFFERED_IMAGES, fallbacks = FALLBACK_IMAGES): ImageBankEntry[] {
  const promptTokens = tokenize(prompt);
  if (entries.length <= limit) return [...entries].sort((a, b) => score(b, promptTokens) - score(a, promptTokens) || a.id.localeCompare(b.id));
  const chosen: ImageBankEntry[] = [];
  const taken = new Set<string>();
  const take = (entry: ImageBankEntry) => { if (!taken.has(entry.id)) { taken.add(entry.id); chosen.push(entry); } };
  const scored = entries.map(entry => ({ entry, value: score(entry, promptTokens) })).sort((a, b) => b.value - a.value || a.entry.id.localeCompare(b.entry.id));
  const neutral = entries.filter(entry => entry.tags.some(tag => tokenize(tag).some(token => FALLBACK_TAGS.has(token)) || FALLBACK_TAGS.has(tag.toLowerCase()))).sort((a, b) => a.id.localeCompare(b.id)).slice(0, fallbacks);
  const room = limit - neutral.filter(entry => !taken.has(entry.id)).length;
  const counts: Record<string, number> = {};
  // Matching entries first, preferring an orientation not yet represented when scores tie.
  const positives = scored.filter(item => item.value > 0 && !neutral.includes(item.entry));
  while (positives.length && chosen.length < room) {
    const best = positives[0]!.value;
    const tied = positives.filter(item => item.value === best);
    const pick = tied.find(item => !counts[item.entry.orientation]) ?? tied[0]!;
    positives.splice(positives.indexOf(pick), 1);
    counts[pick.entry.orientation] = (counts[pick.entry.orientation] ?? 0) + 1;
    take(pick.entry);
  }
  // Remaining general slots rotate across orientations so a prompt with no matches still sees variety.
  const rest = scored.map(item => item.entry).filter(entry => !taken.has(entry.id) && !neutral.includes(entry)).sort((a, b) => a.id.localeCompare(b.id));
  const orientations = ['landscape', 'portrait', 'square'] as const;
  const queues = orientations.map(orientation => rest.filter(entry => entry.orientation === orientation));
  for (let index = 0; chosen.length < room && queues.some(queue => queue.length); index += 1) {
    const queue = queues[index % queues.length]!;
    const next = queue.shift();
    if (next) take(next);
  }
  for (const entry of neutral) take(entry);
  return chosen.slice(0, limit);
}

export function toOffer(entry: ImageBankEntry): ImageBankOffer {
  return { id: entry.id, orientation: entry.orientation, width: entry.width, height: entry.height, alt: entry.alt, tags: entry.tags.slice(0, MAX_OFFER_TAGS) };
}

export function offerImages(entries: readonly ImageBankEntry[], prompt: string): ImageBankOffer[] {
  return rankImageBank(entries, prompt).map(toOffer);
}

/** Compact prompt line: `bank:<id> · landscape · alt · tag,tag`. */
export function catalogLine(offer: ImageBankOffer): string {
  return `${bankAssetId(offer.id)} · ${offer.orientation} · ${offer.alt} · ${offer.tags.join(',')}`;
}

export function offeredAssetIds(request: { imageBank?: { offered: readonly ImageBankOffer[] } }): string[] {
  return request.imageBank?.offered.map(offer => bankAssetId(offer.id)) ?? [];
}
