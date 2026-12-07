/**
 * Bundled currency table (ADR-012 / ADR-017). Exponents are ISO 4217 minor units.
 * `enabled` = offered to users at launch. Disabled entries stay in the table so the engine and
 * its tests can exercise other exponents (JPY 0, BHD 3).
 */
export interface CurrencyInfo {
  code: string;
  exponent: number;
  symbol: string;
  name: string;
  /** Lower-case words and symbols that users and receipts use for this currency (not the ISO code: that always matches). */
  aliases: readonly string[];
  enabled: boolean;
}

export const CURRENCIES: readonly CurrencyInfo[] = [
  { code: 'EUR', exponent: 2, symbol: '€', name: 'Euro', enabled: true,
    aliases: ['€', 'euro', 'euros', 'eur', 'eu'] },
  { code: 'USD', exponent: 2, symbol: '$', name: 'US dollar', enabled: true,
    aliases: ['$', 'dollar', 'dollars', 'buck', 'bucks', 'us$', 'usd', 'greenback'] },
  { code: 'GBP', exponent: 2, symbol: '£', name: 'Pound sterling', enabled: true,
    aliases: ['£', 'pound', 'pounds', 'quid', 'sterling', 'gbp', 'pound sterling'] },
  { code: 'NGN', exponent: 2, symbol: '₦', name: 'Nigerian naira', enabled: true,
    aliases: ['₦', 'naira', 'ngn', 'nairas'] },
  { code: 'TRY', exponent: 2, symbol: '₺', name: 'Turkish lira', enabled: true,
    aliases: ['₺', 'lira', 'liras', 'tl', 'try', 'türk lirası', 'turk lirasi'] },
  // Present but not offered at launch.
  { code: 'JPY', exponent: 0, symbol: '¥', name: 'Japanese yen', enabled: false, aliases: ['¥', 'yen', 'jpy'] },
  { code: 'BHD', exponent: 3, symbol: 'BD', name: 'Bahraini dinar', enabled: false, aliases: ['dinar', 'bhd'] },
  { code: 'AUD', exponent: 2, symbol: 'A$', name: 'Australian dollar', enabled: false,
    aliases: ['$', 'dollar', 'dollars', 'aud', 'a$', 'aussie dollar'] },
  { code: 'KWD', exponent: 3, symbol: 'KD', name: 'Kuwaiti dinar', enabled: false, aliases: ['dinar', 'kwd'] },
];

const BY_CODE = new Map(CURRENCIES.map((c) => [c.code, c]));

/** Back-compat: code -> exponent for every bundled currency (enabled or not). */
export const CURRENCY_EXPONENTS: Readonly<Record<string, number>> = Object.fromEntries(
  CURRENCIES.map((c) => [c.code, c.exponent]),
);

export function getCurrency(code: string): CurrencyInfo | undefined {
  return BY_CODE.get(code);
}

/** Currencies offered to users (stable order). */
export function enabledCurrencies(table: readonly CurrencyInfo[] = CURRENCIES): CurrencyInfo[] {
  return table.filter((c) => c.enabled);
}

export function isEnabledCurrency(code: string): boolean {
  return BY_CODE.get(code)?.enabled === true;
}

/** True for every bundled currency (enabled or not): the engine and services accept all of them. */
export function isSupportedCurrency(code: string): boolean {
  return BY_CODE.has(code);
}

/** Throws on unknown currency: never guess an exponent for money. */
export function exponentOf(code: string): number {
  const c = BY_CODE.get(code);
  if (!c) throw new Error(`Unsupported currency: ${code}`);
  return c.exponent;
}

const normWord = (w: string) => w.trim().toLocaleLowerCase('en').replace(/[.,;:!?]+$/u, '').replace(/\s+/gu, ' ');

/**
 * Maps a word or symbol to a currency code, considering ENABLED currencies only.
 * Returns null when nothing matches OR when the word is ambiguous between enabled currencies.
 * Ambiguity rule: 'dollar' and '$' resolve to USD only while USD is the single enabled dollar;
 * enabling e.g. AUD or CAD makes them return null so the caller must ask the user.
 * An ISO code (any case) always matches its own currency.
 */
export function resolveCurrencyAlias(word: string, table: readonly CurrencyInfo[] = CURRENCIES): string | null {
  const w = normWord(word);
  if (w === '') return null;
  const hits = new Set<string>();
  for (const c of table) {
    if (!c.enabled) continue;
    if (c.code.toLowerCase() === w || c.aliases.includes(w) || c.symbol.toLocaleLowerCase('en') === w) hits.add(c.code);
  }
  return hits.size === 1 ? [...hits][0] : null;
}
