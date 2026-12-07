import { describe, it, expect } from '@jest/globals';
import type { SqlDb } from '../contracts/db';
import { createServices } from './index';
import { setup } from './testUtil';

function basics() {
  const s = setup();
  const acc = s.services.accounts.create({ name: 'Cash', type: 'cash', currency: 'USD', openingBalanceMinor: 10000 });
  const food = s.services.categories.create({ name: 'Food', kind: 'expense' });
  const salary = s.services.categories.create({ name: 'Salary', kind: 'income' });
  return { ...s, acc, food, salary };
}

describe('accounts', () => {
  it('creates, lists, validates', () => {
    const { services } = setup();
    const a = services.accounts.create({ name: ' Main ', type: 'bank', currency: 'EUR' });
    expect(a).toMatchObject({ name: 'Main', openingBalanceMinor: 0, isArchived: false, syncStatus: 'pending' });
    expect(() => services.accounts.create({ name: '', type: 'bank', currency: 'EUR' })).toThrow();
    expect(() => services.accounts.create({ name: 'x', type: 'bogus' as never, currency: 'EUR' })).toThrow(/type/);
    expect(() => services.accounts.create({ name: 'x', type: 'bank', currency: 'XYZ' })).toThrow(/currency/i);
    expect(() => services.accounts.create({ name: 'x', type: 'bank', currency: 'EUR', openingBalanceMinor: 1.5 })).toThrow();
    expect(services.accounts.list()).toHaveLength(1);
  });
  it('archive hides from default list; update missing throws', () => {
    const { services, acc } = basics();
    services.accounts.archive(acc.id);
    expect(services.accounts.list()).toHaveLength(0);
    expect(services.accounts.list({ includeArchived: true })).toHaveLength(1);
    expect(() => services.accounts.update('nope', { name: 'x' })).toThrow(/not found/);
    expect(() => services.accounts.balanceMinor('nope')).toThrow();
  });
  it('currency can change only while there are no transactions', () => {
    const { services, acc } = basics();
    const upd = services.accounts as unknown as { update(id: string, p: { currency: string }): unknown };
    expect(() => upd.update(acc.id, { currency: 'JPY' })).not.toThrow();
    services.transactions.create({ accountId: acc.id, kind: 'expense', amountMinor: 5, occurredOn: '2024-01-01', source: 'manual' });
    expect(() => upd.update(acc.id, { currency: 'EUR' })).toThrow(/cannot change/);
  });
  it('balance is derived, ignores soft-deleted', () => {
    const { services, acc, salary, food } = basics();
    const t = (kind: 'income' | 'expense', amt: number, cat: string, d: string) => {
      const r = services.transactions.create({ accountId: acc.id, kind, categoryId: cat, amountMinor: amt, occurredOn: d, source: 'manual' });
      if (!r.ok) throw new Error(r.reason);
      return r.transaction;
    };
    t('income', 5000, salary.id, '2024-01-01');
    const e = t('expense', 1234, food.id, '2024-01-02');
    expect(services.accounts.balanceMinor(acc.id)).toBe(10000 + 5000 - 1234);
    services.transactions.softDelete(e.id);
    expect(services.accounts.balanceMinor(acc.id)).toBe(15000);
  });
});

describe('categories', () => {
  it('validates kind, parent and cycles', () => {
    const { services, food, salary } = basics();
    const child = services.categories.create({ name: 'Snacks', kind: 'expense', parentId: food.id });
    expect(child.parentId).toBe(food.id);
    expect(() => services.categories.create({ name: 'x', kind: 'expense', parentId: salary.id })).toThrow(/same kind/);
    expect(() => services.categories.create({ name: 'x', kind: 'expense', parentId: 'zzz' })).toThrow();
    expect(() => services.categories.create({ name: 'x', kind: 'transfer' as never })).toThrow();
    expect(() => services.categories.update(food.id, { parentId: child.id })).toThrow(/ancestor/);
    expect(() => services.categories.update(food.id, { parentId: food.id })).toThrow(/ancestor/);
    expect(services.categories.update(child.id, { parentId: null }).parentId).toBeNull();
    expect(services.categories.list({ kind: 'income' })).toHaveLength(1);
    services.categories.archive(salary.id);
    expect(services.categories.list({ kind: 'income' })).toHaveLength(0);
  });
});

describe('transactions.create', () => {
  const base = (acc: string, over = {}) => ({ accountId: acc, kind: 'expense' as const, amountMinor: 1500, occurredOn: '2024-03-10', source: 'manual' as const, ...over });

  it('creates, copies currency from account, writes outbox insert keyed by id', () => {
    const { services, acc, food, outbox } = basics();
    const r = services.transactions.create(base(acc.id, { categoryId: food.id, merchant: ' Shop ' }));
    if (!r.ok) throw new Error('expected ok');
    expect(r.alreadyExisted).toBe(false);
    expect(r.transaction).toMatchObject({ currency: 'USD', merchant: 'Shop', syncStatus: 'pending' });
    const ob = outbox().filter((o) => o.entity === 'transactions');
    expect(ob).toHaveLength(1);
    expect(ob[0]).toMatchObject({ operation: 'insert', idempotency_key: r.transaction.id });
  });

  it('Rule 1: same id is ignored and returns existing', () => {
    const { services, acc, outbox } = basics();
    const id = services.transactions.newId();
    const a = services.transactions.create(base(acc.id, { id }));
    const b = services.transactions.create(base(acc.id, { id, amountMinor: 999 }));
    expect(a.ok && !a.alreadyExisted).toBe(true);
    expect(b.ok && b.alreadyExisted && b.transaction.amountMinor).toBe(1500);
    expect(outbox().filter((o) => o.entity === 'transactions')).toHaveLength(1);
    // soft-deleted original is not resurrected by a retry
    services.transactions.softDelete(id);
    const c = services.transactions.create(base(acc.id, { id }));
    expect(c.ok && c.alreadyExisted).toBe(true);
    expect(services.transactions.get(id)).toBeUndefined();
  });

  it('Rule 2: similar live transaction blocks unless confirmed', () => {
    const { services, acc, db } = basics();
    const first = services.transactions.create(base(acc.id));
    if (!first.ok) throw new Error();
    const dup = services.transactions.create(base(acc.id, { occurredOn: '2024-03-11' }));
    expect(dup).toMatchObject({ ok: false, reason: 'possible_duplicate' });
    if (!dup.ok && dup.reason === 'possible_duplicate') expect(dup.similar.id).toBe(first.transaction.id);
    expect(db.all('SELECT 1 FROM transactions')).toHaveLength(1);
    expect(services.transactions.create(base(acc.id, { occurredOn: '2024-03-09' })).ok).toBe(false);
    // boundaries: 2 days apart, different amount, different account => allowed
    expect(services.transactions.create(base(acc.id, { occurredOn: '2024-03-12' })).ok).toBe(true);
    expect(services.transactions.create(base(acc.id, { amountMinor: 1501 })).ok).toBe(true);
    const acc2 = services.accounts.create({ name: 'B', type: 'bank', currency: 'USD' });
    expect(services.transactions.create(base(acc2.id)).ok).toBe(true);
    // confirmed
    expect(services.transactions.create(base(acc.id, { confirmedNotDuplicate: true })).ok).toBe(true);
  });

  it('Rule 2 ignores soft-deleted transactions', () => {
    const { services, acc } = basics();
    const a = services.transactions.create(base(acc.id));
    if (!a.ok) throw new Error();
    services.transactions.softDelete(a.transaction.id);
    expect(services.transactions.create(base(acc.id)).ok).toBe(true);
  });

  it('rejects invalid input without saving', () => {
    const { services, acc, food, salary, db } = basics();
    const bad = (over: object) => {
      const r = services.transactions.create(base(acc.id, over));
      expect(r).toMatchObject({ ok: false, reason: 'invalid' });
    };
    bad({ amountMinor: 0 });
    bad({ amountMinor: -5 });
    bad({ amountMinor: 1.5 });
    bad({ amountMinor: Number.MAX_SAFE_INTEGER + 2 });
    bad({ occurredOn: '2024-02-30' });
    bad({ occurredOn: 'yesterday' });
    bad({ kind: 'transfer' });
    bad({ source: 'telepathy' });
    bad({ categoryId: salary.id }); // kind mismatch
    bad({ categoryId: 'missing' });
    bad({ accountId: 'missing' });
    bad({ id: '' });
    bad({ note: 'x'.repeat(2001) });
    services.categories.archive(food.id);
    bad({ categoryId: food.id });
    services.accounts.archive(acc.id);
    bad({});
    expect(db.all('SELECT 1 FROM transactions')).toHaveLength(0);
    expect(db.all("SELECT 1 FROM outbox WHERE entity='transactions'")).toHaveLength(0);
  });

  it('accepts boundary amounts', () => {
    const { services, acc } = basics();
    expect(services.transactions.create(base(acc.id, { amountMinor: 1 })).ok).toBe(true);
    expect(services.transactions.create(base(acc.id, { amountMinor: Number.MAX_SAFE_INTEGER })).ok).toBe(true);
  });
});

describe('transactions update/delete/list', () => {
  function withTx() {
    const ctx = basics();
    const r = ctx.services.transactions.create({ accountId: ctx.acc.id, kind: 'expense', categoryId: ctx.food.id, amountMinor: 700, occurredOn: '2024-05-05', merchant: 'Cafe_100%', source: 'manual' });
    if (!r.ok) throw new Error();
    return { ...ctx, tx: r.transaction };
  }

  it('update outbox key is id:baseVersion:operation; edits before a sync collapse into one pending row (ADR-014)', () => {
    const { services, tx, outbox } = withTx();
    services.transactions.update(tx.id, { note: 'a' });
    const u2 = services.transactions.update(tx.id, { note: 'b' });
    const ups = outbox().filter((o) => o.operation === 'update');
    expect(ups).toHaveLength(1);
    expect(ups[0].idempotency_key).toBe(`${tx.id}:0:update`);
    expect(JSON.parse(ups[0].payload_json).note).toBe('b'); // latest payload wins
    expect(u2.updatedAt).toBeGreaterThan(tx.updatedAt); // updated_at still strictly increases per row
  });

  it('update validates and can clear category', () => {
    const { services, tx, salary } = withTx();
    expect(() => services.transactions.update('nope', {})).toThrow(/not found/);
    expect(() => services.transactions.update(tx.id, { amountMinor: 0 })).toThrow();
    expect(() => services.transactions.update(tx.id, { occurredOn: '2024-99-01' })).toThrow();
    expect(() => services.transactions.update(tx.id, { kind: 'income' })).toThrow(/kind/); // category is expense
    expect(() => services.transactions.update(tx.id, { categoryId: salary.id })).toThrow();
    const u = services.transactions.update(tx.id, { kind: 'income', categoryId: salary.id, merchant: '' });
    expect(u).toMatchObject({ kind: 'income', categoryId: salary.id, merchant: null });
    expect(services.transactions.update(tx.id, { categoryId: null }).categoryId).toBeNull();
  });

  it('soft delete hides, writes delete outbox, undo restores', () => {
    const { services, tx, db, outbox, clock } = withTx();
    clock.t += 1000;
    services.transactions.softDelete(tx.id);
    services.transactions.softDelete(tx.id); // idempotent
    expect(services.transactions.get(tx.id)).toBeUndefined();
    expect(services.transactions.list({}, { limit: 10, offset: 0 })).toHaveLength(0);
    expect(db.get('SELECT deleted_at FROM transactions WHERE id = ?', [tx.id])).not.toBeUndefined();
    expect(outbox().filter((o) => o.operation === 'delete')).toHaveLength(1);
    clock.t += 1000;
    services.transactions.undoDelete(tx.id);
    services.transactions.undoDelete(tx.id);
    expect(services.transactions.get(tx.id)?.id).toBe(tx.id);
    expect(db.get<{ deleted_at: number | null }>('SELECT deleted_at FROM transactions WHERE id = ?', [tx.id])?.deleted_at).toBeNull();
    expect(outbox().map((o) => o.operation)).toContain('update');
    expect(() => services.transactions.softDelete('nope')).toThrow();
    expect(() => services.transactions.undoDelete('nope')).toThrow();
    expect(() => services.transactions.update(tx.id, {})).not.toThrow();
  });

  it('update on a soft-deleted transaction fails', () => {
    const { services, tx } = withTx();
    services.transactions.softDelete(tx.id);
    expect(() => services.transactions.update(tx.id, { note: 'x' })).toThrow(/not found/);
  });

  it('list filters, escapes search wildcards, orders and paginates', () => {
    const { services, acc, food, salary } = basics();
    const mk = (over: object) => services.transactions.create({ accountId: acc.id, kind: 'expense', categoryId: food.id, amountMinor: 100, occurredOn: '2024-01-01', source: 'manual', confirmedNotDuplicate: true, ...over });
    mk({ occurredOn: '2024-01-05', merchant: '100% Juice' });
    mk({ occurredOn: '2024-02-05', merchant: 'Juice bar', amountMinor: 200 });
    mk({ occurredOn: '2024-03-05', kind: 'income', categoryId: salary.id, note: 'bonus', amountMinor: 300 });
    const ids = (f: object, p = { limit: 10, offset: 0 }) => services.transactions.list(f, p).map((t) => t.occurredOn);
    expect(ids({})).toEqual(['2024-03-05', '2024-02-05', '2024-01-05']);
    expect(ids({ from: '2024-02-01', to: '2024-02-28' })).toEqual(['2024-02-05']);
    expect(ids({ kind: 'income' })).toEqual(['2024-03-05']);
    expect(ids({ categoryId: food.id })).toHaveLength(2);
    expect(ids({ accountId: 'other' })).toHaveLength(0);
    expect(ids({ search: '100%' })).toEqual(['2024-01-05']); // % is literal
    expect(ids({ search: 'JUICE' })).toHaveLength(2);
    expect(ids({ search: 'bonus' })).toEqual(['2024-03-05']);
    expect(ids({}, { limit: 1, offset: 1 })).toEqual(['2024-02-05']);
    expect(() => services.transactions.list({}, { limit: 0, offset: 0 })).toThrow();
    expect(() => services.transactions.list({}, { limit: 5, offset: -1 })).toThrow();
  });
});

describe('budgets', () => {
  function seedMonth() {
    const ctx = basics();
    const { services, acc, food } = ctx;
    const snacks = services.categories.create({ name: 'Snacks', kind: 'expense', parentId: food.id });
    const fun = services.categories.create({ name: 'Fun', kind: 'expense' });
    const add = (cat: string | null, amt: number, d: string, kind: 'expense' | 'income' = 'expense', accountId = acc.id) => {
      const r = services.transactions.create({ accountId, kind, categoryId: cat, amountMinor: amt, occurredOn: d, source: 'manual', confirmedNotDuplicate: true });
      if (!r.ok) throw new Error(JSON.stringify(r));
      return r.transaction;
    };
    return { ...ctx, snacks, fun, add };
  }

  it('set replaces an existing budget for (category, month); overall is unique too', () => {
    const { services, food, db, outbox } = seedMonth();
    const a = services.budgets.set(food.id, '2024-04-01', 5000, 'USD');
    const b = services.budgets.set(food.id, '2024-04-01', 7000, 'USD');
    expect(b.id).toBe(a.id);
    expect(b.amountMinor).toBe(7000);
    const o1 = services.budgets.set(null, '2024-04-01', 20000, 'USD');
    const o2 = services.budgets.set(null, '2024-04-01', 30000, 'USD');
    expect(o2.id).toBe(o1.id);
    services.budgets.set(food.id, '2024-05-01', 1000, 'USD');
    expect(db.all('SELECT 1 FROM budgets WHERE deleted_at IS NULL')).toHaveLength(3);
    expect(outbox().filter((o) => o.entity === 'budgets').map((o) => o.operation)).toEqual(['insert', 'update', 'insert', 'update', 'insert']);
  });

  it('validates input', () => {
    const { services, food, salary } = seedMonth();
    expect(() => services.budgets.set(food.id, '2024-04-15', 5000, 'USD')).toThrow();
    expect(() => services.budgets.set(food.id, '2024-04-01', 0, 'USD')).toThrow();
    expect(() => services.budgets.set(food.id, '2024-04-01', 5000, 'ZZZ')).toThrow();
    expect(() => services.budgets.set('missing', '2024-04-01', 5000, 'USD')).toThrow();
    expect(() => services.budgets.set(salary.id, '2024-04-01', 5000, 'USD')).toThrow(/expense/);
    expect(() => services.budgets.listForMonth('2024-04-02')).toThrow();
  });

  it('progress includes child categories, month bounds, excludes income/deleted/other currency', () => {
    const { services, food, snacks, fun, salary, add, acc } = seedMonth();
    const jp = services.accounts.create({ name: 'JP', type: 'cash', currency: 'JPY' });
    add(food.id, 1000, '2024-04-01');
    add(snacks.id, 500, '2024-04-30');
    add(food.id, 9999, '2024-05-01'); // next month
    add(food.id, 9999, '2024-03-31'); // previous month
    add(fun.id, 300, '2024-04-10');
    add(salary.id, 77777, '2024-04-10', 'income');
    add(null, 40, '2024-04-12');
    add(food.id, 8888, '2024-04-12', 'expense', jp.id); // JPY: other currency
    const gone = add(food.id, 123, '2024-04-15');
    services.transactions.softDelete(gone.id);
    services.budgets.set(food.id, '2024-04-01', 1400, 'USD');
    services.budgets.set(null, '2024-04-01', 5000, 'USD');
    const res = services.budgets.listForMonth('2024-04-01');
    expect(res).toHaveLength(2);
    expect(res[0].budget.categoryId).toBeNull(); // overall first
    expect(res[0]).toMatchObject({ spentMinor: 1000 + 500 + 300 + 40, remainingMinor: 5000 - 1840, overBudget: false });
    expect(res[1]).toMatchObject({ spentMinor: 1500, remainingMinor: -100, overBudget: true });
    expect(services.budgets.listForMonth('2024-06-01')).toEqual([]);
    expect(acc.id).toBeTruthy();
  });

  it('remove soft-deletes and allows re-set', () => {
    const { services, food, db, outbox } = seedMonth();
    const b = services.budgets.set(food.id, '2024-04-01', 5000, 'USD');
    services.budgets.remove(b.id);
    expect(services.budgets.listForMonth('2024-04-01')).toEqual([]);
    expect(db.all('SELECT 1 FROM budgets')).toHaveLength(1);
    expect(() => services.budgets.remove(b.id)).toThrow(/not found/);
    const again = services.budgets.set(food.id, '2024-04-01', 6000, 'USD');
    expect(again.id).not.toBe(b.id);
    expect(outbox().some((o) => o.entity === 'budgets' && o.operation === 'delete')).toBe(true);
  });
});

describe('summaries', () => {
  it('month totals, category breakdown, monthly series (zero-filled)', () => {
    const { services, acc, food, salary } = basics();
    const add = (cat: string, kind: 'income' | 'expense', amt: number, d: string) =>
      services.transactions.create({ accountId: acc.id, kind, categoryId: cat, amountMinor: amt, occurredOn: d, source: 'manual', confirmedNotDuplicate: true });
    add(food.id, 'expense', 100, '2024-01-31');
    add(food.id, 'expense', 250, '2024-02-01');
    add(salary.id, 'income', 5000, '2024-02-15');
    add(food.id, 'expense', 50, '2024-04-30');
    const d = add(food.id, 'expense', 9999, '2024-02-20');
    if (d.ok) services.transactions.softDelete(d.transaction.id);
    expect(services.summaries.monthTotals('2024-02-01', 'USD')).toEqual({ incomeMinor: 5000, expenseMinor: 250 });
    expect(services.summaries.monthTotals('2024-02-01', 'EUR')).toEqual({ incomeMinor: 0, expenseMinor: 0 });
    expect(services.summaries.expensesByCategory('2024-02-01', 'USD')).toEqual([{ categoryId: food.id, totalMinor: 250 }]);
    expect(services.summaries.expensesByMonth('2024-01-01', '2024-04-01', 'USD')).toEqual([
      { periodStart: '2024-01-01', expenseMinor: 100 }, { periodStart: '2024-02-01', expenseMinor: 250 },
      { periodStart: '2024-03-01', expenseMinor: 0 }, { periodStart: '2024-04-01', expenseMinor: 50 },
    ]);
    expect(() => services.summaries.expensesByMonth('2024-05-01', '2024-01-01', 'USD')).toThrow();
    expect(() => services.summaries.expensesByMonth('2000-01-01', '2024-01-01', 'USD')).toThrow(/Range/);
    expect(() => services.summaries.monthTotals('2024-02-10', 'USD')).toThrow();
  });

  it('stays correct with 5,000 transactions', () => {
    const { db, services, acc, food, salary } = basics();
    const cats = [food.id, salary.id];
    db.transaction(() => {
      for (let i = 0; i < 5000; i++) {
        const month = (i % 12) + 1;
        const day = (i % 28) + 1;
        const kind = i % 5 === 0 ? 'income' : 'expense';
        db.run(
          `INSERT INTO transactions (id,account_id,category_id,kind,amount_minor,currency,occurred_on,source,created_at,updated_at)
           VALUES (?,?,?,?,?,'USD',?,'manual',1,1)`,
          [`bulk-${i}`, acc.id, kind === 'income' ? cats[1] : cats[0], kind, 100 + (i % 7), `2024-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`]);
      }
    });
    let expected = 0, expectedIncome = 0;
    for (let i = 0; i < 5000; i++) {
      if ((i % 12) + 1 !== 3) continue;
      if (i % 5 === 0) expectedIncome += 100 + (i % 7); else expected += 100 + (i % 7);
    }
    expect(services.summaries.monthTotals('2024-03-01', 'USD')).toEqual({ incomeMinor: expectedIncome, expenseMinor: expected });
    expect(services.summaries.expensesByCategory('2024-03-01', 'USD')).toEqual([{ categoryId: food.id, totalMinor: expected }]);
    const series = services.summaries.expensesByMonth('2024-01-01', '2024-12-01', 'USD');
    expect(series).toHaveLength(12);
    expect(series.reduce((a, r) => a + r.expenseMinor, 0)).toBe(
      (db.get<{ s: number }>("SELECT SUM(amount_minor) AS s FROM transactions WHERE kind='expense'") as { s: number }).s);
    const expectedBalance = 10000 + (db.get<{ s: number }>("SELECT SUM(CASE kind WHEN 'income' THEN amount_minor ELSE -amount_minor END) AS s FROM transactions") as { s: number }).s;
    expect(services.accounts.balanceMinor(acc.id)).toBe(expectedBalance);
    expect(services.transactions.list({}, { limit: 50, offset: 4990 })).toHaveLength(10);
    const plan = db.all<{ detail: string }>("EXPLAIN QUERY PLAN SELECT SUM(amount_minor) FROM transactions WHERE deleted_at IS NULL AND occurred_on >= '2024-03-01' AND occurred_on < '2024-04-01'");
    expect(plan.map((p) => p.detail).join(' ')).toMatch(/idx_tx_/);
  });
});

describe('settings', () => {
  it('get/set JSON with outbox, missing key undefined, rejects bad values', () => {
    const { services, outbox, db } = setup();
    expect(services.settings.get('k')).toBeUndefined();
    services.settings.set('k', { a: 1 });
    services.settings.set('k', { a: 2 });
    services.settings.set('k', { a: 3 });
    expect(services.settings.get<{ a: number }>('k')).toEqual({ a: 3 });
    expect(db.all('SELECT 1 FROM app_settings')).toHaveLength(1);
    const ob = outbox();
    expect(ob.map((o) => o.operation)).toEqual(['insert', 'update']); // second and third edit collapse (same key)
    expect(new Set(ob.map((o) => o.idempotency_key)).size).toBe(2);
    expect(JSON.parse(ob[1].payload_json).value_json).toBe('{"a":3}');
    expect(() => services.settings.set('x', undefined)).toThrow();
    expect(() => services.settings.set('', 1)).toThrow();
  });
});

describe('atomicity: write + outbox in one transaction', () => {
  function failingOutbox(db: SqlDb): SqlDb {
    return { ...db, run: (sql, p) => { if (sql.includes('INSERT INTO outbox')) throw new Error('outbox failure'); return db.run(sql, p); } };
  }

  it('rolls back the row when the outbox write fails (create/update/delete/budget/setting)', () => {
    const ctx = basics();
    const { db, acc, food } = ctx;
    const created = ctx.services.transactions.create({ accountId: acc.id, kind: 'expense', categoryId: food.id, amountMinor: 100, occurredOn: '2024-01-01', source: 'manual' });
    if (!created.ok) throw new Error();
    const tx = created.transaction;
    const bad = createServices(failingOutbox(db), { newId: () => 'will-fail' });
    const outboxCount = () => db.all('SELECT 1 FROM outbox').length;
    const before = outboxCount();

    expect(() => bad.transactions.create({ accountId: acc.id, kind: 'expense', amountMinor: 999, occurredOn: '2024-06-01', source: 'manual' })).toThrow('outbox failure');
    expect(db.get('SELECT 1 FROM transactions WHERE id = ?', ['will-fail'])).toBeUndefined();

    expect(() => bad.transactions.update(tx.id, { amountMinor: 555 })).toThrow('outbox failure');
    expect(db.get<{ amount_minor: number }>('SELECT amount_minor FROM transactions WHERE id = ?', [tx.id])?.amount_minor).toBe(100);

    expect(() => bad.transactions.softDelete(tx.id)).toThrow('outbox failure');
    expect(ctx.services.transactions.get(tx.id)).toBeDefined();

    expect(() => bad.accounts.create({ name: 'X', type: 'cash', currency: 'USD' })).toThrow('outbox failure');
    expect(db.get("SELECT 1 FROM accounts WHERE name = 'X'")).toBeUndefined();

    expect(() => bad.budgets.set(food.id, '2024-01-01', 100, 'USD')).toThrow('outbox failure');
    expect(db.all('SELECT 1 FROM budgets')).toHaveLength(0);

    expect(() => bad.settings.set('k', 1)).toThrow('outbox failure');
    expect(db.all('SELECT 1 FROM app_settings')).toHaveLength(0);

    expect(outboxCount()).toBe(before);
    // and a later good write still works (depth counter was reset)
    expect(ctx.services.transactions.update(tx.id, { amountMinor: 101 }).amountMinor).toBe(101);
  });

  it('rolls back the outbox row when the data write fails after enqueue', () => {
    const ctx = basics();
    const { db, acc } = ctx;
    const failing: SqlDb = { ...db, get: (sql, p) => { if (sql.startsWith('SELECT * FROM transactions WHERE id = ?') && sql.length < 60 && sql.includes('transactions')) { const r = db.get(sql, p); if (r) throw new Error('read failure'); } return db.get(sql, p); } } as SqlDb;
    const before = db.all('SELECT 1 FROM outbox').length;
    const bad = createServices(failing, { newId: () => 'late-fail' });
    // snapshot() reads the new row right after insert, before the outbox INSERT => forces failure mid-write
    expect(() => bad.transactions.create({ accountId: acc.id, kind: 'expense', amountMinor: 777, occurredOn: '2024-07-01', source: 'manual' })).toThrow('read failure');
    expect(db.get('SELECT 1 FROM transactions WHERE id = ?', ['late-fail'])).toBeUndefined();
    expect(db.all('SELECT 1 FROM outbox')).toHaveLength(before);
  });
});
