import { describe, it, expect } from '@jest/globals';
import type { SqlDb } from '../contracts/db';
import { createServices } from './index';
import { setup } from './testUtil';

function world() {
  const s = setup();
  const usd = s.services.accounts.create({ name: 'USD acc', type: 'bank', currency: 'USD', openingBalanceMinor: 100000 });
  const eur = s.services.accounts.create({ name: 'EUR acc', type: 'bank', currency: 'EUR', openingBalanceMinor: 50000 });
  const eur2 = s.services.accounts.create({ name: 'EUR 2', type: 'cash', currency: 'EUR' });
  const jpy = s.services.accounts.create({ name: 'JPY acc', type: 'cash', currency: 'JPY', openingBalanceMinor: 100000 });
  const food = s.services.categories.create({ name: 'Food', kind: 'expense' });
  const pay = s.services.categories.create({ name: 'Pay', kind: 'income' });
  return { ...s, usd, eur, eur2, jpy, food, pay };
}
const must = <T extends { ok: boolean }>(r: T) => { if (!r.ok) throw new Error(JSON.stringify(r)); return r as Extract<T, { ok: true }>; };

describe('multi-currency transactions (ADR-012)', () => {
  it('defaults currency to the account and stores no account amount', () => {
    const { services, usd } = world();
    const t = must(services.transactions.create({ accountId: usd.id, kind: 'expense', amountMinor: 500, occurredOn: '2024-01-01', source: 'manual' })).transaction;
    expect(t).toMatchObject({ currency: 'USD', accountAmountMinor: null, toAccountId: null, toAmountMinor: null });
  });
  it('requires accountAmountMinor (> 0) when the currency differs, and stores it', () => {
    const { services, usd } = world();
    const base = { accountId: usd.id, kind: 'expense' as const, amountMinor: 1000, currency: 'EUR', occurredOn: '2024-01-01', source: 'manual' as const };
    for (const bad of [undefined, 0, -5, 1.5, NaN, Number.MAX_SAFE_INTEGER + 1]) {
      const r = services.transactions.create({ ...base, accountAmountMinor: bad as number });
      expect(r).toMatchObject({ ok: false, reason: 'invalid' });
    }
    const t = must(services.transactions.create({ ...base, accountAmountMinor: 1090 })).transaction;
    expect(t).toMatchObject({ currency: 'EUR', amountMinor: 1000, accountAmountMinor: 1090 });
    expect(services.accounts.balanceMinor(usd.id)).toBe(100000 - 1090);
  });
  it('rejects accountAmountMinor when currencies match, unsupported currencies, and bad currency types', () => {
    const { services, usd } = world();
    const base = { accountId: usd.id, kind: 'expense' as const, amountMinor: 1000, occurredOn: '2024-01-01', source: 'manual' as const };
    expect(services.transactions.create({ ...base, accountAmountMinor: 1000 })).toMatchObject({ ok: false });
    expect(services.transactions.create({ ...base, currency: 'USD', accountAmountMinor: 1000 })).toMatchObject({ ok: false });
    expect(services.transactions.create({ ...base, currency: 'XXX', accountAmountMinor: 5 })).toMatchObject({ ok: false });
    expect(services.transactions.create({ ...base, currency: 5 as never, accountAmountMinor: 5 })).toMatchObject({ ok: false });
    expect(must(services.transactions.create({ ...base, currency: 'USD' })).transaction.accountAmountMinor).toBeNull();
  });
  it('balance uses account_amount_minor when present, exact, by kind', () => {
    const { services, usd, food, pay } = world();
    must(services.transactions.create({ accountId: usd.id, kind: 'expense', categoryId: food.id, amountMinor: 1000, currency: 'EUR', accountAmountMinor: 1090, occurredOn: '2024-01-01', source: 'manual' }));
    must(services.transactions.create({ accountId: usd.id, kind: 'income', categoryId: pay.id, amountMinor: 2000, currency: 'GBP', accountAmountMinor: 2550, occurredOn: '2024-01-02', source: 'manual' }));
    must(services.transactions.create({ accountId: usd.id, kind: 'expense', categoryId: food.id, amountMinor: 333, occurredOn: '2024-01-03', source: 'manual' }));
    expect(services.accounts.balanceMinor(usd.id)).toBe(100000 - 1090 + 2550 - 333);
  });
  it('account and currency are permanent: update refuses them and cannot clear/introduce an account amount', () => {
    const { services, usd, eur } = world();
    const t = must(services.transactions.create({ accountId: usd.id, kind: 'expense', amountMinor: 1000, currency: 'EUR', accountAmountMinor: 1090, occurredOn: '2024-01-01', source: 'manual' })).transaction;
    const u = services.transactions as unknown as { update(id: string, p: Record<string, unknown>): unknown };
    expect(() => u.update(t.id, { accountId: eur.id })).toThrow(/cannot be changed/);
    expect(() => u.update(t.id, { currency: 'USD' })).toThrow(/cannot be changed/);
    expect(() => u.update(t.id, { toAccountId: eur.id })).toThrow();
    const same = must(services.transactions.create({ accountId: usd.id, kind: 'expense', amountMinor: 7, occurredOn: '2024-02-01', source: 'manual' })).transaction;
    expect(() => services.transactions.update(same.id, { accountAmountMinor: 7 })).toThrow(/differs/);
    expect(() => services.transactions.update(t.id, { accountAmountMinor: 0 })).toThrow();
    const after = services.transactions.update(t.id, { amountMinor: 1100, accountAmountMinor: 1200 });
    expect(after).toMatchObject({ currency: 'EUR', accountId: usd.id, amountMinor: 1100, accountAmountMinor: 1200 });
    expect(services.transactions.update(t.id, { note: 'x' }).accountAmountMinor).toBe(1200); // untouched edits keep it
    expect(services.accounts.balanceMinor(usd.id)).toBe(100000 - 1200 - 7);
  });
  it('similar-transaction check compares account, currency and amount', () => {
    const { services, usd } = world();
    const b = { accountId: usd.id, kind: 'expense' as const, amountMinor: 1000, occurredOn: '2024-01-01', source: 'manual' as const };
    must(services.transactions.create({ ...b, currency: 'EUR', accountAmountMinor: 1090 }));
    expect(must(services.transactions.create(b)).transaction.currency).toBe('USD'); // same number, other currency: not similar
    expect(services.transactions.create({ ...b, currency: 'EUR', accountAmountMinor: 1090, occurredOn: '2024-01-02' })).toMatchObject({ ok: false, reason: 'possible_duplicate' });
  });
  it('account currency stays locked once only a transfer touches it', () => {
    const { services, usd, eur } = world();
    must(services.transactions.createTransfer({ accountId: usd.id, toAccountId: eur.id, amountMinor: 1000, toAmountMinor: 900, occurredOn: '2024-01-01', source: 'manual' }));
    const upd = services.accounts as unknown as { update(id: string, p: { currency: string }): unknown };
    expect(() => upd.update(eur.id, { currency: 'GBP' })).toThrow(/cannot change/);
  });
});

describe('transfers (ADR-016)', () => {
  it('creates ONE row with the right shape (same currency)', () => {
    const { services, eur, eur2, db } = world();
    const t = must(services.transactions.createTransfer({ accountId: eur.id, toAccountId: eur2.id, amountMinor: 2500, occurredOn: '2024-03-01', note: 'move', source: 'manual' })).transaction;
    expect(t).toMatchObject({ kind: 'transfer', accountId: eur.id, toAccountId: eur2.id, amountMinor: 2500, currency: 'EUR',
      toAmountMinor: null, accountAmountMinor: null, categoryId: null, merchant: null, note: 'move' });
    expect(db.all("SELECT 1 FROM transactions WHERE kind = 'transfer'")).toHaveLength(1);
    expect(services.accounts.balanceMinor(eur.id)).toBe(50000 - 2500);
    expect(services.accounts.balanceMinor(eur2.id)).toBe(2500);
  });
  it('cross-currency: requires toAmountMinor; balances follow the ADR-016 formula', () => {
    const { services, usd, eur } = world();
    const base = { accountId: usd.id, toAccountId: eur.id, amountMinor: 1000, occurredOn: '2024-03-01', source: 'manual' as const };
    expect(services.transactions.createTransfer(base)).toMatchObject({ ok: false, reason: 'invalid' });
    expect(services.transactions.createTransfer({ ...base, toAmountMinor: 0 })).toMatchObject({ ok: false });
    const t = must(services.transactions.createTransfer({ ...base, toAmountMinor: 920 })).transaction;
    expect(t).toMatchObject({ currency: 'USD', amountMinor: 1000, toAmountMinor: 920 });
    expect(services.accounts.balanceMinor(usd.id)).toBe(100000 - 1000);
    expect(services.accounts.balanceMinor(eur.id)).toBe(50000 + 920);
  });
  it('validates integrity rules', () => {
    const { services, usd, eur, eur2 } = world();
    const ok = { accountId: eur.id, toAccountId: eur2.id, amountMinor: 100, occurredOn: '2024-03-01', source: 'manual' as const };
    expect(services.transactions.createTransfer({ ...ok, toAccountId: eur.id })).toMatchObject({ ok: false, message: expect.stringMatching(/differ/) });
    expect(services.transactions.createTransfer({ ...ok, toAmountMinor: 100 })).toMatchObject({ ok: false }); // same currency: no to amount
    expect(services.transactions.createTransfer({ ...ok, amountMinor: 0 })).toMatchObject({ ok: false });
    expect(services.transactions.createTransfer({ ...ok, amountMinor: 1.5 })).toMatchObject({ ok: false });
    expect(services.transactions.createTransfer({ ...ok, occurredOn: '2024-02-30' })).toMatchObject({ ok: false });
    expect(services.transactions.createTransfer({ ...ok, source: 'bogus' as never })).toMatchObject({ ok: false });
    expect(services.transactions.createTransfer({ ...ok, toAccountId: 'missing' })).toMatchObject({ ok: false });
    expect(services.transactions.createTransfer({ ...ok, accountId: 'missing' })).toMatchObject({ ok: false });
    expect(services.transactions.createTransfer({ ...ok, id: '' })).toMatchObject({ ok: false });
    services.accounts.archive(eur2.id);
    expect(services.transactions.createTransfer(ok)).toMatchObject({ ok: false, message: expect.stringMatching(/archived/) });
    expect(services.transactions.createTransfer({ ...ok, accountId: usd.id, toAccountId: eur.id })).toMatchObject({ ok: false }); // cross needs amount
  });
  it('create() refuses kind transfer', () => {
    const { services, usd } = world();
    const r = services.transactions.create({ accountId: usd.id, kind: 'transfer' as never, amountMinor: 5, occurredOn: '2024-01-01', source: 'manual' });
    expect(r).toMatchObject({ ok: false, message: expect.stringMatching(/createTransfer/) });
  });
  it('idempotent by id, including after soft delete; duplicate rule; confirm', () => {
    const { services, eur, eur2 } = world();
    const i = { id: 'fixed-id', accountId: eur.id, toAccountId: eur2.id, amountMinor: 700, occurredOn: '2024-03-01', source: 'manual' as const };
    const a = must(services.transactions.createTransfer(i));
    expect(a.alreadyExisted).toBe(false);
    expect(must(services.transactions.createTransfer(i)).alreadyExisted).toBe(true);
    services.transactions.softDelete('fixed-id');
    expect(must(services.transactions.createTransfer(i)).alreadyExisted).toBe(true);
    services.transactions.undoDelete('fixed-id');
    const dup = services.transactions.createTransfer({ ...i, id: undefined, occurredOn: '2024-03-02' });
    expect(dup).toMatchObject({ ok: false, reason: 'possible_duplicate' });
    expect(must(services.transactions.createTransfer({ ...i, id: undefined, occurredOn: '2024-03-02', confirmedNotDuplicate: true })).alreadyExisted).toBe(false);
    // different amount / reversed direction / 2+ days away are not similar
    expect(must(services.transactions.createTransfer({ ...i, id: undefined, amountMinor: 701, occurredOn: '2024-03-01' })).transaction.amountMinor).toBe(701);
    expect(must(services.transactions.createTransfer({ ...i, id: undefined, accountId: eur2.id, toAccountId: eur.id })).transaction.accountId).toBe(eur2.id);
    expect(must(services.transactions.createTransfer({ ...i, id: undefined, occurredOn: '2024-03-04' })).transaction.occurredOn).toBe('2024-03-04');
  });
  it('a transfer does not count as a similar expense (and vice versa)', () => {
    const { services, eur, eur2 } = world();
    must(services.transactions.createTransfer({ accountId: eur.id, toAccountId: eur2.id, amountMinor: 900, occurredOn: '2024-03-01', source: 'manual' }));
    expect(must(services.transactions.create({ accountId: eur.id, kind: 'expense', amountMinor: 900, occurredOn: '2024-03-01', source: 'manual' })).alreadyExisted).toBe(false);
  });
  it('edit and delete touch both sides through one row; undo restores', () => {
    const { services, eur, eur2, usd, outbox } = world();
    const t = must(services.transactions.createTransfer({ accountId: usd.id, toAccountId: eur.id, amountMinor: 1000, toAmountMinor: 900, occurredOn: '2024-03-01', source: 'manual' })).transaction;
    const u = services.transactions.update(t.id, { amountMinor: 2000, toAmountMinor: 1850, note: 'n', occurredOn: '2024-03-05' });
    expect(u).toMatchObject({ kind: 'transfer', amountMinor: 2000, toAmountMinor: 1850, categoryId: null, merchant: null });
    expect(services.accounts.balanceMinor(usd.id)).toBe(100000 - 2000);
    expect(services.accounts.balanceMinor(eur.id)).toBe(50000 + 1850);
    expect(services.transactions.update(t.id, { amountMinor: 2100 }).toAmountMinor).toBe(1850); // kept
    services.transactions.softDelete(t.id);
    expect(services.accounts.balanceMinor(usd.id)).toBe(100000);
    expect(services.accounts.balanceMinor(eur.id)).toBe(50000);
    services.transactions.undoDelete(t.id);
    expect(services.accounts.balanceMinor(eur.id)).toBe(50000 + 1850);
    expect(outbox().filter((o) => o.entity === 'transactions' && o.record_id === t.id).map((o) => o.operation)).toEqual(['insert', 'update', 'delete']);
    void eur2;
  });
  it('update rules for transfers', () => {
    const { services, eur, eur2, usd, food } = world();
    const same = must(services.transactions.createTransfer({ accountId: eur.id, toAccountId: eur2.id, amountMinor: 100, occurredOn: '2024-03-01', source: 'manual' })).transaction;
    expect(() => services.transactions.update(same.id, { toAmountMinor: 5 })).toThrow(/differ/);
    expect(() => services.transactions.update(same.id, { kind: 'expense' })).toThrow(/transfer/);
    expect(() => services.transactions.update(same.id, { categoryId: food.id })).toThrow(/category/);
    expect(() => services.transactions.update(same.id, { merchant: 'x' })).toThrow(/merchant/);
    expect(() => services.transactions.update(same.id, { accountAmountMinor: 5 })).toThrow();
    expect(() => services.transactions.update(same.id, { amountMinor: 0 })).toThrow();
    const cross = must(services.transactions.createTransfer({ accountId: usd.id, toAccountId: eur.id, amountMinor: 100, toAmountMinor: 90, occurredOn: '2024-03-01', source: 'manual' })).transaction;
    expect(() => services.transactions.update(cross.id, { toAmountMinor: 0 })).toThrow();
    // a normal transaction cannot become a transfer or take a to amount
    const e = must(services.transactions.create({ accountId: usd.id, kind: 'expense', amountMinor: 5, occurredOn: '2024-03-01', source: 'manual' })).transaction;
    expect(() => services.transactions.update(e.id, { kind: 'transfer' as never })).toThrow();
    expect(() => services.transactions.update(e.id, { toAmountMinor: 5 })).toThrow(/transfers/);
  });
  it('list: a transfer shows under both accounts, kind filter works, category filter excludes it', () => {
    const { services, eur, eur2, usd, food } = world();
    must(services.transactions.createTransfer({ accountId: eur.id, toAccountId: eur2.id, amountMinor: 100, occurredOn: '2024-03-01', source: 'manual' }));
    must(services.transactions.create({ accountId: usd.id, kind: 'expense', categoryId: food.id, amountMinor: 9, occurredOn: '2024-03-01', source: 'manual' }));
    const page = { limit: 50, offset: 0 };
    expect(services.transactions.list({ accountId: eur.id }, page)).toHaveLength(1);
    expect(services.transactions.list({ accountId: eur2.id }, page)).toHaveLength(1);
    expect(services.transactions.list({ accountId: usd.id }, page)).toHaveLength(1);
    expect(services.transactions.list({ kind: 'transfer' }, page)).toHaveLength(1);
    expect(services.transactions.list({ kind: 'expense' }, page)).toHaveLength(1);
    expect(services.transactions.list({ categoryId: food.id }, page)).toHaveLength(1);
  });
  it('rolls back everything when the outbox write fails', () => {
    const { db, eur, eur2 } = world();
    const bad = createServices({ ...db, run: (sql, p) => { if (sql.includes('INSERT INTO outbox')) throw new Error('outbox failure'); return db.run(sql, p); } } as SqlDb);
    expect(() => bad.transactions.createTransfer({ accountId: eur.id, toAccountId: eur2.id, amountMinor: 5, occurredOn: '2024-03-01', source: 'manual' })).toThrow('outbox failure');
    expect(db.all("SELECT 1 FROM transactions WHERE kind = 'transfer'")).toHaveLength(0);
  });
  it('balances stay exact for large cross-currency transfers (JPY exponent 0 to USD)', () => {
    const { services, jpy, usd } = world();
    must(services.transactions.createTransfer({ accountId: jpy.id, toAccountId: usd.id, amountMinor: 30000, toAmountMinor: 20050, occurredOn: '2024-03-01', source: 'manual' }));
    expect(services.accounts.balanceMinor(jpy.id)).toBe(70000);
    expect(services.accounts.balanceMinor(usd.id)).toBe(120050);
  });
});
