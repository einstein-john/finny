import { describe, it, expect } from '@jest/globals';
import { openMemoryDb } from '../db/testing/betterSqliteAdapter';
import { canRunModel, MODEL_CATALOG, validateCatalogEntry, type ModelCatalogEntry } from './modelCatalog';
import { createModelManager, ModelError, type DownloadHandle, type ModelFilePort } from './modelManager';
import { LLM_MODELS_DDL, LlmModelsRepo } from './modelsRepo';

const SHA = 'a'.repeat(64);
const entry = (over: Partial<ModelCatalogEntry> = {}): ModelCatalogEntry => ({
  id: 'm1', name: 'Test model', runtime: 'llama.rn', url: 'https://example.test/m1.gguf', sha256: SHA,
  sizeBytes: 100, license: 'test-only', minRamBytes: 1000, ...over,
});

function setup(opts: { hash?: string; wifi?: boolean; hang?: boolean } = {}) {
  const db = openMemoryDb();
  db.run(LLM_MODELS_DDL);
  db.run('CREATE UNIQUE INDEX one_active ON llm_models(is_active) WHERE is_active = 1');
  const repo = new LlmModelsRepo(db);
  const fs = new Map<string, number>();
  const started: string[] = [];
  const files: ModelFilePort = {
    startDownload(url, part, onProgress): DownloadHandle {
      started.push(url);
      let rejectIt: (e: Error) => void = () => undefined;
      const done = opts.hang
        ? new Promise<'completed' | 'paused'>((_, rej) => { rejectIt = rej; fs.set(part, 5); })
        : Promise.resolve().then(() => { fs.set(part, 100); onProgress(100, 100); return 'completed' as const; });
      return { done, cancel: () => rejectIt(new Error('cancelled')), pause: async () => null };
    },
    sha256: async () => opts.hash ?? SHA,
    size: (p) => fs.get(p) ?? 0,
    move: (a, b) => { fs.set(b, fs.get(a) ?? 0); fs.delete(a); },
    remove: (p) => { fs.delete(p); },
  };
  const mgr = createModelManager({ repo, files, isOnWifi: async () => opts.wifi ?? true, modelsDir: '/m', now: () => 1000 });
  return { repo, fs, mgr, started };
}

describe('catalog', () => {
  it('is empty by default', () => expect(MODEL_CATALOG).toHaveLength(0));
  it('validates entries and capability', () => {
    expect(validateCatalogEntry(entry())).toEqual([]);
    expect(validateCatalogEntry(entry({ url: 'http://x.test/a', sha256: 'zz' })).length).toBe(2);
    const policy = { storageHeadroomBytes: 50 };
    expect(canRunModel({ totalRamBytes: 2000, freeStorageBytes: 200 }, entry(), policy)).toEqual({ ok: true });
    expect(canRunModel({ totalRamBytes: 500, freeStorageBytes: 200 }, entry(), policy)).toEqual({ ok: false, reason: 'insufficient_ram' });
    expect(canRunModel({ totalRamBytes: 2000, freeStorageBytes: 120 }, entry(), policy)).toEqual({ ok: false, reason: 'insufficient_storage' });
  });
});

describe('model manager', () => {
  it('downloads, verifies and marks ready', async () => {
    const { repo, fs, mgr } = setup();
    await mgr.download(entry());
    expect(repo.get('m1')).toMatchObject({ status: 'ready', localPath: '/m/m1.gguf', checksum: SHA });
    expect(fs.has('/m/m1.gguf')).toBe(true);
    expect(fs.has('/m/m1.gguf.part')).toBe(false);
  });

  it('checksum mismatch deletes the file and never marks ready', async () => {
    const { repo, fs, mgr } = setup({ hash: 'b'.repeat(64) });
    await expect(mgr.download(entry())).rejects.toMatchObject({ code: 'checksum_mismatch' });
    expect(fs.size).toBe(0);
    expect(repo.get('m1')?.status).toBe('failed');
  });

  it('enforces https only (no network started)', async () => {
    const { mgr, started } = setup();
    await expect(mgr.download(entry({ url: 'http://example.test/m1.gguf' }))).rejects.toMatchObject({ code: 'insecure_url' });
    await expect(mgr.download(entry({ url: 'file:///etc/passwd' }))).rejects.toBeInstanceOf(ModelError);
    expect(started).toHaveLength(0);
  });

  it('is Wi-Fi only by default, cellular opt-in', async () => {
    const { mgr, started } = setup({ wifi: false });
    await expect(mgr.download(entry())).rejects.toMatchObject({ code: 'wifi_required' });
    expect(started).toHaveLength(0);
    await mgr.download(entry(), { allowCellular: true });
    expect(started).toHaveLength(1);
  });

  it('cancel removes partial file and row', async () => {
    const { repo, fs, mgr } = setup({ hang: true });
    const p = mgr.download(entry());
    await Promise.resolve(); await Promise.resolve();
    mgr.cancel('m1');
    await expect(p).rejects.toMatchObject({ code: 'cancelled' });
    expect(fs.size).toBe(0);
    expect(repo.get('m1')).toBeUndefined();
  });

  it('delete frees the file and row', async () => {
    const { repo, fs, mgr } = setup();
    await mgr.download(entry());
    mgr.delete('m1');
    expect(fs.size).toBe(0);
    expect(repo.list()).toHaveLength(0);
  });
});

describe('LlmModelsRepo', () => {
  it('allows at most one active model and only for ready models', async () => {
    const { repo, mgr } = setup();
    await mgr.download(entry({ id: 'a' }));
    await mgr.download(entry({ id: 'b' }));
    repo.upsert({ id: 'c', name: 'c', runtime: 'llama.rn', sizeBytes: 1, sourceUrl: null, checksum: null, localPath: null, status: 'downloading', createdAt: 1, downloadedAt: null });
    repo.setActive('a');
    repo.setActive('b');
    expect(repo.list().filter((r) => r.isActive).map((r) => r.id)).toEqual(['b']);
    expect(repo.getActive()?.id).toBe('b');
    expect(() => repo.setActive('c')).toThrow();
    expect(repo.getActive()?.id).toBe('b');
  });
});
