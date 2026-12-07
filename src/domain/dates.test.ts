import { describe, it, expect } from '@jest/globals';
import { isValidDate, isPeriodStart, nextPeriodStart } from './dates';

describe('dates', () => {
  it('validates', () => {
    expect(isValidDate('2024-02-29')).toBe(true);
    expect(isValidDate('2023-02-29')).toBe(false);
    expect(isValidDate('2024-13-01')).toBe(false);
    expect(isValidDate('2024-1-01')).toBe(false);
    expect(isValidDate(20240101)).toBe(false);
  });
  it('period helpers', () => {
    expect(isPeriodStart('2024-05-01')).toBe(true);
    expect(isPeriodStart('2024-05-02')).toBe(false);
    expect(nextPeriodStart('2024-12-01')).toBe('2025-01-01');
    expect(nextPeriodStart('2024-05-01')).toBe('2024-06-01');
  });
});
