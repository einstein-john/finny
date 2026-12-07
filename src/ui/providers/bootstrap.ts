import { deleteDatabaseSync } from 'expo-sqlite';
import type { Services } from '../../contracts/services';
import { openEncryptedDb } from '../../db/expoSqliteAdapter';
import { migrate } from '../../db/migrate';
import { seedIfEmpty } from '../../db/seed';
import { createSecurity } from '../../security';
import { createExpoSecureStore } from '../../security/expoSecureStore';
import { PIN_ATTEMPTS_KEY, PIN_RECORD_KEY } from '../../security/pinService';
import { createServices } from '../../services';
import type { Security } from './SecurityProvider';

const DB_NAME = 'finny.db';

export interface BootstrapResult {
  security: Security;
  services: Services;
  /** Irreversibly removes the local database, its key and the PIN record. Caller must re-run bootstrap afterwards. */
  eraseLocalData: () => Promise<void>;
}

/**
 * security -> db key -> encrypted db -> migrate -> seed -> services (ADR-001).
 * The key is kept only in this function's scope; it is never logged, stored in state or put in an error.
 */
export async function bootstrapApp(): Promise<BootstrapResult> {
  const security = createSecurity();
  const keyHex = await security.dbKey.getOrCreateKey();
  const db = openEncryptedDb(DB_NAME, keyHex);
  migrate(db);
  seedIfEmpty(db);
  const services = createServices(db);

  async function eraseLocalData(): Promise<void> {
    db.close();
    deleteDatabaseSync(DB_NAME);
    const store = createExpoSecureStore();
    await store.deleteItem(PIN_RECORD_KEY);
    await store.deleteItem(PIN_ATTEMPTS_KEY);
    await security.dbKey.wipe(); // last: if anything above failed, the key still opens the surviving data
  }
  return { security, services, eraseLocalData };
}
