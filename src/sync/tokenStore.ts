import type { SecureKeyValueStore } from '../contracts/security';
import type { TokenStore } from '../contracts/sync';

const KEY = 'finny.sync.session_token';

/** TokenStore over any secure key-value store. The token is never written to SQLite or app_settings. */
export function tokenStoreFrom(store: SecureKeyValueStore): TokenStore {
  return {
    get: () => store.getItem(KEY),
    set: (t) => store.setItem(KEY, t),
    clear: () => store.deleteItem(KEY),
  };
}
