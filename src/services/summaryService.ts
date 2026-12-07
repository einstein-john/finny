import type { CategoryTotal, ConvertedMonthTotals, SummaryService, UnconvertedBucket } from '../contracts/services';
import { isSupportedCurrency } from '../domain/currency';
import { isPeriodStart, nextPeriodStart } from '../domain/dates';
import { addMinor } from '../domain/money';
import { resolveRate } from '../domain/rateResolve';
import { convertGroups, EFFECTIVE_AMOUNT, EFFECTIVE_CUR } from './conversion';
import { loadRateRows } from './ratesService';
import { Ctx, ValidationError } from './support';

const MAX_MONTHS = 120;

/** All aggregates are computed in SQL, never stored. They use the partial indexes on occurred_on. */
export function createSummaryService(ctx: Ctx): SummaryService {
  const { db } = ctx;
  const check = (p: string) => {
    if (!isPeriodStart(p)) throw new ValidationError('periodStart must be YYYY-MM-01');
  };
  return {
    monthTotals(periodStart, currency) {
      check(periodStart);
      const rows = db.all<{ kind: string; total: number }>(
        `SELECT kind, SUM(amount_minor) AS total FROM transactions
         WHERE deleted_at IS NULL AND currency = ? AND occurred_on >= ? AND occurred_on < ? GROUP BY kind`,
        [currency, periodStart, nextPeriodStart(periodStart)]);
      const get = (k: string) => rows.find((r) => r.kind === k)?.total ?? 0;
      return { incomeMinor: get('income'), expenseMinor: get('expense') };
    },

    expensesByCategory(periodStart, currency) {
      check(periodStart);
      return db.all<{ categoryId: string | null; totalMinor: number }>(
        `SELECT category_id AS categoryId, SUM(amount_minor) AS totalMinor FROM transactions
         WHERE deleted_at IS NULL AND kind = 'expense' AND currency = ? AND occurred_on >= ? AND occurred_on < ?
         GROUP BY category_id ORDER BY totalMinor DESC, category_id`,
        [currency, periodStart, nextPeriodStart(periodStart)]);
    },

    convertedMonthTotals(periodStart, reportingCurrency, nowMs, opts) {
      check(periodStart);
      if (!isSupportedCurrency(reportingCurrency)) throw new ValidationError(`Unsupported currency: ${reportingCurrency}`);
      const rows = db.all<{ kind: string; cur: string; total: number; n: number }>(
        `SELECT t.kind AS kind, ${EFFECTIVE_CUR} AS cur, SUM(${EFFECTIVE_AMOUNT}) AS total, COUNT(*) AS n
         FROM transactions t JOIN accounts a ON a.id = t.account_id
         WHERE t.deleted_at IS NULL AND t.kind IN ('income', 'expense') AND t.occurred_on >= ? AND t.occurred_on < ?
         GROUP BY t.kind, cur ORDER BY cur, t.kind`,
        [reportingCurrency, reportingCurrency, periodStart, nextPeriodStart(periodStart)]);
      // One conversion per (currency, kind): sums first, rate applied once.
      const groups = rows.map((r) => ({ currency: r.cur, total: r.total, count: r.n }));
      const rates = loadRateRows(db);
      const conv = convertGroups(groups, reportingCurrency, rates, nowMs, opts?.offline);
      let incomeMinor = 0;
      let expenseMinor = 0;
      const by = new Map<string, ConvertedMonthTotals['byCurrency'][number]>();
      rows.forEach((r, i) => {
        const e = by.get(r.cur) ?? { currency: r.cur, incomeMinor: 0, expenseMinor: 0, convertedIncomeMinor: null, convertedExpenseMinor: null };
        const c = conv.converted[i];
        if (r.kind === 'income') {
          e.incomeMinor = r.total;
          e.convertedIncomeMinor = c;
          if (c !== null) incomeMinor = addMinor(incomeMinor, c);
        } else {
          e.expenseMinor = r.total;
          e.convertedExpenseMinor = c;
          if (c !== null) expenseMinor = addMinor(expenseMinor, c);
        }
        by.set(r.cur, e);
      });
      // A currency whose only kind present was converted: the other kind's sum is a real zero, not unknown.
      for (const e of by.values()) {
        if (e.currency === reportingCurrency || resolveRate(rates, e.currency, reportingCurrency)) {
          if (e.convertedIncomeMinor === null) e.convertedIncomeMinor = 0;
          if (e.convertedExpenseMinor === null) e.convertedExpenseMinor = 0;
        }
      }
      return {
        reportingCurrency, incomeMinor, expenseMinor, byCurrency: [...by.values()],
        ratesStatus: conv.status.status, oldestRateDate: conv.status.oldestRateDate, unconverted: conv.unconverted,
      };
    },

    convertedExpensesByCategory(periodStart, reportingCurrency, nowMs, opts) {
      check(periodStart);
      if (!isSupportedCurrency(reportingCurrency)) throw new ValidationError(`Unsupported currency: ${reportingCurrency}`);
      const rows = db.all<{ categoryId: string | null; cur: string; total: number; n: number }>(
        `SELECT t.category_id AS categoryId, ${EFFECTIVE_CUR} AS cur, SUM(${EFFECTIVE_AMOUNT}) AS total, COUNT(*) AS n
         FROM transactions t JOIN accounts a ON a.id = t.account_id
         WHERE t.deleted_at IS NULL AND t.kind = 'expense' AND t.occurred_on >= ? AND t.occurred_on < ?
         GROUP BY t.category_id, cur`,
        [reportingCurrency, reportingCurrency, periodStart, nextPeriodStart(periodStart)]);
      const conv = convertGroups(rows.map((r) => ({ currency: r.cur, total: r.total, count: r.n })),
        reportingCurrency, loadRateRows(db), nowMs, opts?.offline);
      const sums = new Map<string | null, number>();
      rows.forEach((r, i) => {
        const c = conv.converted[i];
        if (c !== null) sums.set(r.categoryId, addMinor(sums.get(r.categoryId) ?? 0, c));
      });
      const totals: CategoryTotal[] = [...sums].map(([categoryId, totalMinor]) => ({ categoryId, totalMinor }))
        .sort((x, y) => y.totalMinor - x.totalMinor || String(x.categoryId ?? '').localeCompare(String(y.categoryId ?? '')));
      const unconverted: UnconvertedBucket = conv.unconverted;
      return { reportingCurrency, totals, ratesStatus: conv.status.status, oldestRateDate: conv.status.oldestRateDate, unconverted };
    },

    expensesByMonth(fromPeriod, toPeriod, currency) {
      check(fromPeriod);
      check(toPeriod);
      if (fromPeriod > toPeriod) throw new ValidationError('fromPeriod must not be after toPeriod');
      const months: string[] = [];
      for (let p = fromPeriod; p <= toPeriod; p = nextPeriodStart(p)) {
        months.push(p);
        if (months.length > MAX_MONTHS) throw new ValidationError(`Range too large (max ${MAX_MONTHS} months)`);
      }
      const rows = db.all<{ m: string; total: number }>(
        `SELECT substr(occurred_on, 1, 7) AS m, SUM(amount_minor) AS total FROM transactions
         WHERE deleted_at IS NULL AND kind = 'expense' AND currency = ? AND occurred_on >= ? AND occurred_on < ?
         GROUP BY m`,
        [currency, fromPeriod, nextPeriodStart(toPeriod)]);
      const byMonth = new Map(rows.map((r) => [r.m, r.total]));
      return months.map((periodStart) => ({ periodStart, expenseMinor: byMonth.get(periodStart.slice(0, 7)) ?? 0 }));
    },
  };
}
