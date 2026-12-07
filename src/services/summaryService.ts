import type { SummaryService } from '../contracts/services';
import { isPeriodStart, nextPeriodStart } from '../domain/dates';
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
