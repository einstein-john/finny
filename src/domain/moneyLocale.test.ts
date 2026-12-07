import { describe, it, expect } from '@jest/globals';
import { formatMoneyForLocale, getLocaleSeparators, parseAmountForLocale } from './money';
import { enabledCurrencies, getCurrency, resolveCurrencyAlias, type CurrencyInfo, CURRENCIES, exponentOf, isEnabledCurrency, isSupportedCurrency } from './currency';

const ok = (text: string, loc: string, cur: string) => {
  const r = parseAmountForLocale(text, loc, cur);
  if (!r.ok) throw new Error(`${text} (${loc} ${cur}): ${r.reason}`);
  return r;
};
const minor = (t: string, l: string, c: string) => ok(t, l, c).minor;

describe('locale separators', () => {
  it.each([
    ['en', '.', ','], ['en-US', '.', ','], ['tr', ',', '.'], ['tr-TR', ',', '.'],
    ['de', ',', '.'], ['es', ',', '.'], ['fr', ',', ' '],
  ])('%s', (loc, dec, grp) => {
    const s = getLocaleSeparators(loc);
    expect(s.decimal).toBe(dec);
    expect(s.group.normalize('NFKC')).toBe(grp.normalize('NFKC'));
  });
  it('falls back for garbage locales', () => {
    expect(getLocaleSeparators('xx-invalid-')).toEqual({ decimal: '.', group: ',' });
  });
});

describe('parseAmountForLocale: per-locale matrix', () => {
  const locales = ['en', 'tr', 'de', 'es', 'fr'];
  it.each(locales)('%s: canonical formatted output round-trips for every enabled currency', (loc) => {
    for (const cur of ['EUR', 'USD', 'GBP', 'NGN', 'TRY', 'JPY', 'BHD']) {
      for (const m of [0, 5, 99, 100, 123456, 100000, 123456789, 5000000000]) {
        const text = new Intl.NumberFormat(loc, { minimumFractionDigits: exponentOf(cur), maximumFractionDigits: exponentOf(cur), useGrouping: true })
          .format(m / 10 ** exponentOf(cur));
        // Number(m / 10**e) is exact enough for these values
        const r = parseAmountForLocale(text, loc, cur);
        expect(r.ok).toBe(true);
        if (r.ok) { expect(r.minor).toBe(m); expect(r.localeMismatch).toBe(false); }
      }
    }
  });
  it('en uses 1,234.56', () => {
    expect(minor('1,234.56', 'en', 'USD')).toBe(123456);
    expect(minor('1234.56', 'en', 'USD')).toBe(123456);
    expect(minor('1,234,567.89', 'en', 'EUR')).toBe(123456789);
    expect(minor('12.5', 'en', 'USD')).toBe(1250);
    expect(minor('12', 'en', 'USD')).toBe(1200);
    expect(minor('0.05', 'en', 'USD')).toBe(5);
    expect(minor('.5', 'en', 'USD')).toBe(50);
  });
  it.each(['tr', 'de', 'es'])('%s uses 1.234,56', (loc) => {
    expect(minor('1.234,56', loc, 'EUR')).toBe(123456);
    expect(minor('1234,56', loc, 'EUR')).toBe(123456);
    expect(minor('12,5', loc, 'TRY')).toBe(1250);
    expect(minor('1.234.567,89', loc, 'TRY')).toBe(123456789);
  });
  it('fr uses spaces and comma', () => {
    expect(minor('1 234,56', 'fr', 'EUR')).toBe(123456);
    expect(minor('1 234,56', 'fr', 'EUR')).toBe(123456);
    expect(minor('1 234 567,89', 'fr', 'EUR')).toBe(123456789);
    expect(minor('12,5', 'fr', 'EUR')).toBe(1250);
  });
  it('1.234,56 vs 1,234.56 is unambiguous in every locale (never x1000); flags a locale mismatch', () => {
    for (const loc of locales) {
      const a = ok('1.234,56', loc, 'USD');
      const b = ok('1,234.56', loc, 'USD');
      expect(a.minor).toBe(123456);
      expect(b.minor).toBe(123456);
      expect(a.localeMismatch).toBe(loc === 'en'); // en: ',' decimal is foreign
      expect(b.localeMismatch).toBe(loc === 'en' ? false : true);
    }
  });
  it("typed '1.234' is 1234 in tr/de/es, never silently 1.234 or x1000 in en", () => {
    expect(minor('1.234', 'tr', 'TRY')).toBe(123400);
    expect(minor('1.234', 'de', 'EUR')).toBe(123400);
    expect(minor('1.234', 'es', 'EUR')).toBe(123400);
    // en: '.' is the decimal; USD cannot hold 3 decimals so it MUST be ambiguous, with the 1234 candidate
    const en = parseAmountForLocale('1.234', 'en', 'USD');
    expect(en.ok).toBe(false);
    if (!en.ok) {
      expect(en.reason).toBe('ambiguous');
      expect(en.candidates?.map((c) => c.minor)).toEqual([123400]);
    }
    // en BHD (3 decimals): 1.234 is representable and is what the locale says
    expect(minor('1.234', 'en', 'BHD')).toBe(1234);
    // JPY (0 decimals) en: ambiguous
    const jpy = parseAmountForLocale('1.234', 'en', 'JPY');
    expect(jpy.ok).toBe(false);
    expect(minor('1,234', 'en', 'JPY')).toBe(1234);
    expect(minor('1.234', 'de', 'JPY')).toBe(1234);
  });
  it("typed '1,234' is 1234 in en and 1.234 (too many decimals => ambiguous) in tr/de", () => {
    expect(minor('1,234', 'en', 'USD')).toBe(123400);
    for (const loc of ['tr', 'de', 'es']) {
      const r = parseAmountForLocale('1,234', loc, 'USD');
      expect(r.ok).toBe(false);
      if (!r.ok) { expect(r.reason).toBe('ambiguous'); expect(r.candidates?.[0].minor).toBe(123400); }
      expect(minor('1,234', loc, 'BHD')).toBe(1234);
    }
  });
  it("fr: '.' is neither decimal nor group, so '1.234' is ambiguous and '1.5' is a flagged decimal", () => {
    const r = parseAmountForLocale('1.234', 'fr', 'EUR');
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toBe('ambiguous');
    const d = ok('1.5', 'fr', 'EUR');
    expect(d.minor).toBe(150);
    expect(d.localeMismatch).toBe(true);
    // BHD: both readings representable -> both candidates offered
    const b = parseAmountForLocale('1.234', 'fr', 'BHD');
    expect(b.ok).toBe(false);
    if (!b.ok) expect(b.candidates?.map((c) => c.minor).sort((x, y) => x - y)).toEqual([1234, 1234000]);
  });
  it('wrong-locale single separators with non-group shapes are plain flagged decimals', () => {
    expect(ok('1.5', 'tr', 'TRY')).toMatchObject({ minor: 150, localeMismatch: true });
    expect(ok('12.50', 'de', 'EUR')).toMatchObject({ minor: 1250, localeMismatch: true });
    expect(ok('1,5', 'en', 'USD')).toMatchObject({ minor: 150, localeMismatch: true });
  });
  it('spaces and apostrophes group digits in any locale', () => {
    expect(minor("1'234.56", 'en', 'USD')).toBe(123456);
    expect(minor('1 234.56', 'en', 'USD')).toBe(123456);
    expect(minor('1 234', 'tr', 'TRY')).toBe(123400);
    expect(minor('1 234,56', 'tr', 'TRY')).toBe(123456);
  });
  it('strips the currency symbol or code', () => {
    expect(minor('$12.50', 'en', 'USD')).toBe(1250);
    expect(minor('12,50 €', 'de', 'EUR')).toBe(1250);
    expect(minor('₺ 1.234,50', 'tr', 'TRY')).toBe(123450);
    expect(minor('USD 5', 'en', 'USD')).toBe(500);
    expect(minor('5 usd', 'en', 'USD')).toBe(500);
    expect(minor('₦1,000', 'en', 'NGN')).toBe(100000);
    expect(minor('£3.20', 'en', 'GBP')).toBe(320);
  });
  it('is exponent aware (JPY 0, BHD 3, USD 2)', () => {
    expect(minor('1500', 'en', 'JPY')).toBe(1500);
    expect(minor('1,500', 'en', 'JPY')).toBe(1500);
    expect(minor('1.234,567', 'de', 'BHD')).toBe(1234567);
    expect(minor('1,234.567', 'en', 'BHD')).toBe(1234567);
    expect(minor('0.5', 'en', 'BHD')).toBe(500);
    expect(parseAmountForLocale('12.345', 'en', 'USD').ok).toBe(false);
    for (const [t, l] of [['12.5', 'en'], ['12,5', 'de']] as const) {
      const r = parseAmountForLocale(t, l, 'JPY');
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.reason).toBe('too_many_decimals');
    }
    const four = parseAmountForLocale('1.2345', 'en', 'USD');
    expect(four.ok === false && four.reason).toBe('too_many_decimals');
  });
  it('rejects invalid input', () => {
    for (const bad of ['', '  ', 'abc', '12a', '-5', '+5', '1.2.3,4', '1,2,3', '1..2', '12,', '1,23.456', '1.234,5,6', '12 34', '1 2345', '€', '1e3', '--1']) {
      const r = parseAmountForLocale(bad, 'en', 'USD');
      expect({ bad, ok: r.ok }).toEqual({ bad, ok: false });
    }
    expect(() => parseAmountForLocale('1', 'en', 'XXX')).toThrow();
  });
  it('rejects amounts beyond the safe integer range', () => {
    const r = parseAmountForLocale('90071992547409.92', 'en', 'USD');
    expect(r.ok === false && r.reason).toBe('too_large');
    expect(minor('90071992547409.91', 'en', 'USD')).toBe(9007199254740991);
  });
  it('accepts zero (callers enforce > 0)', () => {
    expect(minor('0', 'en', 'USD')).toBe(0);
    expect(minor('0,00', 'de', 'EUR')).toBe(0);
  });
  it('interpretedDisplay echoes the value with the ISO code in the locale format', () => {
    expect(ok('1.234,56', 'de', 'EUR').interpretedDisplay).toMatch(/1\.234,56\s*EUR/);
    expect(ok('1,234.56', 'en', 'USD').interpretedDisplay).toMatch(/USD\s*1,234\.56/);
  });
  it('no silent x1000: for every locale/currency, a lone 3-digit-after-separator input either matches the locale rule or is ambiguous', () => {
    for (const loc of ['en', 'tr', 'de', 'es', 'fr']) {
      const { decimal, group } = getLocaleSeparators(loc);
      for (const cur of ['EUR', 'USD', 'GBP', 'NGN', 'TRY', 'JPY', 'BHD']) {
        for (const sep of ['.', ',']) {
          const r = parseAmountForLocale(`1${sep}234`, loc, cur);
          const exp = exponentOf(cur);
          if (r.ok) {
            const asGroup = 1234 * 10 ** exp;
            const asDecimal = 1234 * 10 ** (exp - 3);
            if (sep === group) expect(r.minor).toBe(asGroup);
            else if (sep === decimal && exp >= 3) expect(r.minor).toBe(asDecimal);
            else throw new Error(`silent interpretation ${loc} ${cur} ${sep}`);
          } else {
            expect(r.reason).toBe('ambiguous');
          }
        }
      }
    }
  });
});

describe('formatMoneyForLocale', () => {
  it('formats per locale', () => {
    expect(formatMoneyForLocale(123456, 'USD', 'en')).toBe('$1,234.56');
    expect(formatMoneyForLocale(123456, 'EUR', 'de')).toMatch(/^1\.234,56\s€$/);
    expect(formatMoneyForLocale(123456, 'TRY', 'tr')).toMatch(/₺1\.234,56/);
    expect(formatMoneyForLocale(-5, 'USD', 'en')).toBe('-$0.05');
    expect(formatMoneyForLocale(1500, 'JPY', 'en')).toBe('¥1,500');
    expect(formatMoneyForLocale(1234567, 'BHD', 'en', { display: 'code' })).toMatch(/BHD\s?1,234\.567/);
  });
  it('shows the ISO code when asked', () => {
    expect(formatMoneyForLocale(123456, 'USD', 'en', { display: 'code' })).toMatch(/^USD\s1,234\.56$/);
    expect(formatMoneyForLocale(123456, 'EUR', 'fr', { display: 'code' })).toMatch(/EUR/);
    expect(formatMoneyForLocale(123456, 'NGN', 'en', { display: 'code' })).toMatch(/NGN/);
  });
  it('is exact above 2^53 / float precision and rejects unsafe input', () => {
    expect(formatMoneyForLocale(9007199254740991, 'USD', 'en')).toBe('$90,071,992,547,409.91');
    expect(() => formatMoneyForLocale(1.5, 'USD', 'en')).toThrow();
    expect(() => formatMoneyForLocale(1, 'XXX', 'en')).toThrow();
  });
  it('falls back to en-US for an invalid locale tag', () => {
    expect(formatMoneyForLocale(100, 'USD', 'not a locale')).toBe('$1.00');
  });
});

describe('currency table', () => {
  it('enables exactly EUR, USD, GBP, NGN, TRY at launch, all exponent 2', () => {
    const e = enabledCurrencies();
    expect(e.map((c) => c.code).sort()).toEqual(['EUR', 'GBP', 'NGN', 'TRY', 'USD']);
    for (const c of e) expect(c.exponent).toBe(2);
  });
  it('keeps JPY (0) and BHD (3) present but disabled', () => {
    expect(getCurrency('JPY')).toMatchObject({ exponent: 0, enabled: false });
    expect(getCurrency('BHD')).toMatchObject({ exponent: 3, enabled: false });
    expect(isEnabledCurrency('JPY')).toBe(false);
    expect(isSupportedCurrency('JPY')).toBe(true);
    expect(isSupportedCurrency('XYZ')).toBe(false);
    expect(getCurrency('XYZ')).toBeUndefined();
  });
  it('has unique codes with symbol and name', () => {
    expect(new Set(CURRENCIES.map((c) => c.code)).size).toBe(CURRENCIES.length);
    for (const c of CURRENCIES) { expect(c.symbol).not.toBe(''); expect(c.name).not.toBe(''); }
  });
  it.each([
    ['lira', 'TRY'], ['Lira', 'TRY'], ['TL', 'TRY'], ['₺', 'TRY'], ['naira', 'NGN'], ['₦', 'NGN'],
    ['pounds', 'GBP'], ['quid', 'GBP'], ['£', 'GBP'], ['euros', 'EUR'], ['€', 'EUR'], ['eur', 'EUR'],
    ['dollars', 'USD'], ['$', 'USD'], ['bucks', 'USD'], ['  usd. ', 'USD'],
  ])('resolves %s -> %s', (w, code) => {
    expect(resolveCurrencyAlias(w)).toBe(code);
  });
  it('returns null for unknown, empty and disabled-only words', () => {
    for (const w of ['', '  ', 'zloty', 'yen', 'jpy', 'dinar', 'monopoly']) expect(resolveCurrencyAlias(w)).toBeNull();
  });
  it("'dollar' resolves to USD only while no other dollar is enabled", () => {
    const withAud: CurrencyInfo[] = CURRENCIES.map((c) => (c.code === 'AUD' ? { ...c, enabled: true } : c));
    expect(resolveCurrencyAlias('dollar', withAud)).toBeNull();
    expect(resolveCurrencyAlias('$', withAud)).toBeNull();
    expect(resolveCurrencyAlias('usd', withAud)).toBe('USD');
    expect(resolveCurrencyAlias('aud', withAud)).toBe('AUD');
    expect(resolveCurrencyAlias('dollar')).toBe('USD');
  });
});
