import type { RateRow } from '../contracts/rates';
import type { RatesService, RatesStatusInfo } from '../contracts/services';
import type { SqlDb } from '../contracts/db';
import { parseRate } from '../domain/convert';
import { isSupportedCurrency } from '../domain/currency';
import { isValidDate } from '../domain/dates';
import { isValid } from '../domain/enums';
import { resolveRate } from '../domain/rateResolve';
import { Ctx, ValidationError } from './support';

/** ADR-012 thresholds. Age is measured from the oldest fetched_at among the rates used. */
export const RATES_FRESH_MS = 24 * 60 * 60 * 1000;
export const RATES_OLD_MS = 7 * 24 * 60 * 60 * 1000;

interface Row { base: string; quote: string; rate: string; rate_date: string; fetched_at: number; source: string }

const toRow = (r: Row): RateRow => ({
  base: r.base, quote: r.quote, rate: r.rate, rateDate: r.rate_date, fetchedAt: r.fetched_at, source: r.source as RateRow['source'],
});

export function loadRateRows(db: SqlDb): RateRow[] {
  return db.all<Row>('SELECT * FROM exchange_rates ORDER BY base, quote, source').map(toRow);
}

/**
 * Rates status for the pairs a screen needs (ADR-012). Precedence: none (any needed rate missing) > manual (any
 * manual rate used) > old (oldest used rate fetched > 7d ago) > last_known (>= 24h, or `offline`) > fresh.
 * Identity pairs need no rate. With nothing to convert the status is 'fresh' and the dates are null.
 * `oldestRateDate` is the oldest rate_date among all rates used, so a mixed set shows its stalest member.
 */
export function getRatesStatus(
  rows: readonly RateRow[], usedPairs: readonly (readonly [string, string])[], now: number, opts?: { offline?: boolean },
): RatesStatusInfo {
  const seen = new Set<string>();
  const missing: { from: string; to: string }[] = [];
  let manualUsed = false;
  let oldestRateDate: string | null = null;
  let oldestFetchedAt: number | null = null;
  for (const [from, to] of usedPairs) {
    if (from === to) continue;
    const key = `${from}>${to}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const r = resolveRate(rows, from, to);
    if (!r) { missing.push({ from, to }); continue; }
    if (r.manual) manualUsed = true;
    if (r.rateDate !== null && (oldestRateDate === null || r.rateDate < oldestRateDate)) oldestRateDate = r.rateDate;
    if (r.fetchedAt !== null && (oldestFetchedAt === null || r.fetchedAt < oldestFetchedAt)) oldestFetchedAt = r.fetchedAt;
  }
  let status: RatesStatusInfo['status'];
  if (missing.length > 0) status = 'none';
  else if (manualUsed) status = 'manual';
  else if (oldestFetchedAt === null) status = 'fresh';
  else {
    const age = now - oldestFetchedAt;
    if (age > RATES_OLD_MS) status = 'old';
    else if (age >= RATES_FRESH_MS || opts?.offline) status = 'last_known';
    else status = 'fresh';
  }
  return { status, oldestRateDate, oldestFetchedAt, manualUsed, missing };
}

const isoDay = (ms: number) => new Date(ms).toISOString().slice(0, 10);

function checkPair(base: string, quote: string): void {
  if (!isSupportedCurrency(base) || !isSupportedCurrency(quote)) throw new ValidationError('Unsupported currency');
  if (base === quote) throw new ValidationError('Base and quote must differ');
}
function checkRate(rate: string): void {
  try { parseRate(rate); } catch { throw new ValidationError('Rate must be a positive decimal number'); }
}

export function createRatesService(ctx: Ctx): RatesService {
  const { db } = ctx;
  const upsert = (r: RateRow) =>
    db.run(
      `INSERT INTO exchange_rates (base, quote, rate, rate_date, fetched_at, source) VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(base, quote, source) DO UPDATE SET rate = excluded.rate, rate_date = excluded.rate_date, fetched_at = excluded.fetched_at`,
      [r.base, r.quote, r.rate, r.rateDate, r.fetchedAt, r.source]);

  return {
    putProviderRows(rows) {
      // Validate everything first so a bad row rejects the whole batch.
      for (const r of rows) {
        checkPair(r.base, r.quote);
        checkRate(r.rate);
        if (!isValidDate(r.rateDate)) throw new ValidationError('rateDate must be YYYY-MM-DD');
        if (!Number.isSafeInteger(r.fetchedAt) || r.fetchedAt < 0) throw new ValidationError('fetchedAt must be epoch ms');
        if (r.source !== 'provider' || !isValid('rate_source', r.source)) throw new ValidationError('Provider rows must have source "provider"');
      }
      db.transaction(() => { for (const r of rows) upsert({ ...r, rate: r.rate.trim() }); });
    },

    setManualRate(base, quote, rate) {
      checkPair(base, quote);
      checkRate(rate);
      const now = ctx.now();
      const row: RateRow = { base, quote, rate: rate.trim(), rateDate: isoDay(now), fetchedAt: now, source: 'manual' };
      db.transaction(() => {
        // One manual rate per unordered pair: a manual B->A replaces a manual A->B.
        db.run("DELETE FROM exchange_rates WHERE source = 'manual' AND base = ? AND quote = ?", [quote, base]);
        upsert(row);
      });
      return row;
    },

    clearManualRate(base, quote) {
      db.run("DELETE FROM exchange_rates WHERE source = 'manual' AND ((base = ? AND quote = ?) OR (base = ? AND quote = ?))",
        [base, quote, quote, base]);
    },

    list: () => loadRateRows(db),

    getRate: (from, to) => resolveRate(loadRateRows(db), from, to),

    lastFetchedAt() {
      const r = db.get<{ m: number | null }>("SELECT MAX(fetched_at) AS m FROM exchange_rates WHERE source = 'provider'");
      return r?.m ?? null;
    },

    getStatus: (pairs, nowMs, opts) => getRatesStatus(loadRateRows(db), pairs, nowMs, opts),
  };
}
