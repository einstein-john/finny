import type { DbKeyService, SecureKeyValueStore } from '../contracts/security';
import type { RandomBytes } from './types';

export const DB_KEY_STORE_KEY = 'finny.db.key';
const KEY_BYTES = 32;
const KEY_RE = /^[0-9a-f]{64}$/;

const toHex = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');

export function createDbKeyService(deps: { store: SecureKeyValueStore; randomBytes: RandomBytes }): DbKeyService {
  const { store, randomBytes } = deps;
  let pending: Promise<string> | null = null;

  async function load(): Promise<string> {
    const existing = await store.getItem(DB_KEY_STORE_KEY);
    if (existing !== null) {
      // Never regenerate over a present-but-malformed key: that would silently orphan the encrypted DB.
      if (!KEY_RE.test(existing)) throw new Error('Stored database key is corrupt');
      return existing;
    }
    const bytes = randomBytes(KEY_BYTES);
    if (bytes.length !== KEY_BYTES) throw new Error('randomBytes returned wrong length');
    const key = toHex(bytes);
    await store.setItem(DB_KEY_STORE_KEY, key);
    return key;
  }

  return {
    getOrCreateKey() {
      // Single-flight so concurrent first calls cannot create two different keys.
      pending ??= load().finally(() => { pending = null; });
      return pending;
    },
    async hasKey() {
      return (await store.getItem(DB_KEY_STORE_KEY)) !== null;
    },
    async wipe() {
      await store.deleteItem(DB_KEY_STORE_KEY);
    },
  };
}
