/** ISO-4217 minor-unit exponents for supported currencies (ADR-012/017). */
export const CURRENCY_EXPONENTS: Readonly<Record<string, number>> = {
  JPY: 0,
  USD: 2,
  EUR: 2,
  GBP: 2,
  TRY: 2,
  AUD: 2,
  BHD: 3,
  KWD: 3,
};

export function isSupportedCurrency(code: string): boolean {
  return Object.prototype.hasOwnProperty.call(CURRENCY_EXPONENTS, code);
}

/** Throws on unknown currency: never guess an exponent for money. */
export function exponentOf(code: string): number {
  if (!isSupportedCurrency(code)) throw new Error(`Unsupported currency: ${code}`);
  return CURRENCY_EXPONENTS[code];
}
