import { describe, it, expect } from '@jest/globals';
import { FakeServer } from './testing/fakeServer';
import { makeDevice, type TestDevice } from './testing/device';
import { WIRE_COLUMNS, toWireRow } from './columns';
import { SYNC_TABLES, type PushRequest, type SyncTransport } from '../contracts/sync';
import { readSyncState } from './syncState';
import { SyncEngine } from './engine';

const T = 1_700_000_000_000;
const setup = (hooks = {}, opts?: Parameters<typeof makeDevice>[3]) => {
  const server = new FakeServer(() => T + 1_000_000);
  const a = makeDevice('a', server.transport('device-a', hooks), T, opts);
  return { server, a };
};
const outboxCount = (d: TestDevice) => d.db.get<{ n: number }>('SELECT COUNT(*) AS n FROM outbox')!.n;
const acct = (d: TestDevice, name = 'Cash') => d.services.accounts.create({ name, type: 'cash', currency: 'USD' });
const row = (d: TestDevice, id: string) => d.db.get<Record<string, unknown>>('SELECT * FROM accounts WHERE id = ?', [id])!;

describe('push', () => {
  it('applies, writes canonical version, marks synced, empties outbox', async () => {
    const { server, a } = setup();
    const acc = acct(a);
    const rep = await a.engine.run();
    expect(rep).toMatchObject({ ok: true, pushed: 1 });
    expect(row(a, acc.id)).toMatchObject({ base_version: 1, sync_status: 'synced' });
    expect(outboxCount(a)).toBe(0);
    expect(server.get('accounts', acc.id)!.version).toBe(1);
  });
  it('retry after transport failure does not duplicate (stable key, server dedupes)', async () => {
    const { server, a } = setup({ failPushBefore: true });
    const acc = acct(a);
    expect((await a.engine.run()).ok).toBe(false);
    expect(outboxCount(a)).toBe(1);
    expect((await a.engine.run()).ok).toBe(true);
    expect(server.get('accounts', acc.id)!.version).toBe(1);
  });
  it('crash between server apply and local mark: re-push is safe', async () => {
    const { server, a } = setup({ failPushAfter: true });
    const acc = acct(a);
    expect((await a.engine.run()).ok).toBe(false);
    expect(server.get('accounts', acc.id)!.version).toBe(1);
    expect(outboxCount(a)).toBe(1); // nothing lost
    const rep = await a.engine.run();
    expect(rep).toMatchObject({ ok: true, pushed: 1 });
    expect(server.get('accounts', acc.id)!.version).toBe(1); // replayed, no second bump
    expect(row(a, acc.id)).toMatchObject({ base_version: 1, sync_status: 'synced' });
  });
  it('batches <= 200 ordered by created_at', async () => {
    const seen: number[] = [];
    const server = new FakeServer(() => T);
    const inner = server.transport('device-a');
    const t: SyncTransport = { ...inner, push: async (r: PushRequest) => { seen.push(r.changes.length); return inner.push(r); } };
    const a = makeDevice('a', t, T);
    for (let i = 0; i < 450; i++) { a.clock.t++; acct(a, `A${i}`); }
    await a.engine.run();
    expect(seen).toEqual([200, 200, 50]);
  });
  it('an edit made while the request is in flight is kept and re-based', async () => {
    const server = new FakeServer(() => T);
    const inner = server.transport('device-a');
    let a!: TestDevice; let once = true;
    const t: SyncTransport = { ...inner, push: async (r) => {
      const res = await inner.push(r);
      if (!once) return res;
      once = false;
      a.clock.t += 10; a.services.accounts.update(r.changes[0].id, { name: 'Edited' });
      return res;
    } };
    a = makeDevice('a', t, T);
    const acc = acct(a);
    await a.engine.run();
    expect(row(a, acc.id)).toMatchObject({ name: 'Edited', base_version: 1, sync_status: 'pending' });
    expect(a.db.all('SELECT idempotency_key FROM outbox')).toEqual([{ idempotency_key: `${acc.id}:1:update` }]);
    await a.engine.run();
    expect(server.get('accounts', acc.id)!.row.name).toBe('Edited');
    expect(outboxCount(a)).toBe(0);
  });
});

describe('rejection / parking', () => {
  it('marks rejected rows, parks after max attempts, never loops within a run', async () => {
    const server = new FakeServer(() => T);
    const inner = server.transport('device-a');
    let calls = 0;
    const t: SyncTransport = { ...inner, push: async (r) => { calls++; return { results: r.changes.map((c) => ({ idempotencyKey: c.idempotencyKey, status: 'rejected' as const, error: 'bad name' })) }; } };
    const a = makeDevice('a', t, T, { maxAttempts: 3 });
    acct(a);
    await a.engine.run();
    expect(calls).toBe(1);
    expect(a.db.get("SELECT status, attempts, last_error FROM outbox")).toEqual({ status: 'pending', attempts: 1, last_error: 'bad name' });
    await a.engine.run();
    const rep = await a.engine.run();
    expect(rep.parked).toBe(1);
    expect(a.db.get("SELECT status, attempts FROM outbox")).toEqual({ status: 'failed', attempts: 3 });
    const before = calls;
    await a.engine.run();
    expect(calls).toBe(before); // parked rows are not sent
  });
});

describe('conflicts (two devices)', () => {
  async function twoDevices() {
    const server = new FakeServer(() => T + 10_000_000);
    const a = makeDevice('a', server.transport('device-a'), T);
    const b = makeDevice('b', server.transport('device-b'), T);
    const acc = acct(a);
    await a.engine.run(); await b.engine.run();
    return { server, a, b, id: acc.id };
  }
  it('conflict_lost: canonical applied, outbox dropped, notice recorded', async () => {
    const { a, b, id } = await twoDevices();
    a.clock.t += 5000; a.services.accounts.update(id, { name: 'A-later' });
    b.clock.t += 1000; b.services.accounts.update(id, { name: 'B-earlier' });
    await a.engine.run();
    const rep = await b.engine.run();
    expect(rep.conflictsLost).toBe(1);
    expect(rep.notices.map((n) => n.id)).toContain(id);
    expect(row(b, id)).toMatchObject({ name: 'A-later', sync_status: 'synced', base_version: 2 });
    expect(outboxCount(b)).toBe(0);
  });
  it('conflict_won: accepted canonical is our row', async () => {
    const { server, a, b, id } = await twoDevices();
    b.clock.t += 1000; b.services.accounts.update(id, { name: 'B-earlier' });
    a.clock.t += 5000; a.services.accounts.update(id, { name: 'A-later' });
    await b.engine.run();
    const rep = await a.engine.run();
    expect(rep.conflictsWon).toBe(1);
    expect(row(a, id)).toMatchObject({ name: 'A-later', base_version: 3, sync_status: 'synced' });
    expect(server.get('accounts', id)!.row.name).toBe('A-later');
  });
  it('devices converge, including deletes (soft-deleted rows)', async () => {
    const { a, b } = await twoDevices();
    const acc = a.db.get<{ id: string }>('SELECT id FROM accounts')!;
    const r = a.services.transactions.create({ accountId: acc.id, kind: 'expense', amountMinor: 100, occurredOn: '2024-01-01', source: 'manual' });
    if (!r.ok) throw new Error();
    await a.engine.run(); await b.engine.run();
    expect(b.db.get('SELECT amount_minor FROM transactions WHERE id = ?', [r.transaction.id])).toEqual({ amount_minor: 100 });
    a.clock.t += 100; a.services.transactions.softDelete(r.transaction.id);
    await a.engine.run();
    const rep = await b.engine.run();
    expect(rep.pulled).toBe(1);
    expect(b.db.get<{ deleted_at: number | null }>('SELECT deleted_at FROM transactions WHERE id = ?', [r.transaction.id])!.deleted_at).not.toBeNull();
    for (const t of SYNC_TABLES) {
      const q = `SELECT id, base_version FROM ${t} ORDER BY id`;
      expect(b.db.all(q)).toEqual(a.db.all(q));
    }
  });
});

describe('pull', () => {
  it('pages, persists cursor, creates no outbox rows', async () => {
    const server = new FakeServer(() => T);
    const src = makeDevice('s', server.transport('device-s'), T);
    for (let i = 0; i < 7; i++) acct(src, `N${i}`);
    await src.engine.run();
    const pages: number[] = [];
    const inner = server.transport('device-a');
    const t: SyncTransport = { ...inner, pull: async (r) => { const x = await inner.pull(r); pages.push(x.changes.length); return x; } };
    const a = makeDevice('a', t, T, { pullLimit: 3 });
    const rep = await a.engine.run();
    expect(pages).toEqual([3, 3, 1]);
    expect(rep).toMatchObject({ pulled: 7, pullPages: 3, ok: true });
    expect(outboxCount(a)).toBe(0);
    expect(readSyncState(a.db).cursor).toBe(String(server.pull({ cursor: null, limit: 100 }).changes.length));
    const again = await a.engine.run();
    expect(again.pulled).toBe(0);
    expect(a.db.get('SELECT COUNT(*) AS n FROM accounts WHERE sync_status = \'synced\' AND base_version = 1')).toEqual({ n: 7 });
  });
  it('ignores rows whose version is not newer than local', async () => {
    const { server, a } = setup();
    const acc = acct(a);
    await a.engine.run();
    a.db.run("UPDATE accounts SET name = 'local' WHERE id = ?", [acc.id]);
    const rep = await a.engine.run(); // pull from persisted cursor: nothing
    expect(rep.pulled).toBe(0);
    // a stale re-delivery at the same version is skipped
    server.seed('accounts', acc.id, { ...toWireRow('accounts', row(a, acc.id)), name: 'srv' });
    a.db.run('UPDATE sync_state SET cursor = NULL');
    a.db.run('UPDATE accounts SET base_version = 5');
    const r2 = await a.engine.run();
    expect(r2.pullSkipped).toBe(1);
    expect(row(a, acc.id).name).toBe('local');
  });
});

describe('clock', () => {
  const lv = async (skew: number) => {
    const { a } = setup({ serverSkewMs: skew });
    const t0 = (a.clock.t); void t0;
    return a.engine.run();
  };
  it('warning levels and stored offset', async () => {
    // server time = T+1_000_000 (+skew); device clock = T  => base offset 1_000_000 ms (~16.7 min) => warn
    expect((await lv(0)).clockWarning).toBe('warn');
    expect((await lv(-1_000_000 + 30_000)).clockWarning).toBe('none');
    expect((await lv(3_600_000)).clockWarning).toBe('strong');
    const { a } = setup({ serverSkewMs: 0 });
    const rep = await a.engine.run();
    expect(rep.clockOffsetMs).toBe(1_000_000);
    expect(readSyncState(a.db)).toMatchObject({ clockOffsetMs: 1_000_000, clockOffsetAt: T });
  });
  it('edited_at corrected only when the server asks (or option set)', async () => {
    const edited = async (hooks: object, opts?: object) => {
      const server = new FakeServer(() => T + 600_000);
      const a = makeDevice('a', server.transport('device-a', hooks), T, opts);
      const acc = acct(a);
      await a.engine.run();
      return server.get('accounts', acc.id)!.editedAt;
    };
    expect(await edited({})).toBe(T);
    expect(await edited({ applyClockOffset: true })).toBe(T + 600_000);
    expect(await edited({}, { applyClockOffset: true })).toBe(T + 600_000);
  });
});

describe('single-flight', () => {
  it('a second run() while running returns the first promise', async () => {
    const { a } = setup();
    const p1 = a.engine.run(); const p2 = a.engine.run();
    expect(p2).toBe(p1);
    await p1;
    expect(a.engine.run()).not.toBe(p1);
  });
});

describe('whitelist', () => {
  it('equals schema columns minus local-only; wire rows exclude sync_status/base_version', () => {
    const d = makeDevice('x', new FakeServer().transport('x'));
    for (const t of SYNC_TABLES) {
      const cols = d.db.all<{ name: string }>(`SELECT name FROM pragma_table_info('${t}')`).map((c) => c.name)
        .filter((c) => c !== 'sync_status' && c !== 'base_version');
      expect([...WIRE_COLUMNS[t]].sort()).toEqual(cols.sort());
    }
    const acc = acct(d);
    const w = toWireRow('accounts', row(d, acc.id));
    expect(Object.keys(w)).not.toContain('sync_status');
    expect(Object.keys(w)).not.toContain('base_version');
  });
  it('push payload carries only whitelisted columns', async () => {
    const server = new FakeServer(() => T);
    const inner = server.transport('device-a');
    let sent: PushRequest | null = null;
    const a = makeDevice('a', { ...inner, push: async (r) => { sent = r; return inner.push(r); } }, T);
    acct(a);
    await a.engine.run();
    expect(Object.keys(sent!.changes[0].row).sort()).toEqual([...WIRE_COLUMNS.accounts].sort());
  });
});

describe('engine failure reporting', () => {
  it('handshake failure yields a report, not a throw', async () => {
    const { a } = setup({ failHandshake: true });
    const rep = await a.engine.run();
    expect(rep.ok).toBe(false);
    expect(rep.errors[0]).toMatchObject({ stage: 'handshake' });
  });
  it('unknown tables from a newer server are skipped', async () => {
    const server = new FakeServer(() => T);
    const inner = server.transport('device-a');
    const a = makeDevice('a', { ...inner, pull: async () => ({ changes: [{ table: 'future' as never, id: 'x', row: {}, serverVersion: 1, seq: 1 }], nextCursor: '1', hasMore: false, notices: [] }) }, T);
    const rep = await a.engine.run();
    expect(rep).toMatchObject({ ok: true, pullSkipped: 1 });
  });
});
void SyncEngine;
