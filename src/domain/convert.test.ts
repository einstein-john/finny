import { describe, it, expect } from '@jest/globals';
import { convert, convertBig, crossRate, parseRate } from './convert';

describe('parseRate', () => {
  it('parses exact decimals', () => {
    expect(parseRate('0.92')).toEqual({ num: 92n, den: 100n });
    expect(parseRate('1350')).toEqual({ num: 1350n, den: 1n });
  });
  it.each(['', '0', '0.0', '-1', '1e3', '1,5', 'abc', '.5', '1.', ' ', '1.2.3'])('rejects %j', (r) => {
    expect(() => parseRate(r)).toThrow();
  });
});

describe('convert', () => {
  it('hand-checked cases (2 -> 2 exponent)', () => {
    expect(convert(10000, 'USD', 'EUR', '0.92')).toBe(9200);
    expect(convert(1, 'USD', 'EUR', '0.92')).toBe(1); // 0.92 minor -> 1
    expect(convert(1234, 'USD', 'EUR', '0.9')).toBe(1111); // 1110.6 -> 1111
    expect(convert(0, 'USD', 'EUR', '0.9')).toBe(0);
  });
  it('rounds half to even at the final unit only', () => {
    expect(convert(5, 'USD', 'EUR', '0.5')).toBe(2); // 2.5 -> 2
    expect(convert(7, 'USD', 'EUR', '0.5')).toBe(4); // 3.5 -> 4
    expect(convert(3, 'USD', 'EUR', '0.5')).toBe(2); // 1.5 -> 2
    expect(convert(1, 'USD', 'EUR', '0.5')).toBe(0); // 0.5 -> 0
    expect(convert(11, 'USD', 'EUR', '0.5')).toBe(6); // 5.5 -> 6
    expect(convert(9, 'USD', 'EUR', '0.5')).toBe(4); // 4.5 -> 4
    expect(convert(21, 'USD', 'EUR', '0.1')).toBe(2); // 2.1 -> 2
    expect(convert(25, 'USD', 'EUR', '0.1')).toBe(2); // 2.5 -> 2
    expect(convert(35, 'USD', 'EUR', '0.1')).toBe(4); // 3.5 -> 4
    expect(convert(26, 'USD', 'EUR', '0.1')).toBe(3); // 2.6 -> 3
  });
  it('is exponent aware (JPY 0, BHD 3)', () => {
    // 100.00 USD -> JPY at 150.5 = 15050 yen
    expect(convert(10000, 'USD', 'JPY', '150.5')).toBe(15050);
    // 1000 JPY -> USD at 0.0066 = 6.6 USD = 660 minor
    expect(convert(1000, 'JPY', 'USD', '0.0066')).toBe(660);
    // 10.00 USD -> BHD at 0.376 = 3.760 BHD = 3760 fils
    expect(convert(1000, 'USD', 'BHD', '0.376')).toBe(3760);
    // 3.760 BHD -> USD at 2.6596 = 10.00 USD (9.999.. rounds to 1000)
    expect(convert(3760, 'BHD', 'USD', '2.6596')).toBe(1000);
    expect(convert(1, 'BHD', 'JPY', '400')).toBe(0); // 0.001 BHD * 400 = 0.4 yen -> 0
    expect(convert(1, 'BHD', 'JPY', '500')).toBe(0); // 0.5 -> 0 (half even)
    expect(convert(3, 'BHD', 'JPY', '500')).toBe(2); // 1.5 -> 2
  });
  it('uses a caller exponent lookup', () => {
    expect(convert(100, 'AAA', 'BBB', '2', { AAA: 2, BBB: 4 })).toBe(20000);
    expect(convert(100, 'AAA', 'BBB', '2', (c) => (c === 'AAA' ? 2 : 0))).toBe(2);
    expect(() => convert(1, 'AAA', 'BBB', '1', { AAA: 2 })).toThrow();
  });
  it('handles products beyond 2^53 exactly', () => {
    const amt = Number.MAX_SAFE_INTEGER; // 9007199254740991
    expect(convertBig(amt, 'USD', 'EUR', '1')).toBe(9007199254740991n);
    // x 1.00000000000000000001 => + 90071.99254740991 * 1e-? exact: amt*100000000000000000001/1e20
    const exact = (BigInt(amt) * 100000000000000000001n);
    const q = exact / 10n ** 20n;
    const r2 = (exact % 10n ** 20n) * 2n;
    const want = r2 > 10n ** 20n ? q + 1n : q; // not exactly half
    expect(convertBig(amt, 'USD', 'EUR', '1.00000000000000000001')).toBe(want);
    // a float multiplication would be off: 9007199254740991 * 0.5 = 4503599627370495.5 -> half even 4503599627370496
    expect(convert(amt, 'USD', 'EUR', '0.5')).toBe(4503599627370496);
    expect(convert(9007199254740989, 'USD', 'EUR', '0.5')).toBe(4503599627370494); // .5 -> even
    expect(() => convert(amt, 'USD', 'EUR', '2')).toThrow(/too large/);
    expect(convertBig(amt, 'USD', 'EUR', '2')).toBe(18014398509481982n);
  });
  it('rejects invalid input', () => {
    expect(() => convert(-1, 'USD', 'EUR', '1')).toThrow();
    expect(() => convert(1.5, 'USD', 'EUR', '1')).toThrow();
    expect(() => convert(1, 'USD', 'EUR', '0')).toThrow();
    expect(() => convert(1, 'USD', 'XXX', '1')).toThrow(/Unsupported/);
  });
});

describe('crossRate via pivot', () => {
  it('computes rate(pivot->B)/rate(pivot->A) exactly with one rounding', () => {
    // pivot EUR: EUR->USD 1.1, EUR->GBP 0.85  => USD->GBP = 0.85/1.1
    const r = crossRate('1.1', '0.85');
    expect(r).toEqual({ num: 85n * 10n, den: 100n * 11n });
    // 110.00 USD -> exactly 85.00 GBP
    expect(convert(11000, 'USD', 'GBP', r)).toBe(8500);
    // one rounding: 1 USD cent -> 0.7727 cent -> 1
    expect(convert(1, 'USD', 'GBP', r)).toBe(1);
  });
  it('differs from rounding the cross rate to a decimal first', () => {
    const r = crossRate('3', '1'); // 1/3
    // 1000000 * 1/3 = 333333.33 -> 333333 (a 4dp pre-rounded 0.3333 would give 333300)
    expect(convert(1000000, 'USD', 'EUR', r)).toBe(333333);
  });
  it('rejects zero legs', () => {
    expect(() => crossRate('0', '1')).toThrow();
  });
});
