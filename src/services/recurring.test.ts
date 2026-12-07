import { describe, it, expect } from '@jest/globals';
import type { SqlDb } from '../contracts/db';
import type { NewRecurringRule, RecurringRule } from '../contracts/services';
import { occurrenceTransactionId } from '../domain/recurrence';
import { createServices } from './index';
import { setup } from './testUtil';

function world() {
  const s = setup();
  const acc = s.services.accounts.create({ name: 'A', type: 'bank', currency: 'USD' });
  const acc2 = s.services.accounts.create({ name: 'B', type: 'savings', currency: 'USD' });
  const eur = s.services.accounts.create({ name: 'E', type: 'bank', currency: 'EUR' });
  const cat = s.services.categories.create({ name: 'Rent', kind: 'expense' });
  const rec = s.services.recurring;
  const mk = (over: Partial<NewRecurringRule> = {}): RecurringRule => {
    const r = rec.create({ kind: 'expense', accountId: acc.id, categoryId: cat.id, amountMinor: 1000, frequency: 'monthly', startOn: '2025-01-31', ...over });
    if (!r.ok) throw new Error(r.message);
    return r.rule;
  };
  const occ = (ruleId?: string) => s.db.all<{ id: string; rule_id: string; due_on: string; status: string; transaction_id: string | null; deleted_at: number | null }>(
    `SELECT * FROM recurring_occurrences ${ruleId ? 'WHERE rule_id = ?' : ''} ORDER BY due_on`, ruleId ? [ruleId] : []);
  const txCount = () => s.db.get<{ n: number }>('SELECT COUNT(*) n FROM transactions')!.n;
  return { ...s, acc, acc2, eur, cat, rec, mk, occ, txCount };
}
const setOffset = (db: SqlDb, ms: number | null) => db.run('UPDATE sync_state SET clock_offset_ms = ? WHERE id = 1', [ms]);

describe('recurring rule validation (results, no throws)', () => {
  it('creates a rule with defaults and outbox row', () => {
    const w = world();
    const r = w.mk();
    expect(r).toMatchObject({ currency: 'USD', interval: 1, autoPost: false, isActive: true, endOn: null });
    expect(w.outbox().filter((o) => o.entity === 'recurring_rules').map((o) => o.operation)).toEqual(['insert']);
  });
  it.each<[string, Partial<NewRecurringRule>]>([
    ['bad amount', { amountMinor: 0 }],
    ['bad interval', { interval: 0 }],
    ['bad start', { startOn: '2025-13-01' }],
    ['end before start', { endOn: '2025-01-01' }],
    ['bad frequency', { frequency: 'hourly' as never }],
    ['unknown account', { accountId: 'nope' }],
    ['transfer without destination', { kind: 'transfer', categoryId: null }],
    ['transfer same account', { kind: 'transfer', categoryId: null, toAccountId: 'SAME' }],
    ['transfer with category', { kind: 'transfer', toAccountId: 'ACC2' }],
    ['cross-currency transfer without toAmount', { kind: 'transfer', categoryId: null, toAccountId: 'EUR' }],
    ['same-currency transfer with toAmount', { kind: 'transfer', categoryId: null, toAccountId: 'ACC2', toAmountMinor: 5 }],
    ['foreign currency without accountAmount', { currency: 'EUR' }],
    ['same currency with accountAmount', { accountAmountMinor: 5 }],
    ['unsupported currency', { currency: 'XXX' }],
    ['category kind mismatch', { kind: 'income' }],
    ['destination on expense', { toAccountId: 'ACC2' }],
  ])('rejects %s', (_n, over) => {
    const w = world();
    const o = { ...over } as Partial<NewRecurringRule>;
    if (o.toAccountId === 'SAME') o.toAccountId = w.acc.id;
    if (o.toAccountId === 'ACC2') o.toAccountId = w.acc2.id;
    if (o.toAccountId === 'EUR') o.toAccountId = w.eur.id;
    const r = w.rec.create({ kind: 'expense', accountId: w.acc.id, categoryId: w.cat.id, amountMinor: 1000, frequency: 'monthly', startOn: '2025-01-31', ...o });
    expect(r.ok).toBe(false);
    expect(w.db.all('SELECT 1 FROM recurring_rules')).toHaveLength(0);
  });
  it('accepts a multi-currency rule and cross-currency transfer', () => {
    const w = world();
    expect(w.mk({ currency: 'EUR', accountAmountMinor: 1100 })).toMatchObject({ currency: 'EUR', accountAmountMinor: 1100 });
    expect(w.mk({ kind: 'transfer', categoryId: null, toAccountId: w.eur.id, toAmountMinor: 900 })).toMatchObject({ toAmountMinor: 900 });
  });
});

describe('materializeDue', () => {
  it('generates month-end anchored occurrences up to today with deterministic ids; idempotent re-run', () => {
    const w = world();
    const rule = w.mk();
    const r1 = w.rec.materializeDue('2025-03-31');
    expect(r1).toMatchObject({ created: 3, remaining: 0, autoPosted: 0, autoPostPaused: false });
    expect(w.occ().map((o) => [o.due_on, o.status])).toEqual([['2025-01-31', 'pending'], ['2025-02-28', 'pending'], ['2025-03-31', 'pending']]);
    const ids = w.occ().map((o) => o.id);
    const outboxBefore = w.outbox().length;
    expect(w.rec.materializeDue('2025-03-31')).toMatchObject({ created: 0, remaining: 0 });
    expect(w.occ().map((o) => o.id)).toEqual(ids);
    expect(w.outbox().length).toBe(outboxBefore);
    expect(w.rec.listPendingOccurrences()[0].rule.id).toBe(rule.id);
  });
  it('caps at 36 per rule per run and reports the remainder; later runs continue', () => {
    const w = world();
    w.mk({ frequency: 'daily', startOn: '2025-01-01' }); // 100 days to 2025-04-10
    const r1 = w.rec.materializeDue('2025-04-10');
    expect(r1).toMatchObject({ created: 36, remaining: 64 });
    expect(w.occ().at(-1)!.due_on).toBe('2025-02-05'); // oldest first
    expect(w.rec.materializeDue('2025-04-10')).toMatchObject({ created: 36, remaining: 28 });
    expect(w.rec.materializeDue('2025-04-10')).toMatchObject({ created: 28, remaining: 0 });
    expect(w.occ()).toHaveLength(100);
  });
  it('respects end_on, inactive rules, future start, and rejects a bad today', () => {
    const w = world();
    w.mk({ startOn: '2025-01-10', endOn: '2025-02-10' });
    const off = w.mk({ startOn: '2025-01-10' });
    w.rec.update(off.id, { isActive: false });
    w.mk({ startOn: '2026-01-10' });
    expect(w.rec.materializeDue('2025-12-31').created).toBe(2);
    expect(() => w.rec.materializeDue('2025-02-30')).toThrow();
  });
  it('skipped occurrences are not regenerated', () => {
    const w = world();
    w.mk();
    w.rec.materializeDue('2025-01-31');
    const o = w.rec.listPendingOccurrences()[0];
    expect(w.rec.skipOccurrence(o.id)).toMatchObject({ ok: true });
    expect(w.rec.skipOccurrence(o.id)).toMatchObject({ ok: true });
    expect(w.rec.materializeDue('2025-01-31').created).toBe(0);
    expect(w.rec.listPendingOccurrences()).toHaveLength(0);
  });
});

describe('posting', () => {
  it('post creates a normal transaction with UUIDv5 id, source recurring, due date; double post is a no-op', () => {
    const w = world();
    const rule = w.mk({ merchant: 'Landlord', note: 'rent' });
    w.rec.materializeDue('2025-01-31');
    const o = w.rec.listPendingOccurrences()[0];
    const r = w.rec.postOccurrence(o.id);
    if (!r.ok) throw new Error(r.message);
    expect(r.transaction).toMatchObject({
      id: occurrenceTransactionId(rule.id, '2025-01-31'), occurredOn: '2025-01-31', source: 'recurring', amountMinor: 1000, merchant: 'Landlord',
      categoryId: w.cat.id, kind: 'expense',
    });
    expect(r.occurrence).toMatchObject({ status: 'posted', transactionId: r.transaction.id });
    const again = w.rec.postOccurrence(o.id);
    expect(again).toMatchObject({ ok: true, alreadyExisted: true });
    expect(w.txCount()).toBe(1);
    expect(w.rec.skipOccurrence(o.id)).toMatchObject({ ok: false, reason: 'not_pending' });
    expect(w.outbox().filter((x) => x.entity === 'transactions')).toHaveLength(1);
  });
  it('is not blocked by the duplicate heuristic (same amount same day twice)', () => {
    const w = world();
    w.mk({ startOn: '2025-01-05', frequency: 'daily' });
    w.mk({ startOn: '2025-01-05', frequency: 'daily' });
    w.rec.materializeDue('2025-01-05');
    for (const o of w.rec.listPendingOccurrences()) expect(w.rec.postOccurrence(o.id).ok).toBe(true);
    expect(w.txCount()).toBe(2);
  });
  it('two-device simulation: the same id means the second post is a duplicate no-op', () => {
    const a = world();
    const b = world();
    // Same rule id on both devices (as if synced): force deterministic ids.
    const mkSame = (w: ReturnType<typeof world>) => {
      const ids = ['rule-1'];
      const svc = createServices(w.db, { now: () => w.clock.t, newId: () => ids.shift() ?? 'x' });
      // accounts/categories ids differ per world; reuse each world's own.
      const r = svc.recurring.create({ kind: 'expense', accountId: w.acc.id, categoryId: w.cat.id, amountMinor: 700, frequency: 'monthly', startOn: '2025-02-01' });
      if (!r.ok) throw new Error(r.message);
      return svc;
    };
    const sa = mkSame(a); const sb = mkSame(b);
    sa.recurring.materializeDue('2025-02-01'); sb.recurring.materializeDue('2025-02-01');
    // Device A and B derive identical occurrence rows.
    expect(a.occ().map((o) => o.id)).toEqual(b.occ().map((o) => o.id));
    const ra = sa.recurring.postOccurrence(a.occ()[0].id);
    // Device B receives A's transaction via sync (row copied with its id), then user posts there too.
    const row = a.db.get<Record<string, string | number | null>>('SELECT * FROM transactions')!;
    const cols = Object.keys(row);
    b.db.run('PRAGMA foreign_keys = OFF');
    b.db.run(`INSERT INTO transactions (${cols.join(',')}) VALUES (${cols.map(() => '?').join(',')})`, cols.map((c) => c === 'account_id' ? b.acc.id : c === 'category_id' ? b.cat.id : row[c]));
    const rb = sb.recurring.postOccurrence(b.occ()[0].id);
    if (!ra.ok || !rb.ok) throw new Error('post failed');
    expect(rb.alreadyExisted).toBe(true);
    expect(rb.transaction.id).toBe(ra.transaction.id);
    expect(b.txCount()).toBe(1);
    expect(b.occ()[0]).toMatchObject({ status: 'posted', transaction_id: ra.transaction.id });
  });
  it('posts transfers (same and cross-currency) and multi-currency expenses', () => {
    const w = world();
    w.mk({ kind: 'transfer', categoryId: null, toAccountId: w.acc2.id, startOn: '2025-01-01', amountMinor: 500 });
    w.mk({ kind: 'transfer', categoryId: null, toAccountId: w.eur.id, toAmountMinor: 450, startOn: '2025-01-01', amountMinor: 500 });
    w.mk({ currency: 'EUR', accountAmountMinor: 1100, startOn: '2025-01-01' });
    w.rec.materializeDue('2025-01-01');
    for (const o of w.rec.listPendingOccurrences()) {
      const r = w.rec.postOccurrence(o.id);
      if (!r.ok) throw new Error(r.message);
    }
    const txs = w.services.transactions.list({}, { limit: 10, offset: 0 });
    expect(txs).toHaveLength(3);
    expect(txs.find((t) => t.kind === 'transfer' && t.toAmountMinor === 450)).toMatchObject({ toAccountId: w.eur.id });
    expect(txs.find((t) => t.kind === 'transfer' && t.toAmountMinor === null)).toMatchObject({ toAccountId: w.acc2.id });
    expect(txs.find((t) => t.kind === 'expense')).toMatchObject({ currency: 'EUR', accountAmountMinor: 1100 });
    // balances: transfer rows move money via the existing services
    expect(w.services.accounts.balanceMinor(w.acc2.id)).toBe(500);
  });
  it('post failure (archived account) returns a result and leaves the occurrence pending', () => {
    const w = world();
    w.mk({ startOn: '2025-01-01' });
    w.rec.materializeDue('2025-01-01');
    w.services.accounts.archive(w.acc.id);
    const r = w.rec.postOccurrence(w.rec.listPendingOccurrences()[0].id);
    expect(r).toMatchObject({ ok: false, reason: 'invalid' });
    expect(w.occ()[0].status).toBe('pending');
    expect(w.rec.postOccurrence('missing')).toMatchObject({ ok: false, reason: 'not_found' });
  });
  it('rolls back atomically when an outbox write fails mid-post', () => {
    const w = world();
    w.mk({ startOn: '2025-01-01' });
    w.rec.materializeDue('2025-01-01');
    const occId = w.rec.listPendingOccurrences()[0].id;
    let failOn = false;
    const flaky: SqlDb = {
      ...w.db,
      run: (sql, p) => { if (failOn && sql.includes('INSERT INTO outbox') && JSON.stringify(p).includes('recurring_occurrences')) throw new Error('disk full'); return w.db.run(sql, p); },
      all: (s, p) => w.db.all(s, p), get: (s, p) => w.db.get(s, p), transaction: (f) => w.db.transaction(f), close: () => w.db.close(),
    };
    const svc = createServices(flaky, { now: () => w.clock.t });
    failOn = true;
    expect(() => svc.recurring.postOccurrence(occId)).toThrow('disk full');
    failOn = false;
    expect(w.txCount()).toBe(0);
    expect(w.occ()[0]).toMatchObject({ status: 'pending', transaction_id: null });
    expect(w.outbox().filter((o) => o.entity === 'transactions')).toHaveLength(0);
    expect(w.rec.postOccurrence(occId).ok).toBe(true);
  });
});

describe('auto_post and clock skew', () => {
  it('auto-posts due occurrences when the clock is plausible (or unmeasured)', () => {
    const w = world();
    w.mk({ autoPost: true, startOn: '2025-01-31' });
    expect(w.rec.materializeDue('2025-02-28')).toMatchObject({ created: 2, autoPosted: 2, autoPostPaused: false });
    expect(w.txCount()).toBe(2);
    expect(w.occ().every((o) => o.status === 'posted')).toBe(true);
    setOffset(w.db, 120_000); // exactly 2 min is still fine
    w.rec.materializeDue('2025-03-31');
    expect(w.txCount()).toBe(3);
  });
  it('pauses auto-post when |skew| > 2 min, keeps occurrences pending, and posts after the clock recovers', () => {
    const w = world();
    w.mk({ autoPost: true, startOn: '2025-01-31' });
    setOffset(w.db, -120_001);
    expect(w.rec.materializeDue('2025-02-28')).toMatchObject({ created: 2, autoPosted: 0, autoPostPaused: true });
    expect(w.txCount()).toBe(0);
    expect(w.occ().every((o) => o.status === 'pending')).toBe(true);
    setOffset(w.db, 500);
    expect(w.rec.materializeDue('2025-02-28')).toMatchObject({ created: 0, autoPosted: 2, autoPostPaused: false });
  });
  it('manual rules are never auto-posted and skew does not flag them', () => {
    const w = world();
    w.mk();
    setOffset(w.db, 999_999);
    expect(w.rec.materializeDue('2025-01-31')).toMatchObject({ created: 1, autoPosted: 0, autoPostPaused: false });
  });
  it('auto-post failures are reported and do not abort other rules', () => {
    const w2 = world();
    w2.mk({ autoPost: true, startOn: '2025-01-01', accountId: w2.acc2.id });
    w2.mk({ autoPost: true, startOn: '2025-01-01' });
    w2.services.accounts.archive(w2.acc2.id);
    const r = w2.rec.materializeDue('2025-01-01');
    expect(r).toMatchObject({ created: 2, autoPosted: 1 });
    expect(r.autoPostFailures).toHaveLength(1);
  });
});

describe('edit and delete rules', () => {
  it('edit changes future/pending behaviour only; posted transactions are untouched', () => {
    const w = world();
    const rule = w.mk({ startOn: '2025-01-01' });
    w.rec.materializeDue('2025-02-01');
    const [o1, o2] = w.rec.listPendingOccurrences();
    const posted = w.rec.postOccurrence(o1.id);
    if (!posted.ok) throw new Error();
    const upd = w.rec.update(rule.id, { amountMinor: 2000, note: 'new' });
    expect(upd).toMatchObject({ ok: true, rule: { amountMinor: 2000 } });
    expect(w.services.transactions.get(posted.transaction.id)).toMatchObject({ amountMinor: 1000, note: null });
    const p2 = w.rec.postOccurrence(o2.id);
    expect(p2).toMatchObject({ ok: true, transaction: { amountMinor: 2000, note: 'new' } });
  });
  it('schedule change drops pending occurrences that are off the new schedule, keeps posted/skipped, then regenerates', () => {
    const w = world();
    const rule = w.mk({ startOn: '2025-01-01', frequency: 'weekly' });
    w.rec.materializeDue('2025-01-22'); // 01,08,15,22
    const [a, b] = w.rec.listPendingOccurrences();
    w.rec.postOccurrence(a.id);
    w.rec.skipOccurrence(b.id);
    expect(w.rec.update(rule.id, { frequency: 'monthly', endOn: '2025-03-01' })).toMatchObject({ ok: true });
    const live = w.occ().filter((o) => o.deleted_at === null).map((o) => [o.due_on, o.status]);
    expect(live).toEqual([['2025-01-01', 'posted'], ['2025-01-08', 'skipped']]); // 15, 22 deleted
    expect(w.rec.materializeDue('2025-06-01').created).toBe(2); // 02-01, 03-01 (end_on)
    expect(w.occ().filter((o) => o.deleted_at === null).map((o) => o.due_on)).toEqual(['2025-01-01', '2025-01-08', '2025-02-01', '2025-03-01']);
  });
  it('rejects account/currency changes and transfer-ness changes; unknown rule is not_found', () => {
    const w = world();
    const rule = w.mk();
    for (const p of [{ accountId: 'x' }, { currency: 'EUR' }, { toAccountId: 'x' }, { kind: 'transfer' }, { interval: 0 }, { amountMinor: -1 }, { accountAmountMinor: 3 }] as never[]) {
      expect(w.rec.update(rule.id, p)).toMatchObject({ ok: false, reason: 'invalid' });
    }
    expect(w.rec.update(rule.id, { kind: 'income' })).toMatchObject({ ok: false }); // category kind mismatch
    expect(w.rec.update('nope', { note: 'x' })).toMatchObject({ ok: false, reason: 'not_found' });
    expect(w.rec.update(rule.id, { amountMinor: 5 }).ok).toBe(true);
  });
  it('updated_at is monotonic even if the clock moves back', () => {
    const w = world();
    const rule = w.mk();
    w.clock.t -= 10_000;
    const r = w.rec.update(rule.id, { note: 'x' });
    if (!r.ok) throw new Error();
    expect(r.rule.updatedAt).toBeGreaterThan(rule.updatedAt);
  });
  it('delete soft-deletes the rule and pending occurrences, keeps posted transactions, is idempotent and stops materializing', () => {
    const w = world();
    const rule = w.mk({ startOn: '2025-01-01' });
    w.rec.materializeDue('2025-03-01');
    const [o1] = w.rec.listPendingOccurrences();
    const p = w.rec.postOccurrence(o1.id);
    if (!p.ok) throw new Error();
    expect(w.rec.delete(rule.id)).toEqual({ ok: true });
    expect(w.rec.delete(rule.id)).toEqual({ ok: true });
    expect(w.rec.delete('nope')).toMatchObject({ ok: false, reason: 'not_found' });
    expect(w.rec.list({ includeInactive: true })).toHaveLength(0);
    expect(w.rec.listPendingOccurrences()).toHaveLength(0);
    expect(w.services.transactions.get(p.transaction.id)).toBeDefined();
    expect(w.occ().filter((o) => o.deleted_at === null).map((o) => o.status)).toEqual(['posted']);
    expect(w.rec.materializeDue('2025-12-01').created).toBe(0);
    expect(w.rec.postOccurrence(w.occ()[1].id)).toMatchObject({ ok: false, reason: 'not_found' });
    const ops = w.outbox().filter((o) => o.entity === 'recurring_rules').map((o) => o.operation);
    expect(ops).toEqual(['insert', 'delete']);
  });
});

describe('list, pending and upcoming', () => {
  it('list hides inactive by default; pending listing is bounded and filtered by upTo', () => {
    const w = world();
    const r = w.mk({ frequency: 'daily', startOn: '2025-01-01' });
    w.rec.materializeDue('2025-01-10');
    expect(w.rec.listPendingOccurrences({ upTo: '2025-01-03' })).toHaveLength(3);
    expect(w.rec.listPendingOccurrences({ limit: 2 })).toHaveLength(2);
    w.rec.update(r.id, { isActive: false });
    expect(w.rec.list()).toHaveLength(0);
    expect(w.rec.list({ includeInactive: true })).toHaveLength(1);
  });
  it('upcoming is a pure bounded projection and does not write', () => {
    const w = world();
    const rule = w.mk({ frequency: 'daily', startOn: '2025-01-01' });
    const before = w.outbox().length;
    expect(w.rec.upcoming([rule], '2025-01-01', '2025-01-03').map((u) => u.dueOn)).toEqual(['2025-01-01', '2025-01-02', '2025-01-03']);
    expect(w.rec.upcoming([rule], '2025-01-01', '2035-01-01')).toHaveLength(400);
    expect(w.rec.upcoming([rule], 'bad', '2025-01-01')).toEqual([]);
    expect(w.occ()).toHaveLength(0);
    expect(w.outbox().length).toBe(before);
  });
});
