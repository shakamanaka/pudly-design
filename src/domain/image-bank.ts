/** Shape of curated image-bank asset ids. The domain checks shape only; membership is decided by the application. */
export const BANK_ASSET_PREFIX = 'bank:';
export const BANK_ID_PATTERN = /^[a-z0-9-]{1,40}$/;
export const BANK_ASSET_ID_PATTERN = /^bank:[a-z0-9-]{1,40}$/;

export function bankAssetId(id: string): string { return `${BANK_ASSET_PREFIX}${id}`; }
export function isBankAssetId(value: unknown): value is string { return typeof value === 'string' && BANK_ASSET_ID_PATTERN.test(value); }
/** A bank-prefixed id with a malformed remainder is invalid; other asset ids are opaque to the domain. */
export function hasValidAssetIdShape(value: string): boolean { return !value.startsWith(BANK_ASSET_PREFIX) || BANK_ASSET_ID_PATTERN.test(value); }
