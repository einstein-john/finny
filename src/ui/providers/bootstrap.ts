import { deleteDatabaseSync } from 'expo-sqlite';
import Constants from 'expo-constants';
import type { BackupService } from '../../contracts/backup';
import type { Services } from '../../contracts/services';
import { createBackupService } from '../../backup';
import { openEncryptedDb } from '../../db/expoSqliteAdapter';
import { migrate } from '../../db/migrate';
import { seedIfEmpty } from '../../db/seed';
import { createSecurity } from '../../security';
import { secureRandomBytes } from '../../security/randomBytes';
import { setRandomSource } from '../../domain/ids';
import { createSecureTokenStore } from '../../sync/secureTokenStore';
import { createExpoSecureStore } from '../../security/expoSecureStore';
import { PIN_ATTEMPTS_KEY, PIN_RECORD_KEY } from '../../security/pinService';
import { createServices } from '../../services';
import { createEmailCodeClient, type AuthClient } from '../features/account/authClient';
import { createConnectivity, type Connectivity } from './connectivity';
import { createLlmController, type LlmController } from './llmController';
import type { Security } from './SecurityProvider';
import { createSyncRuntime, type SyncRuntime } from './syncRuntime';

const DB_NAME = 'finny.db';

export interface AppRuntime {
  backup: BackupService;
  sync: SyncRuntime;
  /** Sign-in against the sync server; unavailable when this build has none. */
  auth: AuthClient;
  llm: LlmController;
  connectivity: Connectivity;
  /** Creates the default categories and cash account if the database has none. Idempotent. */
  ensureDefaults: () => void;
  dispose: () => Promise<void>;
}

export interface BootstrapResult {
  security: Security;
  services: Services;
  runtime: AppRuntime;
  /** Irreversibly removes the local database, its key and the PIN record. Caller must re-run bootstrap afterwards. */
  eraseLocalData: () => Promise<void>;
}

// Hermes has no global crypto.getRandomValues: uuidv4() needs the platform source before any service creates an id.
setRandomSource(secureRandomBytes);

/**
 * security -> db key -> encrypted db -> migrate -> seed -> services (ADR-001).
 * The key is kept only in this function's scope; it is never logged, stored in state or put in an error.
 */
export async function bootstrapApp(): Promise<BootstrapResult> {
  const security = createSecurity();
  const keyHex = await security.dbKey.getOrCreateKey();
  const db = openEncryptedDb(DB_NAME, keyHex);
  migrate(db);
  const services = createServices(db);
  const connectivity = createConnectivity();
  const sync = createSyncRuntime({
    db, tokenStore: createSecureTokenStore(), connectivity,
    baseUrl: process.env.EXPO_PUBLIC_SYNC_URL, allowInsecureLocalhost: __DEV__,
  });
  const auth = createEmailCodeClient({ baseUrl: process.env.EXPO_PUBLIC_SYNC_URL, allowInsecureLocalhost: __DEV__ });
  // ADR-007: merge does not de-duplicate seeded defaults, so a device that is signed in but has not made the
  // enable-sync decision (reinstall) must not be seeded yet. ensureDefaults() runs after that decision.
  const ensureDefaults = () => seedIfEmpty(db);
  if (!(await sync.needsAccountDecision()) || services.accounts.list({ includeArchived: true }).length > 0
    || services.categories.list({ includeArchived: true }).length > 0) ensureDefaults();
  const backup = createBackupService({ db, randomBytes: secureRandomBytes, appVersion: Constants.expoConfig?.version ?? '1.0.0' });
  const llm = createLlmController({ db, settings: services.settings, connectivity });
  const runtime: AppRuntime = {
    backup, sync, auth, llm, connectivity, ensureDefaults,
    dispose: async () => { sync.dispose(); await llm.dispose(); connectivity.dispose(); },
  };

  async function eraseLocalData(): Promise<void> {
    await runtime.dispose();
    db.close();
    deleteDatabaseSync(DB_NAME);
    const store = createExpoSecureStore();
    await store.deleteItem(PIN_RECORD_KEY);
    await store.deleteItem(PIN_ATTEMPTS_KEY);
    await security.dbKey.wipe(); // last: if anything above failed, the key still opens the surviving data
  }
  return { security, services, runtime, eraseLocalData };
}
