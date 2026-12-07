import { describe, it, expect, jest } from '@jest/globals';
import { createDbKeyService, DB_KEY_STORE_KEY } from './dbKeyService';
import { FakeStore, seqRandom } from './testUtils';

describe('DbKeyService', () => {
  it('creates a 64-hex key, stores it, returns it stably, and wipes', async () => {
    const store = new FakeStore();
    const svc = createDbKeyService({ store, randomBytes: seqRandom() });
    expect(await svc.hasKey()).toBe(false);
    const k = await svc.getOrCreateKey();
    expect(k).toMatch(/^[0-9a-f]{64}$/);
    expect(store.data.get(DB_KEY_STORE_KEY)).toBe(k);
    expect(await svc.getOrCreateKey()).toBe(k);
    expect(await createDbKeyService({ store, randomBytes: seqRandom() }).getOrCreateKey()).toBe(k);
    expect(await svc.hasKey()).toBe(true);
    await svc.wipe();
    expect(await svc.hasKey()).toBe(false);
    expect(await svc.getOrCreateKey()).not.toBe(k);
  });

  it('concurrent first calls yield one key', async () => {
    const svc = createDbKeyService({ store: new FakeStore(), randomBytes: seqRandom() });
    const [a, b] = await Promise.all([svc.getOrCreateKey(), svc.getOrCreateKey()]);
    expect(a).toBe(b);
  });

  it('refuses to overwrite a corrupt stored key', async () => {
    const store = new FakeStore();
    store.data.set(DB_KEY_STORE_KEY, 'nothex');
    await expect(createDbKeyService({ store, randomBytes: seqRandom() }).getOrCreateKey()).rejects.toThrow();
    expect(store.data.get(DB_KEY_STORE_KEY)).toBe('nothex');
  });
});
