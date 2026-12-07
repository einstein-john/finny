/**
 * ADR-014 acceptance criteria + isolation, against the real SQL on in-memory SQLite.
 */
import { describe, it, expect } from '@jest/globals';
import type { PushChange, PushResultItem } from '../../../src/contracts/sync';
import { RequestError, SyncEngine } from './syncEngine';
import { ConcurrentWriteError } from './types';
import {
  ACC, DAY, DEV_A, DEV_B, MIN, T0, TX1, TX2, USER_A, USER_B, change, setup, txRow,
} from '../testing/fixtures';

type Ctx = ReturnType<typeof setup>;
const push = (ctx: Ctx, user: string, deviceId: string, changes: PushChange[]) =>
  ctx.engine.push(user, { deviceId, changes });
const one = async (ctx: Ctx, user: string, deviceId: string, c: PushChange): Promise<PushResultItem> =>
  (await push(ctx, user, deviceId, [c])).results[0];
const count = (ctx: Ctx, sql: string, ...p: unknown[]) =>
  (ctx.db.prepare(sql).get(...p) as { n: number }).n;

describe('sequential edits (ADR-014)', () => {
  it('never conflict, even when the second device clock is a day behind', async () => {
    const ctx = setup();
    const r1 = await one(ctx, USER_A, DEV_A, change(TX1, 0, T0, { merchant: 'A' }));
    expect(r1).toMatchObject({ status: 'applied', canonical: { serverVersion: 1, editedAt: T0 } });

    ctx.clock.now = T0 + MIN;
    const r2 = await one(ctx, USER_A, DEV_B, change(TX1, 1, T0 + MIN - DAY, { merchant: 'B' }));
    expect(r2.status).toBe('applied');
    expect(r2.canonical).toMatchObject({ serverVersion: 2, row: { merchant: 'B' } });
    expect(count(ctx, 'SELECT COUNT(*) n FROM conflict_log')).toBe(0);
  });
});

describe('clock skew (ADR-014)', () => {
  it('clamps stamps more than 5 minutes in the future to server receipt time', async () => {
    const ctx = setup();
    const far = await one(ctx, USER_A, DEV_A, change(TX1, 0, T0 + 10 * MIN));
    expect(far.canonical?.editedAt).toBe(T0);
    const near = await one(ctx, USER_A, DEV_A, change(TX2, 0, T0 + 4 * MIN));
    expect(near.canonical?.editedAt).toBe(T0 + 4 * MIN);
  });

  it('a device with a clock a day ahead cannot win a real conflict against a later edit', async () => {
    const ctx = setup();
    await one(ctx, USER_A, DEV_A, change(TX1, 0, T0));
    ctx.clock.now = T0 + MIN;
    const ahead = await one(ctx, USER_A, DEV_A, change(TX1, 1, T0 + MIN + DAY, { merchant: 'ahead' }));
    expect(ahead).toMatchObject({ status: 'applied', canonical: { editedAt: T0 + MIN } }); // clamped
    ctx.clock.now = T0 + 2 * MIN;
    const later = await one(ctx, USER_A, DEV_B, change(TX1, 1, T0 + 2 * MIN - 1000, { merchant: 'later' }));
    expect(later).toMatchObject({ status: 'conflict_won', canonical: { serverVersion: 3, row: { merchant: 'later' } } });
  });
});

describe('idempotency (ADR-014 rule 7)', () => {
  it('a retried batch bumps server_version once and returns the stored result', async () => {
    const ctx = setup();
    const batch = [change(TX1, 0, T0), change(TX2, 0, T0)];
    const first = await push(ctx, USER_A, DEV_A, batch);
    ctx.clock.now = T0 + 5 * MIN;
    const retry = await push(ctx, USER_A, DEV_A, batch);
    expect(retry).toEqual(first);
    expect(count(ctx, 'SELECT COUNT(*) n FROM changes')).toBe(2);
    expect(count(ctx, 'SELECT MAX(server_version) n FROM sync_rows')).toBe(1);
  });

  it('a key repeated inside one batch is applied once', async () => {
    const ctx = setup();
    const c = change(TX1, 0, T0);
    const { results } = await push(ctx, USER_A, DEV_A, [c, c]);
    expect(results[1]).toEqual(results[0]);
    expect(count(ctx, 'SELECT COUNT(*) n FROM changes')).toBe(1);
  });

  it('keys are scoped per device: identical update keys from two devices are both decided', async () => {
    const ctx = setup();
    await one(ctx, USER_A, DEV_A, change(TX1, 0, T0));
    ctx.clock.now = T0 + MIN;
    const a = await one(ctx, USER_A, DEV_A, change(TX1, 1, T0 + 10_000, { merchant: 'A' }));
    const b = await one(ctx, USER_A, DEV_B, change(TX1, 1, T0 + 20_000, { merchant: 'B' }));
    expect(a.status).toBe('applied');
    expect(b.status).toBe('conflict_won');
  });
});

describe('delete vs edit (later corrected edited_at wins, including deleted_at)', () => {
  const del = (base: number, at: number) => change(TX1, base, at, { deleted_at: at }, 'delete');

  it('a later edit revives an earlier delete', async () => {
    const ctx = setup();
    await one(ctx, USER_A, DEV_A, change(TX1, 0, T0));
    ctx.clock.now = T0 + MIN;
    expect((await one(ctx, USER_A, DEV_A, del(1, T0 + 10_000))).status).toBe('applied');
    const edit = await one(ctx, USER_A, DEV_B, change(TX1, 1, T0 + 20_000, { merchant: 'kept' }));
    expect(edit).toMatchObject({ status: 'conflict_won', canonical: { row: { deleted_at: null, merchant: 'kept' } } });
  });

  it('a later delete beats an earlier edit', async () => {
    const ctx = setup();
    await one(ctx, USER_A, DEV_A, change(TX1, 0, T0));
    ctx.clock.now = T0 + MIN;
    await one(ctx, USER_A, DEV_B, change(TX1, 1, T0 + 10_000, { merchant: 'edit' }));
    const d = await one(ctx, USER_A, DEV_A, del(1, T0 + 20_000));
    expect(d).toMatchObject({ status: 'conflict_won', canonical: { row: { deleted_at: T0 + 20_000 } } });
  });

  it('an earlier delete loses to a later edit that arrived first', async () => {
    const ctx = setup();
    await one(ctx, USER_A, DEV_A, change(TX1, 0, T0));
    ctx.clock.now = T0 + MIN;
    await one(ctx, USER_A, DEV_B, change(TX1, 1, T0 + 20_000, { merchant: 'edit' }));
    const d = await one(ctx, USER_A, DEV_A, del(1, T0 + 10_000));
    expect(d).toMatchObject({ status: 'conflict_lost', canonical: { serverVersion: 2, row: { deleted_at: null } } });
  });
});

describe('conflict log and notices', () => {
  it('keeps the losing version and delivers a notice to the losing device once', async () => {
    const ctx = setup();
    await one(ctx, USER_A, DEV_A, change(TX1, 0, T0));
    ctx.clock.now = T0 + MIN;
    await one(ctx, USER_A, DEV_A, change(TX1, 1, T0 + 10_000, { merchant: 'loser' }));
    await one(ctx, USER_A, DEV_B, change(TX1, 1, T0 + 20_000, { merchant: 'winner' }));

    const log = ctx.db.prepare('SELECT * FROM conflict_log').all() as Record<string, unknown>[];
    expect(log).toHaveLength(1);
    expect(JSON.parse(String(log[0].losing_row_json)).merchant).toBe('loser');
    expect(log[0]).toMatchObject({ losing_device_id: DEV_A, winning_device_id: DEV_B, user_id: USER_A });

    const p1 = await ctx.engine.pull(USER_A, DEV_A, { cursor: null, limit: 100 });
    expect(p1.notices).toEqual([expect.objectContaining({ table: 'transactions', id: TX1 })]);
    const p2 = await ctx.engine.pull(USER_A, DEV_A, { cursor: p1.nextCursor, limit: 100 });
    expect(p2.notices).toEqual([]);
    const other = await ctx.engine.pull(USER_A, DEV_B, { cursor: null, limit: 100 });
    expect(other.notices).toEqual([]);
  });

  it('notifies the pushing device when its change loses', async () => {
    const ctx = setup();
    await one(ctx, USER_A, DEV_A, change(TX1, 0, T0));
    ctx.clock.now = T0 + MIN;
    await one(ctx, USER_A, DEV_A, change(TX1, 1, T0 + 20_000));
    const lost = await one(ctx, USER_A, DEV_B, change(TX1, 1, T0 + 10_000, { merchant: 'old' }));
    expect(lost.status).toBe('conflict_lost');
    const p = await ctx.engine.pull(USER_A, DEV_B, { cursor: null, limit: 10 });
    expect(p.notices).toHaveLength(1);
  });

  it('retention purge drops idempotency after 14 days and the conflict log after 30', async () => {
    const ctx = setup();
    await one(ctx, USER_A, DEV_A, change(TX1, 0, T0));
    ctx.clock.now = T0 + MIN;
    await one(ctx, USER_A, DEV_A, change(TX1, 1, T0 + 10_000));
    await one(ctx, USER_A, DEV_B, change(TX1, 1, T0 + 20_000));
    ctx.clock.now = T0 + 15 * DAY;
    await ctx.engine.purge();
    expect(count(ctx, 'SELECT COUNT(*) n FROM idempotency')).toBe(0);
    expect(count(ctx, 'SELECT COUNT(*) n FROM conflict_log')).toBe(1);
    ctx.clock.now = T0 + 31 * DAY;
    await ctx.engine.purge();
    expect(count(ctx, 'SELECT COUNT(*) n FROM conflict_log')).toBe(0);
    expect(count(ctx, 'SELECT COUNT(*) n FROM changes')).toBe(1); // latest version kept
    expect(count(ctx, 'SELECT COUNT(*) n FROM sync_rows WHERE seq > 0')).toBe(1);
  });
});

describe('convergence and concurrency', () => {
  it('two devices with concurrent edits converge to the same rows after pulling', async () => {
    const ctx = setup();
    await push(ctx, USER_A, DEV_A, [change(TX1, 0, T0), change(TX2, 0, T0)]);
    ctx.clock.now = T0 + MIN;
    await push(ctx, USER_A, DEV_A, [change(TX1, 1, T0 + 30_000, { merchant: 'A1' }), change(TX2, 1, T0 + 10_000, { merchant: 'A2' })]);
    await push(ctx, USER_A, DEV_B, [change(TX1, 1, T0 + 20_000, { merchant: 'B1' }), change(TX2, 1, T0 + 40_000, { merchant: 'B2' })]);

    const viewOf = async (dev: string) => {
      const p = await ctx.engine.pull(USER_A, dev, { cursor: null, limit: 500 });
      return Object.fromEntries(p.changes.map((c) => [c.id, { row: c.row, v: c.serverVersion }]));
    };
    const a = await viewOf(DEV_A);
    const b = await viewOf(DEV_B);
    expect(a).toEqual(b);
    expect(a[TX1].row.merchant).toBe('A1');
    expect(a[TX2].row.merchant).toBe('B2');
  });

  it('a write racing between read and commit is detected and re-decided (no lost update)', async () => {
    const ctx = setup();
    await one(ctx, USER_A, DEV_A, change(TX1, 0, T0));
    ctx.clock.now = T0 + MIN;
    // Simulate another request committing v2 after our read but before our commit.
    const otherDb = ctx.store.db;
    ctx.store.beforeCommit = () => {
      otherDb.prepare("UPDATE sync_rows SET server_version = 2, edited_at = ?, device_id = ?, row_json = json_set(row_json, '$.merchant', 'racer')")
        .run(T0 + 50_000, DEV_B);
    };
    const r = await one(ctx, USER_A, DEV_A, change(TX1, 1, T0 + 10_000, { merchant: 'mine' }));
    expect(r).toMatchObject({ status: 'conflict_lost', canonical: { serverVersion: 2, row: { merchant: 'racer' } } });
  });

  it('the version guard aborts the whole commit atomically when retries are exhausted', async () => {
    const ctx = setup();
    await one(ctx, USER_A, DEV_A, change(TX1, 0, T0));
    const engine = new SyncEngine(ctx.store, { now: () => T0 + MIN, maxCommitAttempts: 1 });
    ctx.store.beforeCommit = () => { ctx.db.prepare('UPDATE sync_rows SET server_version = 7').run(); };
    await expect(engine.push(USER_A, { deviceId: DEV_A, changes: [change(TX1, 1, T0 + 1000), change(TX2, 0, T0)] }))
      .rejects.toBeInstanceOf(ConcurrentWriteError);
    expect(count(ctx, 'SELECT COUNT(*) n FROM sync_rows WHERE seq > 0')).toBe(1); // TX2 not written either
    expect(count(ctx, 'SELECT COUNT(*) n FROM idempotency')).toBe(1);
  });

  it('pull pages by seq with hasMore and a stable cursor', async () => {
    const ctx = setup();
    const ids = [TX1, TX2, '44444444-4444-4444-8444-444444444444'];
    await push(ctx, USER_A, DEV_A, ids.map((id) => change(id, 0, T0)));
    const p1 = await ctx.engine.pull(USER_A, DEV_A, { cursor: null, limit: 2 });
    expect(p1.changes).toHaveLength(2);
    expect(p1.hasMore).toBe(true);
    const p2 = await ctx.engine.pull(USER_A, DEV_A, { cursor: p1.nextCursor, limit: 2 });
    expect(p2.changes.map((c) => c.id)).toEqual([ids[2]]);
    expect(p2.hasMore).toBe(false);
    expect(p2.changes[0].seq).toBeGreaterThan(p1.changes[1].seq);
  });
});

describe('security: per-user isolation', () => {
  it('user B can never read, overwrite or pull user A rows, even with guessed ids and keys', async () => {
    const ctx = setup();
    await one(ctx, USER_A, DEV_A, change(TX1, 0, T0, { merchant: 'secret' }));

    // Guessing A's id and version: B has no such row, so a base>0 update is rejected.
    const guess = await one(ctx, USER_B, DEV_A, change(TX1, 1, T0 + 1, { merchant: 'pwned' }));
    expect(guess).toEqual({ idempotencyKey: `${TX1}:1:upsert`, status: 'rejected', error: 'unknown baseVersion' });
    // Same id + same idempotency key + same device id: becomes B's own row, never A's stored result.
    const own = await one(ctx, USER_B, DEV_A, change(TX1, 0, T0, { merchant: 'b-own' }));
    expect(own).toMatchObject({ status: 'applied', canonical: { serverVersion: 1, row: { merchant: 'b-own' } } });

    const pullB = await ctx.engine.pull(USER_B, DEV_A, { cursor: null, limit: 500 });
    expect(pullB.changes.map((c) => c.row.merchant)).toEqual(['b-own']);
    const pullA = await ctx.engine.pull(USER_A, DEV_A, { cursor: null, limit: 500 });
    expect(pullA.changes.map((c) => c.row.merchant)).toEqual(['secret']);
    // A cursor taken from another user's stream reveals nothing extra.
    const pullB2 = await ctx.engine.pull(USER_B, DEV_A, { cursor: '0.0', limit: 500 });
    expect(pullB2.changes).toHaveLength(1);
  });

  it('a client-supplied user_id column is rejected, not trusted', async () => {
    const ctx = setup();
    const r = await one(ctx, USER_B, DEV_B, change(TX1, 0, T0, { user_id: USER_A } as never));
    expect(r).toMatchObject({ status: 'rejected', error: 'unknown column: user_id' });
    expect(count(ctx, 'SELECT COUNT(*) n FROM sync_rows WHERE seq > 0')).toBe(0);
  });
});

describe('validation: rejects only the bad change, never the batch', () => {
  it('unknown column, unknown table, wrong table shape and bad types are per-change rejections', async () => {
    const ctx = setup();
    const good = change(TX1, 0, T0);
    const badCol = change(TX2, 0, T0, { evil: 'x' } as never);
    const badTable = { ...change('55555555-5555-4555-8555-555555555555', 0, T0), table: 'users' } as unknown as PushChange;
    const recurring = { ...change('66666666-6666-4666-8666-666666666666', 0, T0), table: 'recurring_rules' } as PushChange; // tx columns
    const badAmount = change('77777777-7777-4777-8777-777777777777', 0, T0, { amount_minor: 12.5 });
    const { results } = await push(ctx, USER_A, DEV_A, [good, badCol, badTable, recurring, badAmount]);
    expect(results.map((r) => r.status)).toEqual(['applied', 'rejected', 'rejected', 'rejected', 'rejected']);
    expect(results.slice(1).map((r) => r.error)).toEqual([
      'unknown column: evil', 'unknown table', 'unknown column: occurred_on', 'amount_minor must be a positive integer',
    ]);
    expect(results[1].canonical).toBeUndefined();
  });

  it('rejects malformed changes without echoing unsafe input', async () => {
    const ctx = setup();
    const { results } = await push(ctx, USER_A, DEV_A, [
      null as never,
      'x' as never,
      { ...change(TX1, 0, T0), baseVersion: -1 },
      change(TX1, 0, T0, { occurred_on: '2026-02-30' }),
      change(TX1, 0, T0, { 'x"; DROP TABLE sync_rows;--': 1 } as never),
      { ...change(TX1, 0, T0), idempotencyKey: 'someone-elses-row' },
      { ...change(TX1, 0, T0), row: txRow(TX2) },
      change(TX1, 0, T0, { deleted_at: null }, 'delete'),
      change(TX1, 0, T0, { note: 'x'.repeat(20_000) }),
    ]);
    expect(results.every((r) => r.status === 'rejected')).toBe(true);
    expect(results[4].error).toBe('unknown column: column');
    expect(count(ctx, 'SELECT COUNT(*) n FROM sync_rows WHERE seq > 0')).toBe(0);
  });

  it('rejects an oversized push and malformed envelopes as a whole', async () => {
    const ctx = setup();
    const many = Array.from({ length: 201 }, () => change(TX1, 0, T0));
    await expect(push(ctx, USER_A, DEV_A, many)).rejects.toMatchObject({ status: 413 });
    await expect(ctx.engine.push(USER_A, { deviceId: DEV_A, changes: 'nope' })).rejects.toBeInstanceOf(RequestError);
    await expect(ctx.engine.push(USER_A, { deviceId: '../../etc', changes: [] })).rejects.toBeInstanceOf(RequestError);
    await expect(ctx.engine.push(USER_A, [])).rejects.toBeInstanceOf(RequestError);
    await expect(ctx.engine.pull(USER_A, DEV_A, { cursor: "1 OR 1=1", limit: 1 })).rejects.toBeInstanceOf(RequestError);
    await expect(ctx.engine.pull(USER_A, DEV_A, { cursor: null, limit: 0 })).rejects.toBeInstanceOf(RequestError);
    await expect(ctx.engine.pull(USER_A, null, { cursor: null, limit: 1 })).rejects.toBeInstanceOf(RequestError);
  });

  it('accepts and drops local-only columns; unknown enum codes pass as codes', async () => {
    const ctx = setup();
    const r = await one(ctx, USER_A, DEV_A, change(TX1, 0, T0, { sync_status: 'pending', base_version: 99, source: 'wallet_capture' }));
    expect(r.status).toBe('applied');
    expect(r.canonical?.row).not.toHaveProperty('sync_status');
    expect(r.canonical?.row).not.toHaveProperty('base_version');
    expect(r.canonical?.row.account_id).toBe(ACC);
  });
});

describe('recurring tables (ADR-016 columns from app migration v2)', () => {
  const RULE = '88888888-8888-4888-8888-888888888888';
  const ruleRow = (over: Record<string, unknown> = {}) => ({
    id: RULE, kind: 'expense', account_id: ACC, to_account_id: null, category_id: null, amount_minor: 999,
    currency: 'EUR', account_amount_minor: null, to_amount_minor: null, merchant: 'Gym', note: null,
    frequency: 'monthly', interval: 1, start_on: '2026-12-01', end_on: null, auto_post: 0, is_active: 1,
    created_at: T0, updated_at: T0, deleted_at: null, ...over,
  });
  const ruleChange = (row: Record<string, unknown>): PushChange => ({
    table: 'recurring_rules', id: RULE, operation: 'upsert', row: row as PushChange['row'],
    baseVersion: 0, editedAt: T0, idempotencyKey: RULE,
  });

  it('accepts a valid rule and an occurrence, rejects a zero interval', async () => {
    const ctx = setup();
    expect((await one(ctx, USER_A, DEV_A, ruleChange(ruleRow()))).status).toBe('applied');
    const occ = '99999999-9999-4999-8999-999999999999';
    const o = await one(ctx, USER_A, DEV_A, {
      table: 'recurring_occurrences', id: occ, operation: 'upsert', baseVersion: 0, editedAt: T0, idempotencyKey: occ,
      row: { id: occ, rule_id: RULE, due_on: '2026-12-01', status: 'pending', transaction_id: null, created_at: T0, updated_at: T0, deleted_at: null },
    });
    expect(o.status).toBe('applied');
    const bad = await one(ctx, USER_B, DEV_A, ruleChange(ruleRow({ interval: 0 })));
    expect(bad).toMatchObject({ status: 'rejected', error: 'interval must be a positive integer' });
  });
});
