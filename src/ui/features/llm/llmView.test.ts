import { describe, expect, it } from '@jest/globals';
import type { ModelCatalogEntry } from '../../../llm/modelCatalog';
import { ModelError } from '../../../llm/modelManager';
import type { LlmModelRow } from '../../../llm/modelsRepo';
import { capabilityFor, hasReadyModel, modelErrorKey, progressPercent } from './llmView';

const GB = 1024 ** 3;
const entry: ModelCatalogEntry = { id: 'm', name: 'M', runtime: 'llama.rn', url: 'https://example.test/m.gguf', sha256: 'a'.repeat(64), sizeBytes: GB, license: 'test', minRamBytes: 4 * GB };
const row = (status: LlmModelRow['status']): LlmModelRow => ({ id: 'm', name: 'M', runtime: 'llama.rn', sizeBytes: 1, sourceUrl: null, checksum: null, localPath: null, status, isActive: false, createdAt: 0, downloadedAt: null });

describe('capabilityFor', () => {
  it('checks storage, then RAM, and reports unknown RAM honestly', () => {
    expect(capabilityFor(entry, { totalRamBytes: 8 * GB, freeStorageBytes: 10 * GB })).toBe('ok');
    expect(capabilityFor(entry, { totalRamBytes: 2 * GB, freeStorageBytes: 10 * GB })).toBe('insufficient_ram');
    expect(capabilityFor(entry, { totalRamBytes: 8 * GB, freeStorageBytes: GB })).toBe('insufficient_storage');
    expect(capabilityFor(entry, { totalRamBytes: null, freeStorageBytes: 10 * GB })).toBe('ram_unknown');
  });
});
describe('helpers', () => {
  it('ready model and progress', () => {
    expect(hasReadyModel([row('downloading'), row('failed')])).toBe(false);
    expect(hasReadyModel([row('ready')])).toBe(true);
    expect(progressPercent(50, 200)).toBe(25);
    expect(progressPercent(5, 0)).toBe(0);
  });
  it('maps model errors to generic keys', () => {
    expect(modelErrorKey(new ModelError('wifi_required'))).toBe('llm.error.wifi');
    expect(modelErrorKey(new Error('secret url'))).toBe('llm.error.generic');
  });
});
