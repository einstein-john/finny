import { exponentOf } from './currency';

/** Money is integer minor units (ADR-000). No floats are ever used for arithmetic. */
export type RoundingMode = 'reject' | 'half-up';

export function isValidMinor(n: unknown): n is number {
  return typeof n === 'number' && Number.isSafeInteger(n) && n > 0;
}

/** Parses a plain decimal string ("12", "12.5", "1234.56") into positive-or-zero minor units. */
export function parseMinor(input: string, currency: string, rounding: RoundingMode = 'reject'): number {
  const exp = exponentOf(currency);
  const m = /^(\d+)(?:\.(\d+))?$/.exec(input.trim());
  if (!m) throw new Error(`Invalid amount: "${input}"`);
  const whole = m[1];
  const frac = m[2] ?? '';
  const kept = frac.slice(0, exp).padEnd(exp, '0');
  const rest = frac.slice(exp);
  let value = BigInt(whole + kept);
  if (rest.length > 0 && /[^0]/.test(rest)) {
    if (rounding === 'reject') throw new Error(`Too many decimal places for ${currency}: "${input}"`);
    if (rest.charCodeAt(0) >= 53) value += 1n; // '5' => half-up
  }
  if (value > BigInt(Number.MAX_SAFE_INTEGER)) throw new Error('Amount too large');
  return Number(value);
}

/** Formats minor units for display. Display only: never parse the result. */
export function formatMinor(minor: number, currency: string, locale = 'en-US'): string {
  const exp = exponentOf(currency);
  if (!Number.isSafeInteger(minor)) throw new Error('Amount must be a safe integer');
  const neg = minor < 0;
  const digits = String(Math.abs(minor)).padStart(exp + 1, '0');
  const decimal = exp === 0 ? digits : `${digits.slice(0, -exp)}.${digits.slice(-exp)}`;
  const nf = new Intl.NumberFormat(locale, {
    style: 'currency', currency, minimumFractionDigits: exp, maximumFractionDigits: exp,
  });
  return nf.format((neg ? -1 : 1) * Number(decimal));
}

export function addMinor(a: number, b: number): number {
  const r = a + b;
  if (!Number.isSafeInteger(a) || !Number.isSafeInteger(b) || !Number.isSafeInteger(r)) {
    throw new Error('Money overflow');
  }
  return r;
}

export function sumMinor(values: readonly number[]): number {
  return values.reduce((acc, v) => addMinor(acc, v), 0);
}
