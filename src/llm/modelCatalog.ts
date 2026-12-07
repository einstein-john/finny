/**
 * Config-driven model catalog (ADR-006). EMPTY by default on purpose.
 * A real entry REQUIRES, verified by a human before it is added: (1) an https download URL that was actually
 * fetched, (2) the sha256 of that exact file, (3) a license check allowing redistribution/on-device use.
 * Do not add entries from memory.
 */
export interface ModelCatalogEntry {
  id: string;
  name: string;
  runtime: 'llama.rn';
  /** https only. */
  url: string;
  /** Lowercase hex sha256 of the GGUF file. */
  sha256: string;
  sizeBytes: number;
  /** SPDX id or license name, checked by a human. */
  license: string;
  /** Minimum device RAM to load and run the model. */
  minRamBytes: number;
}

export const MODEL_CATALOG: readonly ModelCatalogEntry[] = [];

export interface DeviceInfo {
  totalRamBytes: number;
  freeStorageBytes: number;
}

/** Injected numbers (tune after the device spike). */
export interface CapabilityPolicy {
  /** Free storage that must remain after the download. */
  storageHeadroomBytes: number;
}

export type CapabilityResult = { ok: true } | { ok: false; reason: 'insufficient_ram' | 'insufficient_storage' };

export function canRunModel(device: DeviceInfo, entry: ModelCatalogEntry, policy: CapabilityPolicy): CapabilityResult {
  if (device.totalRamBytes < entry.minRamBytes) return { ok: false, reason: 'insufficient_ram' };
  if (device.freeStorageBytes < entry.sizeBytes + policy.storageHeadroomBytes) return { ok: false, reason: 'insufficient_storage' };
  return { ok: true };
}

export function isHttpsUrl(url: string): boolean {
  return /^https:\/\/[^\s/]+/i.test(url);
}

/** Returns a list of problems; empty means the entry is structurally acceptable (human checks still apply). */
/** Model ids become file names: no separators, no traversal. */
export function isSafeModelId(id: string): boolean {
  return /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(id) && !id.includes('..');
}

export function validateCatalogEntry(entry: ModelCatalogEntry): string[] {
  const problems: string[] = [];
  if (!isSafeModelId(entry.id)) problems.push('id must be 1-64 chars of A-Z a-z 0-9 . _ - (it becomes a file name)');
  if (!isHttpsUrl(entry.url)) problems.push('url must be https');
  if (!/^[0-9a-f]{64}$/.test(entry.sha256)) problems.push('sha256 must be 64 lowercase hex chars');
  if (!Number.isSafeInteger(entry.sizeBytes) || entry.sizeBytes <= 0) problems.push('sizeBytes must be a positive integer');
  if (!entry.license.trim()) problems.push('license required');
  if (!Number.isSafeInteger(entry.minRamBytes) || entry.minRamBytes <= 0) problems.push('minRamBytes must be a positive integer');
  return problems;
}
