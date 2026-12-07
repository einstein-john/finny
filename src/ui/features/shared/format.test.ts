import { describe, it, expect } from '@jest/globals';
import { dayHeader, minorToInput, monthEndOf, percentOf, shiftMonths, signedMoney } from './format';
import { customRangeError, DEFAULT_FILTERS, toServiceFilter } from '../transactions/filters';
import { parseAmountInput, parseMoneyField } from '../transactions/amountInput';

describe('format helpers', () => {
  it('formats signed money and day headers', () => {
    expect(signedMoney('expense', 650, 'USD')).toBe('−$6.50');
    expect(signedMoney('income', 320000, 'USD')).toBe('+$3,200.00');
    expect(dayHeader('2026-11-15', '2026-11-15')).toBe('Today · Sun 15 Nov');
    expect(dayHeader('2026-11-14', '2026-11-15')).toBe('Sat 14 Nov');
  });
  it('does month maths and minor<->input with integers', () => {
    expect(shiftMonths('2026-11-01', 2)).toBe('2027-01-01');
    expect(shiftMonths('2026-01-01', -1)).toBe('2025-12-01');
    expect(monthEndOf('2026-02-01')).toBe('2026-02-28');
    expect(minorToInput(4820, 'USD')).toBe('48.20');
    expect(minorToInput(5, 'USD')).toBe('0.05');
    expect(minorToInput(500, 'JPY')).toBe('500');
    expect(percentOf(22600, 20000)).toBe(113);
  });
  it('parses amounts without floats and rejects bad input', () => {
    expect(parseAmountInput('12.50', 'USD')).toEqual({ minor: 1250 });
    expect(parseAmountInput('0.1', 'USD')).toEqual({ minor: 10 });
    expect(parseAmountInput('', 'USD')).toHaveProperty('error');
    expect(parseAmountInput('0', 'USD')).toHaveProperty('error');
    expect(parseAmountInput('1.234', 'USD')).toHaveProperty('error');
    expect(parseAmountInput('abc', 'USD')).toHaveProperty('error');
  });
  it('builds service filters', () => {
    expect(toServiceFilter(DEFAULT_FILTERS, ' cafe ', '2026-11-15')).toEqual({ from: '2026-11-01', to: '2026-11-30', search: 'cafe' });
    expect(toServiceFilter({ ...DEFAULT_FILTERS, range: 'all', kind: 'income', accountId: 'a' }, '', '2026-11-15')).toEqual({ kind: 'income', accountId: 'a' });
    expect(customRangeError({ ...DEFAULT_FILTERS, range: 'custom', customFrom: '2026-12-01', customTo: '2026-11-01' })).toMatch(/after/);
  });
  it('shows transfers without a sign', () => {
    expect(signedMoney('transfer', 650, 'USD', 'en-US')).toBe('$6.50');
  });
  it('never guesses an ambiguous amount: asks, and honours only a matching confirmation', () => {
    const r = parseMoneyField('1.234', 'USD', 'fr-FR');
    expect(r.kind).toBe('ambiguous');
    const confirmedMinor = r.kind === 'ambiguous' ? r.candidates[0].minor : 0;
    expect(parseMoneyField('1.234', 'USD', 'fr-FR', { text: '1.234', minor: confirmedMinor })).toEqual({ kind: 'ok', minor: confirmedMinor });
    expect(parseMoneyField('1.235', 'USD', 'fr-FR', { text: '1.234', minor: confirmedMinor }).kind).toBe('ambiguous');
    expect(parseMoneyField('12,50', 'USD', 'tr-TR')).toEqual({ kind: 'ok', minor: 1250 });
    expect(parseMoneyField('0', 'USD', 'en-US').kind).toBe('error');
  });
});
