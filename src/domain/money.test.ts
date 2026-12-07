import { describe, it, expect } from '@jest/globals';
import { parseMinor, formatMinor, addMinor, sumMinor, isValidMinor } from './money';
import { exponentOf, isSupportedCurrency } from './currency';

describe('currency', () => {
  it('exponents', () => {
    expect(exponentOf('JPY')).toBe(0);
    expect(exponentOf('USD')).toBe(2);
    expect(exponentOf('KWD')).toBe(3);
    expect(isSupportedCurrency('XXX')).toBe(false);
    expect(() => exponentOf('XXX')).toThrow();
  });
});

describe('parseMinor', () => {
  it('parses by exponent', () => {
    expect(parseMinor('12', 'USD')).toBe(1200);
    expect(parseMinor('12.5', 'USD')).toBe(1250);
    expect(parseMinor('0.07', 'USD')).toBe(7);
    expect(parseMinor('1234', 'JPY')).toBe(1234);
    expect(parseMinor('1.234', 'BHD')).toBe(1234);
  });
  it('rejects excess precision by default, accepts trailing zeros', () => {
    expect(() => parseMinor('1.005', 'USD')).toThrow();
    expect(parseMinor('1.500', 'USD')).toBe(150);
    expect(() => parseMinor('1.5', 'JPY')).toThrow();
  });
  it('half-up rounding when requested', () => {
    expect(parseMinor('1.005', 'USD', 'half-up')).toBe(101);
    expect(parseMinor('1.004', 'USD', 'half-up')).toBe(100);
    expect(parseMinor('0.5', 'JPY', 'half-up')).toBe(1);
    expect(parseMinor('0.4', 'JPY', 'half-up')).toBe(0);
  });
  it('rejects malformed and negative input', () => {
    for (const s of ['', 'abc', '-1', '1,5', '1.', '.5', '1e3', '1.2.3']) expect(() => parseMinor(s, 'USD')).toThrow();
  });
  it('handles large amounts and rejects unsafe ones', () => {
    expect(parseMinor('9007199254740991', 'JPY')).toBe(9007199254740991);
    expect(parseMinor('90071992547409.91', 'USD')).toBe(9007199254740991);
    expect(() => parseMinor('90071992547409.92', 'USD')).toThrow();
    expect(parseMinor('123456789012.34', 'USD')).toBe(12345678901234);
  });
  it('is exact where floats are not (0.1+0.2 style)', () => {
    expect(parseMinor('0.30', 'USD')).toBe(parseMinor('0.10', 'USD') + parseMinor('0.20', 'USD'));
    expect(parseMinor('1.15', 'USD')).toBe(115);
  });
});

describe('formatMinor', () => {
  it('formats with currency exponent', () => {
    expect(formatMinor(1234, 'USD')).toBe('$12.34');
    expect(formatMinor(5, 'USD')).toBe('$0.05');
    expect(formatMinor(1235, 'JPY')).toMatch(/1,235$/);
    expect(formatMinor(1234, 'BHD')).toMatch(/1\.234$/);
    expect(formatMinor(-1234, 'USD')).toBe('-$12.34');
  });
  it('rejects non-integers', () => {
    expect(() => formatMinor(1.5, 'USD')).toThrow();
  });
});

describe('add/sum', () => {
  it('adds and sums', () => {
    expect(addMinor(1, 2)).toBe(3);
    expect(sumMinor([])).toBe(0);
    expect(sumMinor([100, 250, 1])).toBe(351);
  });
  it('detects overflow and non-integers', () => {
    expect(() => addMinor(Number.MAX_SAFE_INTEGER, 1)).toThrow();
    expect(() => addMinor(0.5, 1)).toThrow();
  });
  it('isValidMinor', () => {
    expect(isValidMinor(1)).toBe(true);
    expect(isValidMinor(0)).toBe(false);
    expect(isValidMinor(-1)).toBe(false);
    expect(isValidMinor(1.5)).toBe(false);
    expect(isValidMinor('1')).toBe(false);
  });
});
