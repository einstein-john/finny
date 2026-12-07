import { describe, it, expect, jest } from '@jest/globals';
import type { SqlDb } from '../contracts/db';
import { applyCanonical, markAllPending } from '../db/syncHelpers';
import { outboxKey } from '../db/outbox';
import { createServices } from './index';
import { setup } from './testUtil';

function world() {
  const s = setup();
  const acc = s.services.accounts.create({ name: 'A', type: 'bank', currency: 'USD' });
  const cat = s.services.categories.create({ name: 'Food', kind: 'expense' });
  const r = s.services.transactions.create({ accountId: acc.id, kind: 'expense', categoryId: cat.id, amountMinor: 100, occurredOn: '2024-01-01', source: 'manual' });
  if (!r.ok) throw new Error();
  return { ...s, acc, cat, tx: r.transaction };
}
const keys = (o: { idempotency_key: string }[]) => o.map((x) => x.idempotency_key);
const updatedAt = (db: SqlDb, id: string) => db.get<{ updated_at: number }>('SELECT updated_at FROM transactions WHERE id = ?', [id])!.updated_at;

describe('outbox key rule and collapse (ADR-014 rule 7)', () => {
  it('outboxKey', () => {
    expect(outboxKey('r1', 'insert', 5)).toBe('r1');
    expect(outboxKey('r1', 'update', 5)).toBe('r1:5:update');
    expect(outboxKey('r1', 'delete', 0)).toBe('r1:0:delete');
  });
  it('insert -> record id; update/delete -> id:baseVersion:operation', () => {
    const { services, tx, outbox } = world();
    services.transactions.update(tx.id, { note: 'x' });
    services.transactions.softDelete(tx.id);
    const k = keys(outbox().filter((o) => o.record_id === tx.id));
    expect(k).toEqual([tx.id, `${tx.id}:0:update`, `${tx.id}:0:delete`]);
  });
  it('many local edits collapse into one pending row holding the latest payload', () => {
    const { services, tx, outbox, db } = world();
    for (let i = 0; i < 6; i++) services.transactions.update(tx.id, { note: `n${i}`, amountMinor: 100 + i });
    const ups = outbox().filter((o) => o.record_id === tx.id && o.operation === 'update');
    expect(ups).toHaveLength(1);
    expect(JSON.parse(ups[0].payload_json)).toMatchObject({ note: 'n5', amount_minor: 105, updated_at: updatedAt(db, tx.id) });
    expect(db.all("SELECT 1 FROM outbox WHERE record_id = ?", [tx.id])).toHaveLength(2); // insert + collapsed update
  });
  it('a collapsed row that was marked failed/sent becomes pending again with a fresh payload', () => {
    const { services, tx, db } = world();
    services.transactions.update(tx.id, { note: 'a' });
    db.run("UPDATE outbox SET status = 'failed', attempts = 3, last_error = 'boom' WHERE idempotency_key = ?", [`${tx.id}:0:update`]);
    services.transactions.update(tx.id, { note: 'b' });
    expect(db.get("SELECT status, attempts, last_error FROM outbox WHERE idempotency_key = ?", [`${tx.id}:0:update`])).toEqual({ status: 'pending', attempts: 0, last_error: null });
  });
  it('base_version is read from the row: after a sync bumps it, new edits get a new key', () => {
    const { services, tx, outbox, db } = world();
    services.transactions.update(tx.id, { note: 'a' });
    db.run('UPDATE transactions SET base_version = 7 WHERE id = ?', [tx.id]);
    services.transactions.update(tx.id, { note: 'b' });
    services.transactions.update(tx.id, { note: 'c' });
    services.transactions.softDelete(tx.id);
    expect(keys(outbox().filter((o) => o.record_id === tx.id))).toEqual([tx.id, `${tx.id}:0:update`, `${tx.id}:7:update`, `${tx.id}:7:delete`]);
  });
  it('applies to every synced service (accounts, categories, budgets) and keeps one row per key', () => {
    const { services, acc, cat, outbox } = world();
    services.accounts.update(acc.id, { name: 'B' });
    services.accounts.update(acc.id, { name: 'C' });
    services.accounts.archive(acc.id);
    services.categories.update(cat.id, { name: 'F2' });
    services.categories.archive(cat.id);
    const b = services.budgets.set(null, '2024-01-01', 100, 'USD');
    services.budgets.set(null, '2024-01-01', 200, 'USD');
    services.budgets.remove(b.id);
    const k = keys(outbox());
    expect(new Set(k).size).toBe(k.length);
    expect(k).toContain(`${acc.id}:0:update`);
    expect(k.filter((x) => x === `${acc.id}:0:update`)).toHaveLength(1);
    expect(k.filter((x) => x === `${cat.id}:0:update`)).toHaveLength(1);
    expect(k).toContain(`${b.id}:0:delete`);
  });
  it('undoDelete after delete: different operations keep different keys', () => {
    const { services, tx, outbox } = world();
    services.transactions.softDelete(tx.id);
    services.transactions.undoDelete(tx.id);
    expect(keys(outbox().filter((o) => o.record_id === tx.id))).toEqual([tx.id, `${tx.id}:0:delete`, `${tx.id}:0:update`]);
  });
});

describe('monotonic updated_at and the injected clock', () => {
  it('max(now, previous + 1) even when the clock goes backwards or stands still', () => {
    const { services, tx, clock, db } = world();
    const t0 = updatedAt(db, tx.id);
    services.transactions.update(tx.id, { note: '1' });
    expect(updatedAt(db, tx.id)).toBe(t0 + 1); // same millisecond
    clock.t -= 10 * 60_000; // clock jumps back 10 minutes
    services.transactions.update(tx.id, { note: '2' });
    expect(updatedAt(db, tx.id)).toBe(t0 + 2);
    clock.t = t0 + 1_000_000; // forward again
    services.transactions.update(tx.id, { note: '3' });
    expect(updatedAt(db, tx.id)).toBe(t0 + 1_000_000);
    services.transactions.softDelete(tx.id);
    expect(updatedAt(db, tx.id)).toBe(t0 + 1_000_001);
    services.transactions.undoDelete(tx.id);
    expect(updatedAt(db, tx.id)).toBe(t0 + 1_000_002);
  });
  it('holds for accounts, categories and budgets too', () => {
    const { services, acc, cat, clock, db } = world();
    const at = (t: string, id: string) => db.get<{ updated_at: number }>(`SELECT updated_at FROM ${t} WHERE id = ?`, [id])!.updated_at;
    const a0 = at('accounts', acc.id);
    const c0 = at('categories', cat.id);
    clock.t = 1;
    services.accounts.update(acc.id, { name: 'x' });
    services.categories.update(cat.id, { name: 'y' });
    expect(at('accounts', acc.id)).toBe(a0 + 1);
    expect(at('categories', cat.id)).toBe(c0 + 1);
    const b = services.budgets.set(null, '2024-01-01', 5, 'USD');
    const b0 = at('budgets', b.id);
    clock.t = 1;
    services.budgets.set(null, '2024-01-01', 6, 'USD');
    expect(at('budgets', b.id)).toBe(b0 + 1);
  });
  it('services never read the wall clock (Date.now) once built with an injected clock', () => {
    const s = setup();
    const spy = jest.spyOn(Date, 'now').mockImplementation(() => { throw new Error('Date.now used'); });
    try {
      const a = s.services.accounts.create({ name: 'A', type: 'bank', currency: 'USD' });
      const e = s.services.accounts.create({ name: 'E', type: 'bank', currency: 'EUR' });
      const c = s.services.categories.create({ name: 'F', kind: 'expense' });
      const r = s.services.transactions.create({ accountId: a.id, kind: 'expense', categoryId: c.id, amountMinor: 5, occurredOn: '2024-01-01', source: 'manual' });
      if (!r.ok) throw new Error();
      s.services.transactions.update(r.transaction.id, { note: 'n' });
      s.services.transactions.createTransfer({ accountId: a.id, toAccountId: e.id, amountMinor: 5, toAmountMinor: 4, occurredOn: '2024-01-02', source: 'manual' });
      s.services.transactions.softDelete(r.transaction.id);
      s.services.budgets.set(null, '2024-01-01', 5, 'USD');
      s.services.settings.set('k', 1);
      s.services.rates.setManualRate('USD', 'EUR', '0.9');
      s.services.summaries.convertedMonthTotals('2024-01-01', 'USD', 1_700_000_000_000);
    } finally { spy.mockRestore(); }
  });
  it('default context still works for production use', () => {
    const s = setup();
    const real = createServices(s.db);
    expect(real.accounts.create({ name: 'R', type: 'cash', currency: 'USD' }).name).toBe('R');
  });
});

describe('markAllPending', () => {
  it('marks every LIVE row of every synced table pending and queues one insert outbox row each; idempotent', () => {
    const { services, acc, cat, tx, db } = world();
    const b = services.budgets.set(null, '2024-01-01', 100, 'USD');
    const gone = services.categories.create({ name: 'Gone', kind: 'income' });
    db.run("UPDATE categories SET deleted_at = 9 WHERE id = ?", [gone.id]);
    db.run("INSERT INTO transaction_items (id, transaction_id, name, amount_minor, created_at, updated_at) VALUES ('i1', ?, 'item', 50, 1, 1)", [tx.id]);
    db.run("INSERT INTO recurring_rules (id,kind,account_id,amount_minor,currency,frequency,start_on,created_at,updated_at) VALUES ('rr','expense',?,10,'USD','monthly','2024-01-01',1,1)", [acc.id]);
    db.run("INSERT INTO recurring_occurrences (id,rule_id,due_on,created_at,updated_at) VALUES ('oo','rr','2024-01-01',1,1)");
    db.run("INSERT INTO chat_sessions (id,created_at,updated_at) VALUES ('cs',1,1)"); // not a synced table
    db.run("UPDATE accounts SET sync_status = 'synced'");
    db.run("UPDATE transactions SET sync_status = 'synced'");
    db.run('DELETE FROM outbox');
    const n = markAllPending(db, () => 42);
    expect(n).toBe(7); // account, category, tx, item, budget, rule, occurrence
    expect(db.all("SELECT 1 FROM accounts WHERE sync_status = 'synced'")).toHaveLength(0);
    expect(db.all("SELECT 1 FROM transactions WHERE sync_status = 'synced'")).toHaveLength(0);
    const ob = db.all<{ entity: string; record_id: string; operation: string; idempotency_key: string; created_at: number }>('SELECT * FROM outbox ORDER BY id');
    expect(ob).toHaveLength(7);
    expect(ob.every((o) => o.operation === 'insert' && o.idempotency_key === o.record_id && o.created_at === 42)).toBe(true);
    expect(ob.map((o) => o.entity)).toEqual(['accounts', 'categories', 'transactions', 'transaction_items', 'budgets', 'recurring_rules', 'recurring_occurrences']);
    expect(ob.some((o) => o.record_id === gone.id)).toBe(false);
    expect(ob.some((o) => o.entity === 'chat_sessions')).toBe(false);
    expect(ob.find((o) => o.record_id === b.id)).toBeDefined();
    void cat;
    expect(markAllPending(db, () => 43)).toBe(7);
    expect(db.all('SELECT 1 FROM outbox')).toHaveLength(7); // collapsed onto the same keys
  });
  it('is atomic: a failure midway queues nothing', () => {
    const { db } = world();
    db.run('DELETE FROM outbox');
    db.run("UPDATE accounts SET sync_status = 'synced'");
    let calls = 0;
    const flaky = { ...db, run: (sql: string, p?: (string | number | null)[]) => {
      if (sql.includes('INSERT INTO outbox') && ++calls === 2) throw new Error('disk full');
      return db.run(sql, p);
    } } as SqlDb;
    expect(() => markAllPending(flaky)).toThrow('disk full');
    expect(db.all('SELECT 1 FROM outbox')).toHaveLength(0);
    expect(db.all("SELECT 1 FROM accounts WHERE sync_status = 'synced'")).toHaveLength(1);
  });
});

describe('applyCanonical', () => {
  const outboxCount = (db: SqlDb) => db.all('SELECT 1 FROM outbox').length;
  it('overwrites a local row with the server row: base_version = server version, synced, NO outbox row', () => {
    const { db, acc } = world();
    const before = outboxCount(db);
    applyCanonical(db, 'accounts', acc.id, { id: acc.id, name: 'Server name', type: 'savings', currency: 'USD', opening_balance_minor: 500,
      is_archived: 0, sort_order: 3, created_at: 10, updated_at: 20, deleted_at: null, sync_status: 'pending', base_version: 99 }, 12);
    expect(outboxCount(db)).toBe(before);
    expect(db.get('SELECT name, type, opening_balance_minor, sort_order, updated_at, base_version, sync_status FROM accounts WHERE id = ?', [acc.id]))
      .toEqual({ name: 'Server name', type: 'savings', opening_balance_minor: 500, sort_order: 3, updated_at: 20, base_version: 12, sync_status: 'synced' });
  });
  it('inserts a new row (including a soft delete) and ignores unknown columns from a newer server', () => {
    const { db } = world();
    applyCanonical(db, 'categories', 'cat-new', { id: 'cat-new', name: 'N', kind: 'income', parent_id: null, icon: null, color: null, is_archived: 0,
      sort_order: 1, created_at: 1, updated_at: 2, deleted_at: 2, future_column: 'x', 'name; DROP TABLE accounts': 'y' }, 3);
    expect(db.get('SELECT name, deleted_at, base_version, sync_status FROM categories WHERE id = ?', ['cat-new'])).toEqual({ name: 'N', deleted_at: 2, base_version: 3, sync_status: 'synced' });
    expect(db.all("SELECT 1 FROM sqlite_master WHERE name = 'accounts'")).toHaveLength(1);
  });
  it('a later local edit uses the new base_version in its key and stays monotonic', () => {
    const { services, tx, db, outbox } = world();
    const row = db.get<Record<string, string | number | null>>('SELECT * FROM transactions WHERE id = ?', [tx.id])!;
    applyCanonical(db, 'transactions', tx.id, { ...row, updated_at: 5_000_000_000_000 }, 4); // server stamp is far in the future
    services.transactions.update(tx.id, { note: 'after sync' });
    expect(updatedAt(db, tx.id)).toBe(5_000_000_000_001);
    expect(keys(outbox()).slice(-1)).toEqual([`${tx.id}:4:update`]);
  });
  it('allows a child before its parent inside one transaction (deferred foreign keys), rejects dangling at commit', () => {
    const { db, acc } = world();
    const txRow = { id: 'tx-x', account_id: 'acc-x', category_id: null, kind: 'expense', amount_minor: 5, currency: 'USD', occurred_on: '2024-01-01',
      merchant: null, note: null, source: 'manual', created_at: 1, updated_at: 1, deleted_at: null };
    const accRow = { id: 'acc-x', name: 'X', type: 'cash', currency: 'USD', opening_balance_minor: 0, is_archived: 0, sort_order: 0, created_at: 1, updated_at: 1, deleted_at: null };
    db.transaction(() => {
      applyCanonical(db, 'transactions', 'tx-x', txRow, 1);
      applyCanonical(db, 'accounts', 'acc-x', accRow, 1);
    });
    expect(db.get('SELECT 1 AS x FROM transactions WHERE id = ?', ['tx-x'])).toBeDefined();
    expect(() => applyCanonical(db, 'transactions', 'tx-y', { ...txRow, id: 'tx-y', account_id: 'ghost' }, 1)).toThrow();
    expect(db.get('SELECT 1 AS x FROM transactions WHERE id = ?', ['tx-y'])).toBeUndefined();
    void acc;
  });
  it('validates arguments and rolls back on a bad row', () => {
    const { db, acc } = world();
    const ok = { id: acc.id, name: 'n', type: 'cash', currency: 'USD', created_at: 1, updated_at: 1 };
    expect(() => applyCanonical(db, 'receipts' as never, acc.id, ok, 1)).toThrow(/synced table/);
    expect(() => applyCanonical(db, 'accounts', '', ok, 1)).toThrow();
    expect(() => applyCanonical(db, 'accounts', acc.id, ok, 0)).toThrow(/serverVersion/);
    expect(() => applyCanonical(db, 'accounts', acc.id, ok, 1.5)).toThrow();
    expect(() => applyCanonical(db, 'accounts', acc.id, { ...ok, id: 'other' }, 1)).toThrow(/match/);
    expect(() => applyCanonical(db, 'accounts', 'brand-new', { id: 'brand-new', name: 'n' }, 1)).toThrow(); // NOT NULL columns missing
    expect(db.get('SELECT 1 AS x FROM accounts WHERE id = ?', ['brand-new'])).toBeUndefined();
    expect(db.get<{ name: string }>('SELECT name FROM accounts WHERE id = ?', [acc.id])!.name).toBe('A');
  });
});
