/**
 * Security-review regressions for the client (pull wedge on FK order, stale idempotency replay after
 * sign-out/sign-in, untrusted server data). Each failed before the fixes.
 */
import { describe, it, expect } from '@jest/globals';
import type { PullResponse, SyncTransport, TokenStore } from '../contracts/sync';
import { setup as serverSetup } from '../../server/src/testing/fixtures';
import { AccountSyncManager } from './accountManager';
import { toWireRow } from './columns';
import { readSyncEpoch, readSyncState } from './syncState';
import { FakeServer } from './testing/fakeServer';
import { makeDevice, type TestDevice } from './testing/device';

const T = 1_700_000_000_000;
const row = (d: TestDevice, table: string, id: string) => d.db.get<Record<string, unknown>>(`SELECT * FROM ${table} WHERE id = ?`, [id]);
const cnt = (d: TestDevice, table: string) => d.db.get<{ n: number }>(`SELECT COUNT(*) AS n FROM ${table}`)!.n;
const MISSING = '99999999-9999-4999-8999-999999999999';

/** Device a creates account -> transaction -> edits the account, so the server order is tx (seq 2) then account (seq 3). */
async function childBeforeParent() {
  const server = new FakeServer(() => T);
  const a = makeDevice('a', server.transport('device-a'), T);
  const acc = a.services.accounts.create({ name: 'Cash', type: 'cash', currency: 'USD' });
  a.clock.t++;
  a.services.transactions.create({ accountId: acc.id, kind: 'expense', amountMinor: 5, occurredOn: '2024-01-01', source: 'manual' } as never);
  expect((await a.engine.run()).ok).toBe(true);
  a.clock.t++;
  a.services.accounts.update(acc.id, { name: 'Wallet' });
  expect((await a.engine.run()).ok).toBe(true);
  return { server, acc };
}

describe('pull applies cannot wedge a new device on page boundaries', () => {
  it('pullLimit 1, child delivered before its (re-edited) parent: converges in one run', async () => {
    const { server, acc } = await childBeforeParent();
    const b = makeDevice('b', server.transport('device-b'), T, { pullLimit: 1 });
    const r1 = await b.engine.run();
    expect(r1.errors).toEqual([]);
    expect(r1.pulled).toBe(2);
    expect(row(b, 'accounts', acc.id)).toMatchObject({ name: 'Wallet', sync_status: 'synced' });
    expect(cnt(b, 'transactions')).toBe(1);
    const r2 = await b.engine.run(); // and the next run is a no-op, not a retry loop
    expect(r2).toMatchObject({ ok: true, pulled: 0 });
  });

  it('page cap cuts at a boundary where parents are present, else parks and still makes progress', async () => {
    const { server, acc } = await childBeforeParent();
    // cap of 1 page of 1 row: the first page is the child alone, no consistent boundary -> parked, cursor moves on.
    const b = makeDevice('b', server.transport('device-b'), T, { pullLimit: 1, maxPullPages: 1 });
    const r1 = await b.engine.run();
    expect(r1.errors).toEqual([{ stage: 'apply', code: 'missing_parent', retryable: false, count: 1 }]);
    expect(r1.pullMore).toBe(true);
    expect(cnt(b, 'transactions')).toBe(0);
    const cursor1 = readSyncState(b.db).cursor;
    expect(cursor1).not.toBeNull();
    // next run delivers the parent; the parked child is retried and applied
    const r2 = await b.engine.run();
    expect(r2.errors).toEqual([]);
    expect(row(b, 'accounts', acc.id)).toMatchObject({ name: 'Wallet' });
    expect(cnt(b, 'transactions')).toBe(1);
    expect(b.db.get("SELECT 1 AS x FROM app_settings WHERE key = 'sync.parked_rows'")).toBeUndefined();
  });

  it('a row whose parent never exists is parked and reported once, never loops, and applies when the parent arrives', async () => {
    const server = new FakeServer(() => T);
    const b = makeDevice('b', server.transport('device-b'), T, { pullLimit: 1 });
    server.seed('transactions', 'bbbbbbbb-0000-4000-8000-000000000001', {
      id: 'bbbbbbbb-0000-4000-8000-000000000001', account_id: MISSING, category_id: null, kind: 'expense', amount_minor: 5,
      currency: 'USD', occurred_on: '2024-01-01', merchant: null, note: null, source: 'manual', created_at: T, updated_at: T, deleted_at: null,
    });
    const r1 = await b.engine.run();
    expect(r1.errors).toEqual([{ stage: 'apply', code: 'missing_parent', retryable: false, count: 1 }]);
    expect(r1.pullPages).toBeLessThanOrEqual(2);
    expect(cnt(b, 'transactions')).toBe(0);
    const r2 = await b.engine.run();
    expect(r2.errors).toEqual([]); // reported once, retried silently
    server.seed('accounts', MISSING, {
      id: MISSING, name: 'Late', type: 'cash', currency: 'USD', opening_balance_minor: 0, is_archived: 0, sort_order: 0,
      created_at: T, updated_at: T, deleted_at: null,
    });
    const r3 = await b.engine.run();
    expect(r3.errors).toEqual([]);
    expect(cnt(b, 'transactions')).toBe(1);
  });
});

describe('client does not trust the server', () => {
  const good = (id: string) => ({
    table: 'accounts' as const, id, serverVersion: 1, seq: 1,
    row: { id, name: 'Ok', type: 'cash', currency: 'USD', opening_balance_minor: 0, is_archived: 0, sort_order: 0, created_at: T, updated_at: T, deleted_at: null },
  });
  const transportWith = (pull: SyncTransport['pull']): SyncTransport => ({
    handshake: async () => ({ serverTime: T }), push: async () => ({ results: [] }), pull,
  });

  it('drops invalid rows (bad id/table/shape/types, prototype keys), counts them, applies the good one', async () => {
    const goodId = 'cccccccc-0000-4000-8000-000000000001';
    const evil = JSON.parse('{"id":"dddddddd-0000-4000-8000-000000000001","__proto__":{"polluted":1},"name":"x"}');
    const a = makeDevice('a', transportWith(async (): Promise<PullResponse> => ({
      changes: [
        good(goodId),
        { ...good('not-a-uuid'), id: 'not-a-uuid' },
        { ...good('dddddddd-0000-4000-8000-000000000002'), row: null as never },
        { ...good('dddddddd-0000-4000-8000-000000000003'), row: [] as never },
        { ...good('dddddddd-0000-4000-8000-000000000004'), row: { ...good('x').row, id: 'eeeeeeee-0000-4000-8000-000000000009' } },
        { ...good('dddddddd-0000-4000-8000-000000000005'), row: { ...good('x').row, name: { nested: 1 } as never } },
        { ...good('dddddddd-0000-4000-8000-000000000006'), serverVersion: 0 },
        { ...good('dddddddd-0000-4000-8000-000000000007'), row: { ...good('x').row, name: null } }, // NOT NULL violation -> dropped by savepoint
        { table: 'accounts' as const, id: 'dddddddd-0000-4000-8000-000000000001', row: evil, serverVersion: 1, seq: 2 },
      ],
      nextCursor: '9', hasMore: false, notices: [],
    })), T);
    const r = await a.engine.run();
    expect(r.pulled).toBe(1);
    expect(row(a, 'accounts', goodId)).toMatchObject({ name: 'Ok' });
    expect(cnt(a, 'accounts')).toBe(1); // the prototype-key row lacks required columns, so it is dropped too
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    const invalid = r.errors.find((e) => e.code === 'invalid_row');
    expect(invalid).toMatchObject({ stage: 'apply', count: 8 });
    expect(readSyncState(a.db).cursor).toBe('9');
  });

  it('hasMore:true forever cannot loop: at most 50 pages per run, and the report says more is pending', async () => {
    let calls = 0;
    const a = makeDevice('a', transportWith(async (): Promise<PullResponse> => {
      calls++;
      return { changes: [], nextCursor: String(calls), hasMore: true, notices: [] };
    }), T);
    const r = await a.engine.run();
    expect(calls).toBe(50);
    expect(r.pullPages).toBe(50);
    expect(r.pullMore).toBe(true);
    expect(r.errors).toEqual([]);
  });

  it('oversized or malformed pages are rejected without touching the DB', async () => {
    const a = makeDevice('a', transportWith(async () => ({ changes: 'nope', nextCursor: '1', hasMore: false, notices: [] }) as never), T);
    const r = await a.engine.run();
    expect(r.errors[0]).toMatchObject({ stage: 'pull', code: 'invalid_response' });
    expect(readSyncState(a.db).cursor).toBeNull();
  });
});

describe('stale idempotency replay after sign-out / sign-in (real server engine)', () => {
  function realServerWorld() {
    const s = serverSetup();
    const transport: SyncTransport = {
      handshake: async () => s.engine.handshake('u1', 'device-a'),
      push: async (r) => JSON.parse(JSON.stringify(await s.engine.push('u1', r))),
      pull: async (r) => JSON.parse(JSON.stringify(await s.engine.pull('u1', 'device-a', r))),
    };
    const a = makeDevice('a', transport, s.clock.now);
    a.clock.t = s.clock.now;
    let tok: string | null = 't';
    const tokenStore: TokenStore = { get: async () => tok, set: async (t) => { tok = t; }, clear: async () => { tok = null; } };
    const mgr = new AccountSyncManager({ db: a.db, transport, engine: a.engine, tokenStore, now: () => a.clock.t });
    return { s, a, mgr };
  }

  it('a local rename made after sign-out reaches the server and wins after sign-in + merge', async () => {
    const { s, a, mgr } = realServerWorld();
    const acc = a.services.accounts.create({ name: 'Cash', type: 'cash', currency: 'USD' });
    const en = await mgr.enableSyncOnThisDevice();
    expect(en).toMatchObject({ outcome: 'synced', report: { ok: true, pushed: 1 } });
    await mgr.signOut();
    expect(readSyncEpoch(a.db)).toBe(1);
    a.clock.t += 60_000;
    a.services.accounts.update(acc.id, { name: 'Edited offline' });
    await mgr.onSignedIn('t');
    const r = await mgr.applyChoice('merge');
    expect(r).toMatchObject({ outcome: 'synced', report: { ok: true } });
    expect(row(a, 'accounts', acc.id)).toMatchObject({ name: 'Edited offline', sync_status: 'synced' });
    const srv = await s.engine.pull('u1', 'device-a', { cursor: null, limit: 50 });
    expect(srv.changes.map((c) => c.row.name)).toEqual(['Edited offline']);
    const keys = a.db.all<{ idempotency_key: string }>('SELECT idempotency_key FROM outbox');
    expect(keys).toEqual([]); // all delivered
  });

  it('re-queued inserts use epoch keys that differ from the original insert key', async () => {
    const { a, mgr } = realServerWorld();
    const acc = a.services.accounts.create({ name: 'Cash', type: 'cash', currency: 'USD' });
    expect(a.db.get<{ idempotency_key: string }>('SELECT idempotency_key FROM outbox')!.idempotency_key).toBe(acc.id);
    await mgr.signOut();
    await mgr.onSignedIn('t');
    // block the push so we can look at the queued key
    (mgr as unknown as { d: { transport: SyncTransport } }).d.transport.handshake = async () => { throw new Error('net'); };
    await mgr.applyChoice('merge');
    expect(a.db.get<{ idempotency_key: string }>('SELECT idempotency_key FROM outbox')!.idempotency_key).toBe(`${acc.id}:e1:insert`);
  });
});

void toWireRow;
