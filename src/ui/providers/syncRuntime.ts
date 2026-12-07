import type { SqlDb } from '../../contracts/db';
import type { SyncReport, SyncTransport, TokenStore } from '../../contracts/sync';
import { uuidv4 } from '../../domain/ids';
import { AccountSyncManager, HttpSyncTransport, SyncEngine, SyncScheduler, SyncTransportError, getOrCreateDeviceId, pendingChangeCount, readSyncState } from '../../sync';
import type { Connectivity } from './connectivity';

/** Everything the Account & sync screen shows. Never contains a token or a device id. */
export interface SyncStatusSnapshot {
  /** A sync server address is configured in this build. */
  configured: boolean;
  signedIn: boolean;
  /** Sync was enabled on this device (the enable-sync decision was made). */
  enabled: boolean;
  online: boolean;
  running: boolean;
  lastSyncedAt: number | null;
  pending: number;
  clockOffsetMs: number | null;
  /** Report of the last run in this app session (null until one ran). */
  lastReport: SyncReport | null;
  /** Automatic sync stopped after an auth failure. */
  authBlocked: boolean;
}

export interface SyncRuntime {
  readonly configured: boolean;
  readonly manager: AccountSyncManager;
  getStatus(): Promise<SyncStatusSnapshot>;
  subscribe(listener: () => void): () => void;
  /** Manual 'Sync now'. Null when skipped (offline, signed out, not enabled). */
  syncNow(): Promise<SyncReport | null>;
  /** Call after a local write; debounced and only armed while sync is active. */
  onLocalWrite(): void;
  onForeground(): void;
  onBackground(): void;
  /** Call after sign-in, enable, restore or sign-out so the cached "active" flag and the scheduler catch up. */
  afterAccountChange(): Promise<void>;
  /** Seeds default categories/account only when the user is NOT waiting on an account-restore decision. */
  needsAccountDecision(): Promise<boolean>;
  dispose(): void;
}

export interface SyncRuntimeDeps {
  db: SqlDb;
  tokenStore: TokenStore;
  connectivity: Connectivity;
  /** https URL of the sync server, or undefined when this build has none. */
  baseUrl: string | undefined;
  allowInsecureLocalhost: boolean;
  now?: () => number;
}

/** Used when no server address is configured: every call fails like an unreachable network. */
const unconfiguredTransport: SyncTransport = {
  handshake: () => Promise.reject(new SyncTransportError('network')),
  push: () => Promise.reject(new SyncTransportError('network')),
  pull: () => Promise.reject(new SyncTransportError('network')),
};

export function createSyncRuntime(deps: SyncRuntimeDeps): SyncRuntime {
  const { db, tokenStore, connectivity } = deps;
  const now = deps.now ?? Date.now;
  const deviceId = getOrCreateDeviceId(db, uuidv4, now);
  const configured = typeof deps.baseUrl === 'string' && deps.baseUrl !== '';
  const transport: SyncTransport = configured
    ? new HttpSyncTransport({ baseUrl: deps.baseUrl as string, getToken: () => tokenStore.get(), deviceId, allowInsecureLocalhost: deps.allowInsecureLocalhost })
    : unconfiguredTransport;
  const engine = new SyncEngine({ db, transport, deviceId, now });
  const manager = new AccountSyncManager({ db, transport, engine, tokenStore, now });

  const listeners = new Set<() => void>();
  const emit = () => listeners.forEach((l) => l());
  let lastReport: SyncReport | null = null;
  let running = false;
  let active = false;

  const scheduler = new SyncScheduler({
    now,
    setTimer: (fn, ms) => setTimeout(fn, ms),
    clearTimer: (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
    isOnline: () => connectivity.isOnline(),
    isSyncActive: () => manager.isSyncActive(),
    runSync: async () => {
      running = true; emit();
      try {
        const rep = await engine.run();
        lastReport = rep;
        return rep;
      } finally { running = false; emit(); }
    },
  });

  const unsubscribeNet = connectivity.subscribe((online) => { if (online) scheduler.onOnline(); emit(); });
  void manager.isSyncActive().then((a) => { active = a; });

  return {
    configured,
    manager,
    async getStatus() {
      const signedIn = (await manager.state()) === 'signed_in';
      const s = readSyncState(db);
      return {
        configured, signedIn, enabled: manager.isEnabled(), online: connectivity.isOnline(), running,
        lastSyncedAt: s.lastSyncedAt, pending: pendingChangeCount(db), clockOffsetMs: s.clockOffsetMs,
        lastReport, authBlocked: scheduler.status().authBlocked,
      };
    },
    subscribe(l) { listeners.add(l); return () => { listeners.delete(l); }; },
    async syncNow() {
      const rep = await scheduler.syncNow();
      emit();
      return rep;
    },
    onLocalWrite() { if (active) scheduler.onLocalWrite(); },
    onForeground() { scheduler.onForeground(); },
    onBackground() { scheduler.onBackground(); },
    async afterAccountChange() {
      active = await manager.isSyncActive();
      if (active) scheduler.resume();
      else lastReport = null;
      emit();
    },
    async needsAccountDecision() {
      return (await manager.state()) === 'signed_in' && !manager.isEnabled();
    },
    dispose() { scheduler.dispose(); unsubscribeNet(); listeners.clear(); },
  };
}
