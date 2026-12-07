import { exponentOf } from './currency';

/**
 * Currency conversion (ADR-012). BigInt only, decimal-string rates, ONE rounding at the final minor
 * unit using round-half-to-even. No floats anywhere.
 */
export interface Rational { num: bigint; den: bigint }

/** `exponents`: lookup by code (record or function). Defaults to the bundled table. */
export type ExponentSource = Readonly<Record<string, number>> | ((code: string) => number);

const RATE_RE = /^(\d{1,30})(?:\.(\d{1,30}))?$/;

/** Parses a positive decimal string ("0.92", "1350.5") into an exact rational. Throws on anything else. */
export function parseRate(rate: string): Rational {
  const m = typeof rate === 'string' ? RATE_RE.exec(rate.trim()) : null;
  if (!m) throw new Error(`Invalid rate: "${String(rate)}"`);
  const frac = m[2] ?? '';
  const num = BigInt(m[1] + frac);
  if (num === 0n) throw new Error('Rate must be greater than zero');
  return { num, den: 10n ** BigInt(frac.length) };
}

export function invertRational(r: Rational): Rational {
  if (r.num === 0n) throw new Error('Cannot invert zero');
  return { num: r.den, den: r.num };
}

/**
 * Cross rate through a pivot: rate(A->B) = rate(pivot->B) / rate(pivot->A), kept as an exact rational
 * (no intermediate rounding).
 */
export function crossRate(pivotToFrom: string | Rational, pivotToTo: string | Rational): Rational {
  const a = typeof pivotToFrom === 'string' ? parseRate(pivotToFrom) : pivotToFrom;
  const b = typeof pivotToTo === 'string' ? parseRate(pivotToTo) : pivotToTo;
  return { num: b.num * a.den, den: b.den * a.num };
}

/** Round half to even of num/den (den > 0, num >= 0). */
function divRoundHalfEven(num: bigint, den: bigint): bigint {
  const q = num / den;
  const r2 = (num % den) * 2n;
  if (r2 > den) return q + 1n;
  if (r2 < den) return q;
  return q % 2n === 0n ? q : q + 1n;
}

function exp(source: ExponentSource | undefined, code: string): number {
  const e = source === undefined ? exponentOf(code) : typeof source === 'function' ? source(code) : source[code];
  if (typeof e !== 'number' || !Number.isInteger(e) || e < 0 || e > 18) throw new Error(`No valid exponent for ${code}`);
  return e;
}

/** Same as convert() but returns the exact BigInt (no safe-integer check). */
export function convertBig(
  amountMinor: number | bigint, from: string, to: string, rate: string | Rational, exponents?: ExponentSource,
): bigint {
  const amt = typeof amountMinor === 'bigint' ? amountMinor : BigInt(amountMinor);
  if (typeof amountMinor === 'number' && !Number.isSafeInteger(amountMinor)) throw new Error('Amount must be a safe integer');
  if (amt < 0n) throw new Error('Amount must not be negative');
  const r = typeof rate === 'string' ? parseRate(rate) : rate;
  if (r.num <= 0n || r.den <= 0n) throw new Error('Rate must be greater than zero');
  // to_minor = amt / 10^ef * rate * 10^et
  const ef = exp(exponents, from);
  const et = exp(exponents, to);
  const num = amt * r.num * 10n ** BigInt(et);
  const den = r.den * 10n ** BigInt(ef);
  return divRoundHalfEven(num, den);
}

/**
 * Converts minor units of `from` into minor units of `to` at `rate` (units of `to` per 1 `from`).
 * Throws if the result is not a safe integer. Note a non-zero amount may round to 0.
 */
export function convert(
  amountMinor: number | bigint, from: string, to: string, rate: string | Rational, exponents?: ExponentSource,
): number {
  const out = convertBig(amountMinor, from, to, rate, exponents);
  if (out > BigInt(Number.MAX_SAFE_INTEGER)) throw new Error('Converted amount too large');
  return Number(out);
}
