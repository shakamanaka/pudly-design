import { createHash } from 'node:crypto';
import { Buffer } from 'node:buffer';
import { isBankAssetId } from '../../domain/image-bank';
import type { DesignDocument } from '../../domain/index';
import type { ImageBankEntry, ImageBankReader } from '../../application/image-bank';

export type UsedBankImage = { assetId: string; entry: ImageBankEntry; bytes: Uint8Array; sha256: string };

/** Sorted, de-duplicated `bank:<id>` ids referenced by image nodes and component template nodes. */
export function bankIdsInDocument(document: DesignDocument): string[] {
  const ids = new Set<string>();
  for (const node of Object.values(document.nodes)) if (node.kind === 'image' && isBankAssetId(node.assetId)) ids.add(node.assetId);
  for (const component of Object.values(document.components)) {
    for (const template of Object.values(component.templateNodes)) if (template.kind === 'image' && isBankAssetId(template.assetId)) ids.add(template.assetId);
  }
  return [...ids].sort();
}

/** Resolves the referenced bank ids against the verified bank; unknown or unverified ids are simply absent. */
export function usedBankImages(document: DesignDocument, reader: ImageBankReader | undefined): UsedBankImage[] {
  if (!reader) return [];
  const used: UsedBankImage[] = [];
  for (const assetId of bankIdsInDocument(document)) {
    const found = reader.read(assetId);
    if (found) used.push({ assetId, entry: found.entry, bytes: found.bytes, sha256: createHash('sha256').update(found.bytes).digest('hex') });
  }
  return used;
}

export const bytesToBase64 = (bytes: Uint8Array): string => Buffer.from(bytes).toString('base64');

export function attributionMarkdown(images: readonly UsedBankImage[]): string {
  const lines = ['# Image attribution', '', 'Photographs from the Pudly curated image bank (Openverse, StockSnap).', ''];
  for (const { assetId, entry } of images) {
    lines.push(`- ${assetId} (src/assets/image-bank/${entry.file}) - license: ${entry.license || 'unknown'}; creator: ${entry.creator || 'unknown'}; source: ${entry.sourceUrl || 'unknown'}`);
  }
  return `${lines.join('\n')}\n`;
}
