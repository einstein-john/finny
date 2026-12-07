import { describe, it, expect } from '@jest/globals';
import { formatDate, formatNumber, parseIsoDate } from './format';
import { pseudoLocalize } from './pseudo';

describe('formatDate', () => {
  it('formats a date-only string in the given locale', () => {
    expect(formatDate('2026-12-07', 'en-US', 'long')).toBe('December 7, 2026');
    expect(formatDate('2026-12-07', 'en-US', 'medium')).toBe('Dec 7, 2026');
  });

  it('keeps the calendar day for date-only strings', () => {
    const date = parseIsoDate('2026-01-01');
    expect(date.getFullYear()).toBe(2026);
    expect(date.getMonth()).toBe(0);
    expect(date.getDate()).toBe(1);
  });

  it('accepts full timestamps', () => {
    expect(formatDate('2026-12-07T12:00:00.000Z', 'en-US', 'short')).toMatch(/12\/\d{1,2}\/26/);
  });

  it('throws on invalid input', () => {
    expect(() => formatDate('not-a-date', 'en-US')).toThrow(RangeError);
  });
});

describe('formatNumber', () => {
  it('uses the device locale separators', () => {
    expect(formatNumber(1234.5, 'de-DE')).toBe('1.234,5');
    expect(formatNumber(1234.5, 'tr-TR')).toBe('1.234,5');
    expect(formatNumber(1234.5, 'en-US')).toBe('1,234.5');
  });

  it('passes options through', () => {
    expect(formatNumber(0.256, 'en-US', { style: 'percent' })).toBe('26%');
  });
});

describe('pseudoLocalize', () => {
  it('accents letters, keeps placeholders, wraps and pads', () => {
    const result = pseudoLocalize('Save {count}');
    expect(result.startsWith('[')).toBe(true);
    expect(result.endsWith(']')).toBe(true);
    expect(result).toContain('{count}');
    expect(result).toContain('Šáṽé');
    expect(result.length).toBeGreaterThan('Save {count}'.length * 1.3);
  });
});
