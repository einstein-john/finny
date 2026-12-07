/**
 * Security-review regressions (replay, missing parents, prototype keys, shared limits, quotas).
 * Each of these failed on the code before the fixes (see the per-test notes).
 */
import { describe, it, expect } from '@jest/globals';
import { FIELD_LIMITS } from '../../../src/contracts/limits';
import type { PushChange, WireRow } from '../../../src/contracts/sync';
import { createApp } from '../app';
import { RequestError, SyncEngine } from './syncEngine';
import { validateChange } from './validators';
import { ACC, DEV_A, T0, TX1, TX2, USER_A, change, setup } from '../testing/fixtures';

const ACC2 = '44444444-4444-4444-8444-444444444444';
const MISSING = '99999999-9999-4999-8999-999999999999';

const accRow = (id: string, over: Partial<WireRow> = {}): WireRow => ({
  id, name: 'Cash', type: 'cash', currency: 'USD', opening_balance_minor: 0, is_archived: 0, sort_order: 0,
  created_at: T0, updated_at: T0, deleted_at: null, ...over,
});
const accChange = (id: string, base: number, over: Partial<WireRow> = {}, key?: string): PushChange => ({
  table: 'accounts', id, operation: 'upsert', row: accRow(id, over), baseVersion: base, editedAt: T0,
  idempotencyKey: key ?? (base === 0 ? id : `${id}:${base}:upsert`),
});
type Ctx = ReturnType<typeof setup>;
const push = (ctx: Ctx, changes: PushChange[], user = USER_A, dev = DEV_A) => ctx.engine.push(user, { deviceId: dev, changes });
const n = (ctx: Ctx, sql: string) => (ctx.db.prepare(sql).get() as { n: number }).n;

describe('idempotency replay (hash of payload)', () => {
  it('same key + same payload replays the stored result with no second version bump', async () => {
    const ctx = setup();
    const a = await push(ctx, [accChange(ACC2, 0)]);
    const b = await push(ctx, [accChange(ACC2, 0)]);
    expect(b.results[0]).toEqual(a.results[0]);
    expect(b.results[0].canonical?.serverVersion).toBe(1);
  });

  it('same key + DIFFERENT payload is a new change: evaluated normally and recorded under the new hash', async () => {
    const ctx = setup();
    const first = await push(ctx, [accChange(ACC2, 0, { name: 'Old' })]);
    expect(first.results[0].canonical?.serverVersion).toBe(1);
    // Re-queued insert (same key = id, baseVersion 0) with a renamed row: before the fix this replayed 'Old'.
    ctx.clock.now = T0 + 60_000;
    const second = await push(ctx, [{ ...accChange(ACC2, 0, { name: 'Renamed', updated_at: T0 + 60_000 }), editedAt: T0 + 60_000 }]);
    expect(second.results[0].status).toBe('conflict_won');
    expect(second.results[0].canonical?.row.name).toBe('Renamed');
    const pull = await ctx.engine.pull(USER_A, DEV_A, { cursor: null, limit: 50 });
    expect(pull.changes.find((c) => c.id === ACC2)?.row.name).toBe('Renamed');
    // and the new payload is now the one replayed on retry
    const retry = await push(ctx, [{ ...accChange(ACC2, 0, { name: 'Renamed', updated_at: T0 + 60_000 }), editedAt: T0 + 60_000 }]);
    expect(retry.results[0]).toEqual(second.results[0]);
    expect(n(ctx, 'SELECT COUNT(*) n FROM idempotency')).toBe(1);
  });

  it('legacy idempotency rows without a hash are not replayed', async () => {
    const ctx = setup();
    await push(ctx, [accChange(ACC2, 0, { name: 'Old' })]);
    ctx.db.prepare('UPDATE idempotency SET payload_hash = NULL').run();
    ctx.clock.now = T0 + 1000;
    const r = await push(ctx, [{ ...accChange(ACC2, 0, { name: 'New', updated_at: T0 + 1000 }), editedAt: T0 + 1000 }]);
    expect(r.results[0].canonical?.row.name).toBe('New');
  });
});

describe('missing_parent', () => {
  it('rejects a child whose account does not exist for this user and writes nothing', async () => {
    const ctx = setup();
    const r = await push(ctx, [change(TX1, 0, T0, { account_id: MISSING })]);
    expect(r.results[0]).toMatchObject({ status: 'rejected', error: 'missing_parent' });
    expect(n(ctx, 'SELECT COUNT(*) n FROM sync_rows WHERE seq > 0')).toBe(0);
  });

  it('accepts a parent pushed earlier, and parent + child in the same batch (any order)', async () => {
    const ctx = setup();
    const ok = await push(ctx, [change(TX1, 0, T0, { account_id: ACC2 }), accChange(ACC2, 0)]);
    expect(ok.results.map((x) => x.status)).toEqual(['applied', 'applied']);
    const again = await push(ctx, [change(TX2, 0, T0, { account_id: ACC2, category_id: null })]);
    expect(again.results[0].status).toBe('applied');
  });

  it('checks every FK-like column (to_account_id, category_id, transaction_id, rule_id)', async () => {
    const ctx = setup();
    const t = await push(ctx, [change(TX1, 0, T0, { kind: 'transfer', to_account_id: MISSING, category_id: null })]);
    expect(t.results[0].error).toBe('missing_parent');
    const c = await push(ctx, [change(TX2, 0, T0, { category_id: MISSING })]);
    expect(c.results[0].error).toBe('missing_parent');
    const item: PushChange = {
      table: 'transaction_items', id: MISSING, operation: 'upsert', baseVersion: 0, editedAt: T0, idempotencyKey: MISSING,
      row: { id: MISSING, transaction_id: TX1, name: 'x', amount_minor: 1, quantity: 1, category_id: null, created_at: T0, updated_at: T0, deleted_at: null },
    };
    expect((await push(ctx, [item])).results[0].error).toBe('missing_parent');
  });

  it('is per user: another user\'s parent does not count', async () => {
    const ctx = setup();
    await push(ctx, [accChange(ACC2, 0)], USER_A);
    const r = await push(ctx, [change(TX1, 0, T0, { account_id: ACC2 })], 'user-b', 'device-bbbb-2');
    expect(r.results[0].error).toBe('missing_parent');
  });

  it('a child of a parent rejected in the same batch is rejected too', async () => {
    const ctx = setup();
    const bad = accChange(ACC2, 0, { name: '' }); // invalid parent -> rejected by the validator
    const r = await push(ctx, [bad, change(TX1, 0, T0, { account_id: ACC2 })]);
    expect(r.results.map((x) => x.status)).toEqual(['rejected', 'rejected']);
    expect(r.results[1].error).toBe('missing_parent');
  });
});

describe('prototype keys', () => {
  const id = '11111111-1111-4111-8111-111111111111';
  const base = { table: 'accounts', id, operation: 'upsert', baseVersion: 0, editedAt: 1, idempotencyKey: id };
  it('validator rejects __proto__/constructor/toString as unknown columns and never throws', () => {
    for (const k of ['__proto__', 'constructor', 'toString', 'hasOwnProperty']) {
      const row = JSON.parse(`{"id":"${id}","${k}":{}}`);
      const out = validateChange({ ...base, row });
      expect(out.ok).toBe(false);
      if (!out.ok) expect(out.error).toMatch(/^unknown column: /);
    }
  });
  it('over HTTP: status rejected for that change, no 500', async () => {
    const ctx = setup();
    const app = createApp<object>({
      storeFor: () => ctx.store, now: () => ctx.clock.now,
      authHandler: async () => new Response('x'), resolveUserId: async () => USER_A,
    });
    const body = `{"deviceId":"${DEV_A}","changes":[{"table":"accounts","id":"${id}","operation":"upsert","baseVersion":0,"editedAt":1,"idempotencyKey":"${id}","row":{"id":"${id}","__proto__":{"x":1}}}]}`;
    const res = await app.request('/v1/sync/push', { method: 'POST', headers: { 'content-type': 'application/json' }, body }, {});
    expect(res.status).toBe(200);
    expect((await res.json()).results[0].status).toBe('rejected');
  });
});

describe('shared field limits', () => {
  it('server rejects a 150-char account name; accepts exactly the shared limit', () => {
    const id = ACC2;
    const mk = (name: string) => validateChange({ ...accChange(id, 0, { name }), idempotencyKey: id });
    expect(mk('x'.repeat(150)).ok).toBe(false);
    expect(mk('x'.repeat(FIELD_LIMITS.name)).ok).toBe(true);
    expect(mk('x'.repeat(FIELD_LIMITS.name + 1)).ok).toBe(false);
  });
});

describe('per-user quotas', () => {
  it('rejects NEW rows beyond maxRowsPerUser with quota_exceeded, still allows updates', async () => {
    const ctx = setup();
    const engine = new SyncEngine(ctx.store, { now: () => ctx.clock.now, maxRowsPerUser: 3 }); // fixture seeds 1 row (ACC)
    const ids = ['a', 'b', 'c'].map((c) => `${c.repeat(8)}-aaaa-4aaa-8aaa-aaaaaaaaaaaa`);
    const res = await engine.push(USER_A, { deviceId: DEV_A, changes: ids.map((i) => accChange(i, 0)) });
    expect(res.results.map((r) => r.status)).toEqual(['applied', 'applied', 'rejected']);
    expect(res.results[2].error).toBe('quota_exceeded');
    const upd = await engine.push(USER_A, { deviceId: DEV_A, changes: [accChange(ids[0], 1, { name: 'renamed' })] });
    expect(upd.results[0].status).toBe('applied');
  });

  it('limits devices per user: a new device beyond the cap is rejected; known devices keep working', async () => {
    const ctx = setup();
    const engine = new SyncEngine(ctx.store, { now: () => ctx.clock.now, maxDevicesPerUser: 2 });
    const push1 = (dev: string) => engine.push(USER_A, { deviceId: dev, changes: [accChange(ACC2, 0, {}, ACC2 + ':' + dev)] });
    expect((await push1('device-0001')).results[0].status).toBe('applied');
    expect((await push1('device-0002')).results[0].status).not.toBe('rejected');
    const third = await push1('device-0003');
    expect(third.results[0]).toMatchObject({ status: 'rejected', error: 'quota_exceeded' });
    expect((await push1('device-0001')).results[0].status).not.toBe('rejected');
    await expect(engine.handshake(USER_A, 'device-0003')).rejects.toMatchObject({ status: 403, message: 'quota_exceeded' });
    await expect(engine.handshake(USER_A, 'device-0002')).resolves.toBeDefined();
    expect(RequestError).toBeDefined();
  });
});
