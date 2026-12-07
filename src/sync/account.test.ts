import { describe, it, expect } from '@jest/globals';
import { FakeServer } from './testing/fakeServer';
import { makeDevice, type TestDevice } from './testing/device';
import { AccountSyncManager } from './accountManager';
import { tokenStoreFrom } from './tokenStore';
import type { SecureKeyValueStore } from '../contracts/security';
import { readSyncState } from './syncState';

const T = 1_700_000_000_000;
function memSecure(): SecureKeyValueStore & { m: Map<string, string> } {
  const m = new Map<string, string>();
  return { m, getItem: async (k) => m.get(k) ?? null, setItem: async (k, v) => { m.set(k, v); }, deleteItem: async (k) => { m.delete(k); } };
}
function world(name = 'a', server = new FakeServer(() => T)) {
  const transport = server.transport(`device-${name}`);
  const d = makeDevice(name, transport, T);
  const secure = memSecure();
  const mgr = new AccountSyncManager({ db: d.db, transport, engine: d.engine, tokenStore: tokenStoreFrom(secure), now: () => d.clock.t });
  return { server, d, mgr, secure };
}
const acct = (d: TestDevice, n = 'Cash') => d.services.accounts.create({ name: n, type: 'cash', currency: 'USD' });
const count = (d: TestDevice, t = 'accounts') => d.db.get<{ n: number }>(`SELECT COUNT(*) AS n FROM ${t}`)!.n;

describe('AccountSyncManager', () => {
  it('requires sign-in; token only in the secure store', async () => {
    const { mgr, secure, d } = world();
    expect(await mgr.state()).toBe('signed_out');
    expect(await mgr.enableSyncOnThisDevice()).toEqual({ outcome: 'signed_out' });
    await mgr.onSignedIn('TOKEN-123');
    expect(await mgr.state()).toBe('signed_in');
    expect([...secure.m.values()]).toContain('TOKEN-123');
    expect(JSON.stringify(d.db.all('SELECT * FROM app_settings'))).not.toContain('TOKEN-123');
  });
  it('empty account + local data: queue everything and push', async () => {
    const { mgr, server, d } = world();
    acct(d); await mgr.onSignedIn('t');
    const r = await mgr.enableSyncOnThisDevice();
    expect(r.outcome).toBe('synced');
    expect(server.rows.size).toBe(1);
    expect(await mgr.isSyncActive()).toBe(true);
  });
  it('empty device + account data: restore_from_account, then restore pulls', async () => {
    const server = new FakeServer(() => T);
    const src = world('s', server); acct(src.d, 'X'); await src.d.engine.run();
    const { mgr, d } = world('b', server); await mgr.onSignedIn('t');
    expect(await mgr.enableSyncOnThisDevice()).toEqual({ outcome: 'restore_from_account' });
    expect(count(d)).toBe(0);
    const r = await mgr.restoreFromAccount();
    expect(r.outcome).toBe('synced');
    expect(count(d)).toBe(1);
  });
  it('both have data: needs_choice; merge pushes local as ordinary changes', async () => {
    const server = new FakeServer(() => T);
    const src = world('s', server); acct(src.d, 'Remote'); await src.d.engine.run();
    const { mgr, d } = world('b', server); await mgr.onSignedIn('t'); acct(d, 'Local');
    const r = await mgr.enableSyncOnThisDevice();
    expect(r).toMatchObject({ outcome: 'needs_choice', options: ['merge', 'replace_local'] });
    expect(count(d)).toBe(1);
    expect((await mgr.applyChoice('merge')).outcome).toBe('synced');
    expect(count(d)).toBe(2);
    expect(server.rows.size).toBe(2);
  });
  it('replace_local needs confirmation, wipes local then pulls; replace_account unsupported', async () => {
    const server = new FakeServer(() => T);
    const src = world('s', server); acct(src.d, 'Remote'); await src.d.engine.run();
    const { mgr, d } = world('b', server); await mgr.onSignedIn('t'); acct(d, 'Local');
    expect((await mgr.applyChoice('replace_local')).outcome).toBe('confirmation_required');
    expect(count(d)).toBe(1);
    expect((await mgr.applyChoice('replace_account')).outcome).toBe('unsupported');
    expect((await mgr.applyChoice('replace_local', { confirmed: true })).outcome).toBe('synced');
    expect(d.db.all<{ name: string }>('SELECT name FROM accounts')).toEqual([{ name: 'Remote' }]);
    expect(count(d, 'outbox')).toBe(0);
  });
  it('sign-out clears token, cursor, sync_state and enabled flag but keeps local data', async () => {
    const { mgr, d, secure } = world();
    acct(d); await mgr.onSignedIn('t'); await mgr.enableSyncOnThisDevice();
    expect(readSyncState(d.db).cursor).not.toBeNull();
    await mgr.signOut();
    expect(secure.m.size).toBe(0);
    expect(readSyncState(d.db)).toEqual({ cursor: null, lastSyncedAt: null, clockOffsetMs: null, clockOffsetAt: null });
    expect(await mgr.state()).toBe('signed_out');
    expect(await mgr.isSyncActive()).toBe(false);
    expect(count(d)).toBe(1);
    expect(d.db.get('SELECT base_version, sync_status FROM accounts')).toEqual({ base_version: 0, sync_status: 'pending' });
  });
  it('re-enable after sign-out works against the same account (no duplicates)', async () => {
    const { mgr, d, server } = world();
    acct(d); await mgr.onSignedIn('t'); await mgr.enableSyncOnThisDevice();
    await mgr.signOut(); await mgr.onSignedIn('t2');
    expect((await mgr.enableSyncOnThisDevice()).outcome).toBe('needs_choice');
    expect((await mgr.applyChoice('merge')).outcome).toBe('synced');
    expect(server.rows.size).toBe(1);
    expect(count(d)).toBe(1);
  });
});
