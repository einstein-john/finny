import { ModelError, type ModelErrorCode } from '../../../llm/modelManager';
import { canRunModel, type ModelCatalogEntry } from '../../../llm/modelCatalog';
import type { LlmModelRow } from '../../../llm/modelsRepo';
import type { MessageKey } from '../../../i18n';
import { STORAGE_HEADROOM_BYTES } from './constants';

export type Capability = 'ok' | 'insufficient_ram' | 'insufficient_storage' | 'ram_unknown';

/** Total RAM can be null (cannot be read without expo-device): then only storage is checked and the result says so. */
export function capabilityFor(entry: ModelCatalogEntry, info: { totalRamBytes: number | null; freeStorageBytes: number | null }): Capability {
  if (info.freeStorageBytes !== null && info.freeStorageBytes < entry.sizeBytes + STORAGE_HEADROOM_BYTES) return 'insufficient_storage';
  if (info.totalRamBytes === null) return 'ram_unknown';
  const r = canRunModel({ totalRamBytes: info.totalRamBytes, freeStorageBytes: info.freeStorageBytes ?? Number.MAX_SAFE_INTEGER }, entry, { storageHeadroomBytes: STORAGE_HEADROOM_BYTES });
  return r.ok ? 'ok' : r.reason;
}

/** True when at least one model is downloaded, verified and ready to use. */
export const hasReadyModel = (rows: readonly LlmModelRow[]): boolean => rows.some((r) => r.status === 'ready');

export function progressPercent(written: number, total: number): number {
  return total > 0 ? Math.max(0, Math.min(100, Math.floor((written / total) * 100))) : 0;
}

const ERROR_KEYS: Record<ModelErrorCode, MessageKey> = {
  insecure_url: 'llm.error.generic', invalid_entry: 'llm.error.generic', wifi_required: 'llm.error.wifi', checksum_mismatch: 'llm.error.checksum',
  cancelled: 'llm.error.generic', download_failed: 'llm.error.download', not_found: 'llm.error.generic', already_downloading: 'llm.error.already',
};
export const modelErrorKey = (e: unknown): MessageKey => (e instanceof ModelError ? ERROR_KEYS[e.code] : 'llm.error.generic');
