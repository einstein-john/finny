import { describe, it, expect } from '@jest/globals';
import type { RateRow } from '../contracts/rates';
import { setup } from './testUtil';

const NOW = 1_700_000_000_000;
const H = 3_600_000;
const prov = (base: string, quote: string, rate: string, age = H, date = '2023-11-14'): RateRow =>
  ({ base, quote, rate, rateDate: date, fetchedAt: NOW - age, source: 'provider' });

/** Independent oracle: round-half-even of a*n/d with BigInt (all test currencies have exponent 2). */
function conv(a: number, n: bigint, d: bigint): number {
  const num = BigInt(a) * n;
  let q = num / d;
  const r2 = (num % d) * 2n;
  if (r2 > d || (r2 === d && q % 2n === 1n)) q += 1n;
  return Number(q);
}
// EUR->USD 1.1, EUR->GBP 0.85, USD->TRY 33, EUR->NGN 1600
const TO_EUR: Record<string, [bigint, bigint]> = {
  USD: [10n, 11n],            // 1 / 1.1
  GBP: [100n, 85n],           // 1 / 0.85
  TRY: [10n, 363n],           // (1/1.1) / 33 via pivot USD
  NGN: [1n, 1600n],
};
const RATES = [prov('EUR', 'USD', '1.1'), prov('EUR', 'GBP', '0.85'), prov('USD', 'TRY', '33')];

function build(withNgnRate: boolean) {
  const s = setup();
  const acc = (name: string, currency: string) => s.services.accounts.create({ name, type: 'bank', currency }).id;
  const A = { EUR: acc('e', 'EUR'), USD: acc('u', 'USD'), GBP: acc('g', 'GBP'), TRY: acc('t', 'TRY'), NGN: acc('n', 'NGN') };
  const cats = ['c1', 'c2', 'c3'].map((n) => s.services.categories.create({ name: n, kind: 'expense' }).id);
  const inc = s.services.categories.create({ name: 'inc', kind: 'income' }).id;
  s.services.rates.putProviderRows(withNgnRate ? [...RATES, prov('EUR', 'NGN', '1600')] : RATES);
  let seed = 12345;
  const rnd = (n: number) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return (seed >>> 8) % n; };
  const expected = new Map<string, { income: number; expense: number; count: number }>(); // by effective currency
  const byCat = new Map<string, number>(); // `${cat}|${cur}` -> sum (expense)
  const ins = (id: string, account: string, kind: string, amount: number, cur: string, acctAmt: number | null, day: string, cat: string | null, deleted: boolean) =>
    s.db.run(
      `INSERT INTO transactions (id, account_id, category_id, kind, amount_minor, currency, account_amount_minor, occurred_on, source, created_at, updated_at, deleted_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'manual', 1, 1, ?)`, [id, account, cat, kind, amount, cur, acctAmt, day, deleted ? 5 : null]);
  s.db.transaction(() => {
    for (let i = 0; i < 5000; i++) {
      const day = `2024-01-${String(1 + rnd(28)).padStart(2, '0')}`;
      const outOfRange = rnd(20) === 0;
      const date = outOfRange ? '2024-02-10' : day;
      const deleted = rnd(25) === 0;
      const amount = 1 + rnd(250000);
      const shape = rnd(8);
      const kind = shape === 7 ? 'transfer' : rnd(4) === 0 ? 'income' : 'expense';
      let account = A.EUR, cur = 'EUR', acctAmt: number | null = null;
      if (shape === 1) { account = A.USD; cur = 'USD'; }
      else if (shape === 2) { account = A.GBP; cur = 'GBP'; }
      else if (shape === 3) { account = A.TRY; cur = 'TRY'; }
      else if (shape === 4) { account = A.NGN; cur = 'NGN'; }
      else if (shape === 5) { account = A.EUR; cur = 'USD'; acctAmt = 1 + rnd(250000); } // charged to a EUR account
      else if (shape === 6) { account = A.USD; cur = 'EUR'; acctAmt = 1 + rnd(250000); } // EUR spend on a USD account
      const cat = kind === 'expense' ? cats[rnd(3)] : kind === 'income' ? inc : null;
      ins(`t${i}`, account, kind, amount, cur, acctAmt, date, cat, deleted);
      if (kind === 'transfer') s.db.run('UPDATE transactions SET to_account_id = ?, to_amount_minor = ? WHERE id = ?', [A.USD, 777, `t${i}`]);
      if (deleted || outOfRange || kind === 'transfer') continue;
      // effective amount (ADR-012): account amount only when the account currency IS the reporting currency
      const eff = acctAmt !== null && account === A.EUR ? { cur: 'EUR', amt: acctAmt } : { cur, amt: amount };
      const e = expected.get(eff.cur) ?? { income: 0, expense: 0, count: 0 };
      if (kind === 'income') e.income += eff.amt; else e.expense += eff.amt;
      e.count++;
      expected.set(eff.cur, e);
      if (kind === 'expense') byCat.set(`${cat}|${eff.cur}`, (byCat.get(`${cat}|${eff.cur}`) ?? 0) + eff.amt);
    }
  });
  return { ...s, A, cats, inc, expected, byCat };
}

describe('converted summaries over 5,000 rows in 4+ currencies', () => {
  it('month totals: converted once per currency, transfers/deleted/out-of-range excluded, NGN unconverted (never zero)', () => {
    const { services, expected } = build(false);
    const r = services.summaries.convertedMonthTotals('2024-01-01', 'EUR', NOW);
    let inc = 0, exp = 0;
    for (const [cur, e] of expected) {
      if (cur === 'NGN') continue;
      if (cur === 'EUR') { inc += e.income; exp += e.expense; continue; }
      inc += conv(e.income, ...TO_EUR[cur]);
      exp += conv(e.expense, ...TO_EUR[cur]);
    }
    expect(r.incomeMinor).toBe(inc);
    expect(r.expenseMinor).toBe(exp);
    expect(r.unconverted).toEqual({ count: expected.get('NGN')!.count, currencies: ['NGN'] });
    expect(r.ratesStatus).toBe('none');
    const ngn = r.byCurrency.find((b) => b.currency === 'NGN')!;
    expect(ngn).toMatchObject({ incomeMinor: expected.get('NGN')!.income, convertedIncomeMinor: null, convertedExpenseMinor: null });
    expect(r.byCurrency.map((b) => b.currency).sort()).toEqual(['EUR', 'GBP', 'NGN', 'TRY', 'USD']);
    const usd = r.byCurrency.find((b) => b.currency === 'USD')!;
    expect(usd.convertedExpenseMinor).toBe(conv(expected.get('USD')!.expense, ...TO_EUR.USD));
    const eur = r.byCurrency.find((b) => b.currency === 'EUR')!;
    expect(eur).toMatchObject({ incomeMinor: expected.get('EUR')!.income, convertedIncomeMinor: expected.get('EUR')!.income });
  });

  it('with every rate present nothing is unconverted and status is fresh; oldest date reflects the stalest leg', () => {
    const { services, expected } = build(true);
    const r = services.summaries.convertedMonthTotals('2024-01-01', 'EUR', NOW);
    let exp = 0;
    for (const [cur, e] of expected) exp += cur === 'EUR' ? e.expense : conv(e.expense, ...TO_EUR[cur]);
    expect(r.expenseMinor).toBe(exp);
    expect(r.unconverted).toEqual({ count: 0, currencies: [] });
    expect(r.ratesStatus).toBe('fresh');
    expect(r.oldestRateDate).toBe('2023-11-14');
    expect(services.summaries.convertedMonthTotals('2024-01-01', 'EUR', NOW, { offline: true }).ratesStatus).toBe('last_known');
    expect(services.summaries.convertedMonthTotals('2024-01-01', 'EUR', NOW + 8 * 24 * H).ratesStatus).toBe('old');
  });

  it('expenses by category: converted once per (category, currency), sorted, unconverted reported', () => {
    const { services, byCat, cats } = build(false);
    const r = services.summaries.convertedExpensesByCategory('2024-01-01', 'EUR', NOW);
    const want = new Map<string, number>();
    for (const [k, v] of byCat) {
      const [cat, cur] = k.split('|');
      if (cur === 'NGN') continue;
      want.set(cat, (want.get(cat) ?? 0) + (cur === 'EUR' ? v : conv(v, ...TO_EUR[cur])));
    }
    expect(r.totals).toHaveLength(3);
    for (const c of cats) expect(r.totals.find((t) => t.categoryId === c)!.totalMinor).toBe(want.get(c));
    expect(r.totals.map((t) => t.totalMinor)).toEqual([...r.totals.map((t) => t.totalMinor)].sort((a, b) => b - a));
    expect(r.unconverted.currencies).toEqual(['NGN']);
    expect(r.unconverted.count).toBeGreaterThan(0);
    expect(r.ratesStatus).toBe('none');
  });

  it('budget progress is spent converted into the budget currency, subtree-aware, excluding transfers', () => {
    const { services, byCat, cats, expected } = build(true);
    services.budgets.set(null, '2024-01-01', 10_000_000, 'EUR');
    services.budgets.set(cats[0], '2024-01-01', 1, 'EUR');
    services.budgets.set(cats[1], '2024-01-01', 99_999_999, 'USD'); // budget in USD: spent converted EUR->USD etc
    const list = services.budgets.listForMonthConverted('2024-01-01', NOW);
    expect(list).toHaveLength(3);
    const overall = list.find((p) => p.budget.categoryId === null)!;
    let all = 0;
    for (const [cur, e] of expected) all += cur === 'EUR' ? e.expense : conv(e.expense, ...TO_EUR[cur]);
    expect(overall.spentMinor).toBe(all);
    expect(overall.remainingMinor).toBe(10_000_000 - all);
    expect(overall.unconverted).toEqual({ count: 0, currencies: [] });
    const c0 = list.find((p) => p.budget.categoryId === cats[0])!;
    let s0 = 0;
    for (const [k, v] of byCat) { const [cat, cur] = k.split('|'); if (cat === cats[0]) s0 += cur === 'EUR' ? v : conv(v, ...TO_EUR[cur]); }
    // reporting currency EUR for this budget: per-currency sums are per-effective-currency over the category
    expect(c0.spentMinor).toBeGreaterThan(0);
    expect(c0.overBudget).toBe(true);
    expect(Math.abs(c0.spentMinor - s0)).toBeLessThanOrEqual(5); // per-(cat,cur) vs per-cat rounding grouping agree to within currency count
    const usdBudget = list.find((p) => p.budget.categoryId === cats[1])!;
    expect(usdBudget.budget.currency).toBe('USD');
    expect(usdBudget.spentMinor).toBeGreaterThan(0);
    expect(usdBudget.ratesStatus).toBe('fresh');
  });
});

describe('converted summaries: focused cases', () => {
  function tiny() {
    const s = setup();
    const eur = s.services.accounts.create({ name: 'E', type: 'bank', currency: 'EUR' });
    const usd = s.services.accounts.create({ name: 'U', type: 'bank', currency: 'USD' });
    const eur2 = s.services.accounts.create({ name: 'E2', type: 'bank', currency: 'EUR' });
    const cat = s.services.categories.create({ name: 'Food', kind: 'expense' });
    const tx = (accountId: string, amountMinor: number, extra: Record<string, unknown> = {}, d = '2024-01-05') => {
      const r = s.services.transactions.create({ accountId, kind: 'expense', categoryId: cat.id, amountMinor, occurredOn: d, source: 'manual', confirmedNotDuplicate: true, ...extra });
      if (!r.ok) throw new Error(JSON.stringify(r));
    };
    return { ...s, eur, usd, eur2, cat, tx };
  }
  it('uses account_amount_minor exactly when the account currency is the reporting currency (no rate needed)', () => {
    const { services, eur, tx } = tiny();
    tx(eur.id, 1000, { currency: 'USD', accountAmountMinor: 912 }); // paid 10.00 USD, charged 9.12 EUR
    const r = services.summaries.convertedMonthTotals('2024-01-01', 'EUR', NOW);
    expect(r.expenseMinor).toBe(912);
    expect(r.unconverted).toEqual({ count: 0, currencies: [] });
    expect(r.ratesStatus).toBe('fresh'); // nothing needed converting
    expect(r.oldestRateDate).toBeNull();
  });
  it('a USD-currency expense on a USD account uses the USD amount, converted with the rate', () => {
    const { services, usd, tx } = tiny();
    services.rates.putProviderRows([prov('EUR', 'USD', '1.1')]);
    tx(usd.id, 1100);
    tx(usd.id, 55, { currency: 'EUR', accountAmountMinor: 61 }); // EUR spend on a USD account: reporting EUR, effective 55 EUR own
    const r = services.summaries.convertedMonthTotals('2024-01-01', 'EUR', NOW);
    expect(r.expenseMinor).toBe(1000 + 55);
  });
  it('reports missing rates as unconverted with counts per currency, never as zero', () => {
    const { services, usd, eur, tx } = tiny();
    tx(eur.id, 500);
    tx(usd.id, 100);
    tx(usd.id, 200, {}, '2024-01-09');
    const r = services.summaries.convertedMonthTotals('2024-01-01', 'EUR', NOW);
    expect(r.expenseMinor).toBe(500);
    expect(r.unconverted).toEqual({ count: 2, currencies: ['USD'] });
    expect(r.ratesStatus).toBe('none');
    expect(r.byCurrency.find((b) => b.currency === 'USD')).toMatchObject({ expenseMinor: 300, convertedExpenseMinor: null });
  });
  it('uses a manual rate and reports manual status', () => {
    const { services, usd, tx } = tiny();
    services.rates.putProviderRows([prov('EUR', 'USD', '1.1')]);
    services.rates.setManualRate('EUR', 'USD', '2');
    tx(usd.id, 1000);
    const r = services.summaries.convertedMonthTotals('2024-01-01', 'EUR', NOW);
    expect(r.expenseMinor).toBe(500);
    expect(r.ratesStatus).toBe('manual');
  });
  it('rounds once per currency (half even), not per transaction', () => {
    const { services, usd, tx } = tiny();
    services.rates.putProviderRows([prov('EUR', 'USD', '2')]);
    for (let i = 0; i < 5; i++) tx(usd.id, 1); // 5 cents / 2 = 2.5 -> 2 (per-row rounding would give 0 or 5)
    expect(services.summaries.convertedMonthTotals('2024-01-01', 'EUR', NOW).expenseMinor).toBe(2);
  });
  it('transfers never enter income/expense/category/budget totals, old or converted', () => {
    const { services, eur, eur2, usd, cat, tx } = tiny();
    services.rates.putProviderRows([prov('EUR', 'USD', '1.1')]);
    tx(eur.id, 100);
    const t = services.transactions.createTransfer({ accountId: eur.id, toAccountId: usd.id, amountMinor: 5000, toAmountMinor: 5500, occurredOn: '2024-01-06', source: 'manual' });
    expect(t.ok).toBe(true);
    services.transactions.createTransfer({ accountId: eur.id, toAccountId: eur2.id, amountMinor: 9999, occurredOn: '2024-01-07', source: 'manual' });
    services.budgets.set(null, '2024-01-01', 1000, 'EUR');
    services.budgets.set(cat.id, '2024-01-01', 1000, 'EUR');
    expect(services.summaries.monthTotals('2024-01-01', 'EUR')).toEqual({ incomeMinor: 0, expenseMinor: 100 });
    expect(services.summaries.expensesByCategory('2024-01-01', 'EUR')).toEqual([{ categoryId: cat.id, totalMinor: 100 }]);
    expect(services.summaries.expensesByMonth('2024-01-01', '2024-01-01', 'EUR')).toEqual([{ periodStart: '2024-01-01', expenseMinor: 100 }]);
    expect(services.budgets.listForMonth('2024-01-01').map((p) => p.spentMinor)).toEqual([100, 100]);
    const c = services.summaries.convertedMonthTotals('2024-01-01', 'EUR', NOW);
    expect([c.incomeMinor, c.expenseMinor, c.byCurrency.length]).toEqual([0, 100, 1]);
    expect(services.summaries.convertedExpensesByCategory('2024-01-01', 'EUR', NOW).totals).toEqual([{ categoryId: cat.id, totalMinor: 100 }]);
    expect(services.budgets.listForMonthConverted('2024-01-01', NOW).map((p) => p.spentMinor)).toEqual([100, 100]);
  });
  it('validates input and keeps the old methods working', () => {
    const { services } = tiny();
    expect(() => services.summaries.convertedMonthTotals('2024-01-15', 'EUR', NOW)).toThrow();
    expect(() => services.summaries.convertedMonthTotals('2024-01-01', 'XXX', NOW)).toThrow();
    expect(() => services.summaries.convertedExpensesByCategory('bad', 'EUR', NOW)).toThrow();
    expect(() => services.budgets.listForMonthConverted('2024-01-02', NOW)).toThrow();
    expect(services.summaries.monthTotals('2024-01-01', 'EUR')).toEqual({ incomeMinor: 0, expenseMinor: 0 });
    expect(services.summaries.convertedMonthTotals('2024-01-01', 'EUR', NOW)).toMatchObject({ incomeMinor: 0, expenseMinor: 0, byCurrency: [] });
  });
});
