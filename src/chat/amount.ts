/**
 * Money helpers for the keyword chat engine (ADR-005). Pure, no I/O, no floating point:
 * amounts are read as decimal strings and converted to integer minor units with BigInt.
 * Exponents are ISO 4217 minor-unit digits; unknown codes fall back to 2.
 */

export const CURRENCY_EXPONENT: Readonly<Record<string, number>> = {
  USD: 2, EUR: 2, GBP: 2, TRY: 2, AUD: 2, CAD: 2, CHF: 2, CNY: 2, INR: 2, SEK: 2, NZD: 2,
  MXN: 2, BRL: 2, SGD: 2, HKD: 2, NOK: 2, DKK: 2, PLN: 2, ZAR: 2, AED: 2, SAR: 2,
  JPY: 0, KRW: 0, VND: 0, CLP: 0, ISK: 0,
  BHD: 3, KWD: 3, JOD: 3, OMR: 3, TND: 3, IQD: 3, LYD: 3,
};

export const CURRENCY_SYMBOLS: Readonly<Record<string, string>> = {
  '$': 'USD',
  '€': 'EUR',
  '£': 'GBP',
  '¥': 'JPY',
};

export function isKnownCurrency(code: string): boolean {
  return Object.prototype.hasOwnProperty.call(CURRENCY_EXPONENT, code);
}

export function currencyExponent(code: string): number {
  return isKnownCurrency(code) ? CURRENCY_EXPONENT[code] : 2;
}

/**
 * Parses "12", "12.50", "12,50", "1,200", "1,200.5", "2k" into integer minor units.
 * Returns null for anything malformed, non-positive, not representable exactly in the
 * currency's minor unit (e.g. 12.505 USD), or outside the safe integer range.
 */
export function parseAmountToMinor(raw: string, exponent: number): number | null {
  const match = /^(\d{1,3}(?:,\d{3})+|\d+)(?:[.,](\d+))?(k)?$/i.exec(raw.trim());
  if (!match) return null;
  const [, wholeRaw, fractionRaw = '', kSuffix] = match;

  const digits = wholeRaw.replace(/,/g, '') + fractionRaw;
  // value = digits / 10^scale
  let scale = fractionRaw.length;
  if (kSuffix) scale -= 3;

  // minor = value * 10^exponent = digits * 10^shift
  const shift = exponent - scale;
  let minor: bigint;
  if (shift >= 0) {
    minor = BigInt(digits) * pow10(shift);
  } else {
    const divisor = pow10(-shift);
    const numerator = BigInt(digits);
    if (numerator % divisor !== BigInt(0)) return null;
    minor = numerator / divisor;
  }

  if (minor <= BigInt(0)) return null;
  const asNumber = Number(minor);
  return Number.isSafeInteger(asNumber) ? asNumber : null;
}

/** Formats integer minor units for display, e.g. (1250, 2) -> "12.50", (1200, 0) -> "1200". */
export function formatMinor(minor: number, exponent: number): string {
  const digits = String(minor);
  if (exponent === 0) return digits;
  const padded = digits.padStart(exponent + 1, '0');
  return `${padded.slice(0, -exponent)}.${padded.slice(-exponent)}`;
}

function pow10(n: number): bigint {
  let result = BigInt(1);
  const ten = BigInt(10);
  for (let i = 0; i < n; i += 1) result *= ten;
  return result;
}
