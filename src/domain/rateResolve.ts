import type { RateRow } from '../contracts/rates';
import type { EffectiveRate } from '../contracts/services';
import { crossRate, invertRational, parseRate, type Rational } from './convert';

/** Pure effective-rate lookup over a set of stored rows (ADR-012). No I/O. */

interface Leg { rate: Rational; rows: RateRow[]; via: 'direct' | 'inverse' }

function safeParse(r: string): Rational | null {
  try { return parseRate(r); } catch { return null; }
}

/** Manual rows win over provider rows; direct wins over inverse within a source. Invalid stored rates are skipped. */
function leg(rows: readonly RateRow[], a: string, b: string): Leg | undefined {
  for (const source of ['manual', 'provider'] as const) {
    const direct = rows.find((r) => r.source === source && r.base === a && r.quote === b && safeParse(r.rate));
    if (direct) return { rate: safeParse(direct.rate)!, rows: [direct], via: 'direct' };
    const inv = rows.find((r) => r.source === source && r.base === b && r.quote === a && safeParse(r.rate));
    if (inv) return { rate: invertRational(safeParse(inv.rate)!), rows: [inv], via: 'inverse' };
  }
  return undefined;
}

function summarize(from: string, to: string, rate: Rational, used: RateRow[], via: EffectiveRate['via'], pivot: string | null): EffectiveRate {
  return {
    from, to, rate, via, pivot,
    manual: used.some((r) => r.source === 'manual'),
    rateDate: used.map((r) => r.rateDate).reduce((x, y) => (y < x ? y : x)),
    fetchedAt: Math.min(...used.map((r) => r.fetchedAt)),
  };
}

export function resolveRate(rows: readonly RateRow[], from: string, to: string): EffectiveRate | undefined {
  if (from === to) return { from, to, rate: { num: 1n, den: 1n }, via: 'identity', pivot: null, manual: false, rateDate: null, fetchedAt: null };
  const direct = leg(rows, from, to);
  if (direct) return summarize(from, to, direct.rate, direct.rows, direct.via, null);
  // Pivot: most common base first (stable, deterministic), then alphabetical.
  const counts = new Map<string, number>();
  for (const r of rows) counts.set(r.base, (counts.get(r.base) ?? 0) + 1);
  const pivots = [...counts.keys()].filter((p) => p !== from && p !== to)
    .sort((x, y) => (counts.get(y)! - counts.get(x)!) || (x < y ? -1 : 1));
  for (const p of pivots) {
    const la = leg(rows, p, from);
    const lb = leg(rows, p, to);
    if (la && lb) return summarize(from, to, crossRate(la.rate, lb.rate), [...la.rows, ...lb.rows], 'pivot', p);
  }
  return undefined;
}
