/** Currency codes, symbols and minor-unit exponents used by the receipt parser. Data and small pure helpers only. */

const ISO_CODES: ReadonlySet<string> = new Set([
  'USD', 'EUR', 'GBP', 'JPY', 'CNY', 'CHF', 'CAD', 'AUD', 'NZD', 'SEK', 'NOK', 'DKK', 'PLN', 'CZK',
  'HUF', 'RON', 'TRY', 'INR', 'KRW', 'BRL', 'MXN', 'ZAR', 'SGD', 'HKD', 'ILS', 'AED', 'SAR', 'RUB',
  'UAH', 'BGN', 'ISK', 'VND', 'THB', 'MYR', 'PHP', 'IDR', 'CLP',
]);

/** Currencies with no minor unit. Everything else in the table uses two decimals. */
const ZERO_DECIMAL_CODES: ReadonlySet<string> = new Set(['JPY', 'KRW', 'VND', 'ISK', 'CLP']);

const SYMBOL_CODES: ReadonlyMap<string, string> = new Map([
  ['€', 'EUR'], ['£', 'GBP'], ['₺', 'TRY'], ['₹', 'INR'], ['₩', 'KRW'], ['₽', 'RUB'], ['₫', 'VND'],
  ['₪', 'ILS'], ['₴', 'UAH'], ['TL', 'TRY'], ['zł', 'PLN'], ['Kč', 'CZK'], ['R$', 'BRL'], ['A$', 'AUD'], ['C$', 'CAD'],
  ['NZ$', 'NZD'], ['HK$', 'HKD'], ['S$', 'SGD'],
]);

/** Symbols shared by several currencies: use the default currency when it is one of them. */
const AMBIGUOUS_SYMBOLS: ReadonlyMap<string, { codes: readonly string[]; fallback: string | null }> = new Map([
  ['$', { codes: ['USD', 'AUD', 'CAD', 'NZD', 'MXN', 'SGD', 'HKD'], fallback: 'USD' }],
  ['¥', { codes: ['JPY', 'CNY'], fallback: null }],
]);

const CURRENCY_TOKEN_RE = /NZ\$|HK\$|A\$|C\$|S\$|R\$|zł|Kč|\bTL\b|[€£₺₹₩₽₫₪₴¥$]|\b[A-Z]{3}\b/g;

function resolveToken(token: string, defaultCurrency: string): string | null {
  const symbol = SYMBOL_CODES.get(token);
  if (symbol !== undefined) return symbol;
  const ambiguous = AMBIGUOUS_SYMBOLS.get(token);
  if (ambiguous !== undefined) {
    return ambiguous.codes.includes(defaultCurrency) ? defaultCurrency : ambiguous.fallback;
  }
  return ISO_CODES.has(token) ? token : null;
}

function isCurrencyToken(token: string): boolean {
  return SYMBOL_CODES.has(token) || AMBIGUOUS_SYMBOLS.has(token) || ISO_CODES.has(token);
}

/** Currency signals in order of appearance. */
export function findCurrencies(text: string, defaultCurrency: string): string[] {
  const found: string[] = [];
  for (const match of text.matchAll(CURRENCY_TOKEN_RE)) {
    const code = resolveToken(match[0], defaultCurrency);
    if (code !== null) found.push(code);
  }
  return found;
}

/** Most frequent signal; ties go to the earlier one. Falls back to the default currency. */
export function documentCurrency(found: readonly string[], defaultCurrency: string): string {
  const counts = new Map<string, number>();
  for (const code of found) counts.set(code, (counts.get(code) ?? 0) + 1);
  let best = defaultCurrency;
  let bestCount = 0;
  for (const code of found) {
    const count = counts.get(code) ?? 0;
    if (count > bestCount) {
      best = code;
      bestCount = count;
    }
  }
  return best;
}

export function minorExponent(code: string): number {
  return ZERO_DECIMAL_CODES.has(code) ? 0 : 2;
}

/** Removes currency symbols and codes from text so they do not read as amounts. */
export function stripCurrencyTokens(text: string): string {
  return text.replace(CURRENCY_TOKEN_RE, (token) => (isCurrencyToken(token) ? ' ' : token));
}
