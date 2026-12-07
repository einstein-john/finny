import { exponentOf, getCurrency } from './currency';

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

// ---------------------------------------------------------------------------------------------
// Locale-aware formatting and parsing (ADR-017)
// ---------------------------------------------------------------------------------------------

export interface FormatMoneyOptions {
  /** 'symbol' (default), 'code' (always shows the ISO code, e.g. "1,234.56 USD") or 'name'. */
  display?: 'symbol' | 'code' | 'name';
}

function decimalString(minor: number, exp: number): string {
  const neg = minor < 0;
  const digits = String(Math.abs(minor)).padStart(exp + 1, '0');
  const body = exp === 0 ? digits : `${digits.slice(0, -exp)}.${digits.slice(-exp)}`;
  return neg ? `-${body}` : body;
}

/** Formats minor units for a locale. Exact for any safe integer (decimal string, no float). Display only. */
export function formatMoneyForLocale(
  minor: number, currency: string, locale: string, opts: FormatMoneyOptions = {},
): string {
  const exp = exponentOf(currency);
  if (!Number.isSafeInteger(minor)) throw new Error('Amount must be a safe integer');
  const dec = decimalString(minor, exp);
  const make = (loc: string) => new Intl.NumberFormat(loc, {
    style: 'currency', currency, currencyDisplay: opts.display ?? 'symbol',
    minimumFractionDigits: exp, maximumFractionDigits: exp,
  });
  let nf: Intl.NumberFormat;
  try { nf = make(locale); } catch { nf = make('en-US'); }
  // Intl.NumberFormat v3 accepts exact decimal strings; older engines coerce to Number (still fine for display).
  return nf.format(dec as unknown as number);
}

export interface LocaleSeparators { decimal: string; group: string }

const SEPARATOR_FALLBACK: Record<string, LocaleSeparators> = {
  en: { decimal: '.', group: ',' },
  tr: { decimal: ',', group: '.' },
  de: { decimal: ',', group: '.' },
  es: { decimal: ',', group: '.' },
  fr: { decimal: ',', group: ' ' },
};

/** Decimal and grouping separators for a locale, from Intl (falls back to a small table, then to en). */
export function getLocaleSeparators(locale: string): LocaleSeparators {
  try {
    const parts = new Intl.NumberFormat(locale).formatToParts(1234567.5);
    const decimal = parts.find((p) => p.type === 'decimal')?.value;
    const group = parts.find((p) => p.type === 'group')?.value;
    if (decimal && group) return { decimal, group };
  } catch { /* fall through to table */ }
  return SEPARATOR_FALLBACK[locale.toLowerCase().split(/[-_]/)[0]] ?? SEPARATOR_FALLBACK.en;
}

export interface AmountCandidate { minor: number; interpretedDisplay: string }

export type ParseAmountResult =
  | {
      ok: true; minor: number;
      /** Human-readable echo of what was understood, with the ISO code, for the UI to show. */
      interpretedDisplay: string;
      /** True when the typed separators are not this locale's (value was still unambiguous). */
      localeMismatch: boolean;
    }
  | {
      ok: false;
      /**
       * ambiguous: the text could mean two amounts (or a thousands grouping vs a decimal); the UI MUST ask.
       * Never auto-pick: a wrong choice is a 1000x error.
       */
      reason: 'invalid' | 'ambiguous' | 'too_many_decimals' | 'too_large';
      message: string;
      candidates?: AmountCandidate[];
    };

const SPACE_GROUP = /^(\d{1,3}(?:[ '’]\d{3})+)([.,]\d+)?$/u;

/**
 * Parses an amount typed by a user in `locale`'s number format into minor units of `currency`.
 * Never silently shifts by 1000: when a single separator followed by exactly 3 digits could be a
 * thousands group or a decimal (and the locale reading is not representable or the separator is not
 * the locale's), the result is `ambiguous` with candidates. Zero is accepted (callers validate > 0).
 * Negative or signed input is invalid.
 */
export function parseAmountForLocale(text: string, locale: string, currency: string): ParseAmountResult {
  const exp = exponentOf(currency); // throws for unknown currency
  const { decimal: D, group: G0 } = getLocaleSeparators(locale);
  const G = G0.normalize('NFKC'); // narrow no-break space -> ' '
  const fail = (reason: 'invalid' | 'too_many_decimals' | 'too_large', message: string): ParseAmountResult =>
    ({ ok: false, reason, message });
  const show = (minor: number) => formatMoneyForLocale(minor, currency, locale, { display: 'code' });

  let t = String(text ?? '').normalize('NFKC').trim();
  // Strip the currency's own code/symbol at either end.
  const sym = (c: string) => c.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const code = currency;
  const info = [code, ...(symbolsOf(currency))].map(sym).join('|');
  t = t.replace(new RegExp(`^(?:${info})\\s*|\\s*(?:${info})$`, 'giu'), '').trim();
  if (t === '') return fail('invalid', 'Enter an amount');
  if (/^[+-]/.test(t)) return fail('invalid', 'Amount must be a positive number');

  let spaceGrouped = false;
  if (/[ '’]/u.test(t)) {
    const m = SPACE_GROUP.exec(t);
    if (!m) return fail('invalid', 'Invalid number');
    spaceGrouped = true;
    t = m[1].replace(/[ '’]/gu, '') + (m[2] ?? '');
  }
  if (!/^[\d.,]+$/.test(t)) return fail('invalid', 'Invalid number');
  if (/[.,]$/.test(t)) return fail('invalid', 'Invalid number');
  if (/^[.,]/.test(t)) t = `0${t}`;

  const seps = [...t].filter((c) => c === '.' || c === ',');
  const distinct = new Set(seps);
  let int: string;
  let frac = '';
  let mismatch = false;

  const build = (i: string, f: string): ParseAmountResult => {
    if (f.length > exp) return fail('too_many_decimals', `${currency} allows at most ${exp} decimal places`);
    const big = BigInt((i + f.padEnd(exp, '0')) || '0');
    if (big > BigInt(Number.MAX_SAFE_INTEGER)) return fail('too_large', 'Amount too large');
    const minor = Number(big);
    return { ok: true, minor, interpretedDisplay: show(minor), localeMismatch: mismatch };
  };
  const groupMinor = (i: string): number | null => {
    const big = BigInt(i + '0'.repeat(exp));
    return big > BigInt(Number.MAX_SAFE_INTEGER) ? null : Number(big);
  };

  if (distinct.size === 0) {
    return build(t, '');
  }
  if (spaceGrouped) {
    // Spaces are the group separator, so the one remaining separator is the decimal.
    const m = /^(\d+)(?:([.,])(\d+))?$/.exec(t);
    if (!m) return fail('invalid', 'Invalid number');
    mismatch = m[2] !== undefined && m[2] !== D;
    return build(m[1], m[3] ?? '');
  }
  if (distinct.size === 2) {
    const last = seps[seps.length - 1];
    const other = last === '.' ? ',' : '.';
    const at = t.lastIndexOf(last);
    const left = t.slice(0, at);
    const right = t.slice(at + 1);
    const o = sym(other);
    if (!new RegExp(`^[1-9]\\d{0,2}(?:${o}\\d{3})+$`).test(left) || !/^\d+$/.test(right)) {
      return fail('invalid', 'Invalid number');
    }
    mismatch = last !== D;
    return build(left.split(other).join(''), right);
  }
  // Exactly one distinct separator.
  const s = [...distinct][0];
  const parts = t.split(s);
  if (parts.length > 2) {
    const o = sym(s);
    if (!new RegExp(`^[1-9]\\d{0,2}(?:${o}\\d{3})+$`).test(t)) return fail('invalid', 'Invalid number');
    mismatch = s !== G;
    return build(parts.join(''), '');
  }
  const [m, n] = parts;
  const groupPattern = /^[1-9]\d{0,2}$/.test(m) && n.length === 3;
  const asGroup = (): AmountCandidate[] => {
    const gm = groupMinor(m + n);
    return gm === null ? [] : [{ minor: gm, interpretedDisplay: show(gm) }];
  };
  const asDecimalCandidate = (): AmountCandidate[] => {
    const r = n.length <= exp ? build(m, n) : null;
    return r && r.ok ? [{ minor: r.minor, interpretedDisplay: r.interpretedDisplay }] : [];
  };
  if (s === D) {
    if (n.length <= exp) return build(m, n);
    if (groupPattern) {
      return {
        ok: false, reason: 'ambiguous', candidates: asGroup(),
        message: `"${t}" has more decimals than ${currency} allows; it may be a thousands separator`,
      };
    }
    return fail('too_many_decimals', `${currency} allows at most ${exp} decimal places`);
  }
  if (s === G) {
    if (groupPattern) return build(m + n, '');
    mismatch = true;
    return build(m, n);
  }
  // Separator that is neither this locale's decimal nor its group (e.g. '.' in fr).
  if (groupPattern) {
    return {
      ok: false, reason: 'ambiguous', candidates: [...asGroup(), ...asDecimalCandidate()],
      message: `"${t}" could be a thousands separator or a decimal point`,
    };
  }
  mismatch = true;
  return build(m, n);
}

function symbolsOf(currency: string): string[] {
  const c = getCurrency(currency);
  return c ? [c.symbol] : [];
}
