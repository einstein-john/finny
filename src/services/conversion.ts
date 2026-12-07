import type { SqlDb } from '../contracts/db';
import type { RateRow } from '../contracts/rates';
import type { RatesStatusInfo, UnconvertedBucket } from '../contracts/services';
import { convert } from '../domain/convert';
import { addMinor } from '../domain/money';
import { resolveRate } from '../domain/rateResolve';
import { getRatesStatus } from './ratesService';

/**
 * SQL fragments for ADR-012 "effective amount": the amount charged to the account
 * (account_amount_minor) when the account's currency IS the reporting currency, otherwise amount_minor in the
 * transaction's own currency. Needs `transactions t JOIN accounts a ON a.id = t.account_id` and the reporting
 * currency bound twice, in this order: curExpr then amountExpr.
 */
export const EFFECTIVE_CUR = `CASE WHEN t.account_amount_minor IS NOT NULL AND a.currency = ? THEN a.currency ELSE t.currency END`;
export const EFFECTIVE_AMOUNT = `CASE WHEN t.account_amount_minor IS NOT NULL AND a.currency = ? THEN t.account_amount_minor ELSE t.amount_minor END`;

export interface CurrencyGroup { currency: string; total: number; count: number }

export interface ConvertedGroups {
  /** Sum in the reporting currency of every group that has a rate (reporting-currency groups are exact). */
  totalMinor: number;
  /** Per group, in input order: converted amount or null when no rate exists. */
  converted: (number | null)[];
  unconverted: UnconvertedBucket;
  status: RatesStatusInfo;
}

/** Converts each group's sum ONCE at the last known rate; groups without a rate go to `unconverted`, never to zero. */
export function convertGroups(
  groups: readonly CurrencyGroup[], reporting: string, rows: readonly RateRow[], nowMs: number, offline?: boolean,
): ConvertedGroups {
  let totalMinor = 0;
  const converted: (number | null)[] = [];
  const badCurrencies = new Set<string>();
  let badCount = 0;
  for (const g of groups) {
    if (g.currency === reporting) { converted.push(g.total); totalMinor = addMinor(totalMinor, g.total); continue; }
    const r = resolveRate(rows, g.currency, reporting);
    if (!r) { converted.push(null); badCurrencies.add(g.currency); badCount += g.count; continue; }
    const c = convert(g.total, g.currency, reporting, r.rate);
    converted.push(c);
    totalMinor = addMinor(totalMinor, c);
  }
  const pairs = groups.filter((g) => g.currency !== reporting).map((g) => [g.currency, reporting] as const);
  return {
    totalMinor, converted,
    unconverted: { count: badCount, currencies: [...badCurrencies].sort() },
    status: getRatesStatus(rows, pairs, nowMs, { offline }),
  };
}

/** Expense sums grouped by effective currency for one budget (optionally a category subtree) and date range. */
export function expenseGroups(
  db: SqlDb, reporting: string, from: string, toExclusive: string, categoryTreeRoot: string | null,
): CurrencyGroup[] {
  const tree = categoryTreeRoot === null ? '' : `WITH RECURSIVE tree(id) AS (
      SELECT ? UNION SELECT c.id FROM categories c JOIN tree x ON c.parent_id = x.id WHERE c.deleted_at IS NULL) `;
  const treeFilter = categoryTreeRoot === null ? '' : 'AND t.category_id IN (SELECT id FROM tree)';
  const params = categoryTreeRoot === null ? [reporting, reporting, from, toExclusive]
    : [categoryTreeRoot, reporting, reporting, from, toExclusive];
  return db.all<{ cur: string; total: number; n: number }>(
    `${tree}SELECT ${EFFECTIVE_CUR} AS cur, SUM(${EFFECTIVE_AMOUNT}) AS total, COUNT(*) AS n
     FROM transactions t JOIN accounts a ON a.id = t.account_id
     WHERE t.deleted_at IS NULL AND t.kind = 'expense' AND t.occurred_on >= ? AND t.occurred_on < ? ${treeFilter}
     GROUP BY cur ORDER BY cur`, params,
  ).map((r) => ({ currency: r.cur, total: r.total, count: r.n }));
}
