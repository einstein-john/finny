import { describe, it, expect } from '@jest/globals';
import {
  MAX_UPCOMING, addDays, dueDatesBetween, isDueDate, nthDueDate, occurrenceId, occurrenceTransactionId, projectUpcoming,
  validateSchedule, type Schedule,
} from './recurrence';

const s = (frequency: Schedule['frequency'], startOn: string, interval = 1, endOn: string | null = null): Schedule =>
  ({ frequency, interval, startOn, endOn });

describe('recurrence math', () => {
  it('addDays crosses month/year/leap boundaries', () => {
    expect(addDays('2024-02-28', 1)).toBe('2024-02-29');
    expect(addDays('2023-02-28', 1)).toBe('2023-03-01');
    expect(addDays('2024-12-31', 1)).toBe('2025-01-01');
    expect(addDays('2025-03-01', -1)).toBe('2025-02-28');
  });
  it('monthly clamps to month end and stays anchored to the original day (no drift)', () => {
    const r = s('monthly', '2025-01-31');
    expect(dueDatesBetween(r, '2025-01-01', '2025-06-30')).toEqual(
      ['2025-01-31', '2025-02-28', '2025-03-31', '2025-04-30', '2025-05-31', '2025-06-30']);
  });
  it('monthly clamps to Feb 29 in leap years', () => {
    expect(dueDatesBetween(s('monthly', '2024-01-31'), '2024-02-01', '2024-03-31')).toEqual(['2024-02-29', '2024-03-31']);
    expect(dueDatesBetween(s('monthly', '2024-01-30'), '2024-02-01', '2024-02-29')).toEqual(['2024-02-29']);
  });
  it('monthly with interval 3 and year rollover', () => {
    expect(dueDatesBetween(s('monthly', '2024-11-30', 3), '2024-01-01', '2025-12-31')).toEqual(
      ['2024-11-30', '2025-02-28', '2025-05-30', '2025-08-30', '2025-11-30']);
  });
  it('weekly and daily with intervals', () => {
    expect(dueDatesBetween(s('weekly', '2025-01-01', 2), '2025-01-01', '2025-02-01')).toEqual(['2025-01-01', '2025-01-15', '2025-01-29']);
    expect(dueDatesBetween(s('daily', '2025-02-27', 2), '2025-02-27', '2025-03-04')).toEqual(['2025-02-27', '2025-03-01', '2025-03-03']);
  });
  it('yearly from Feb 29 clamps to Feb 28 then returns to Feb 29', () => {
    expect(dueDatesBetween(s('yearly', '2024-02-29'), '2024-01-01', '2028-12-31')).toEqual(
      ['2024-02-29', '2025-02-28', '2026-02-28', '2027-02-28', '2028-02-29']);
  });
  it('end_on is inclusive and bounds the series', () => {
    expect(dueDatesBetween(s('monthly', '2025-01-15', 1, '2025-03-15'), '2025-01-01', '2025-12-31'))
      .toEqual(['2025-01-15', '2025-02-15', '2025-03-15']);
    expect(dueDatesBetween(s('monthly', '2025-01-15', 1, '2025-03-14'), '2025-01-01', '2025-12-31')).toHaveLength(2);
  });
  it('window is inclusive and far-past `from` skips ahead correctly', () => {
    const r = s('monthly', '2000-01-31');
    expect(dueDatesBetween(r, '2025-02-28', '2025-02-28')).toEqual(['2025-02-28']);
    expect(dueDatesBetween(r, '2025-03-01', '2025-03-30')).toEqual([]);
    expect(dueDatesBetween(s('daily', '2000-01-01'), '2025-06-10', '2025-06-12')).toEqual(['2025-06-10', '2025-06-11', '2025-06-12']);
    expect(dueDatesBetween(s('weekly', '2000-01-01'), '2025-06-10', '2025-06-20')).toEqual(['2025-06-14']);
  });
  it('nthDueDate and isDueDate', () => {
    expect(nthDueDate(s('monthly', '2025-01-31'), 2)).toBe('2025-03-31');
    expect(isDueDate(s('weekly', '2025-01-01'), '2025-01-08')).toBe(true);
    expect(isDueDate(s('weekly', '2025-01-01'), '2025-01-09')).toBe(false);
  });
  it('limit and validation', () => {
    expect(dueDatesBetween(s('daily', '2025-01-01'), '2025-01-01', '2030-01-01', 5)).toHaveLength(5);
    expect(validateSchedule(s('daily', '2025-01-01', 0))).toMatch(/Interval/);
    expect(validateSchedule(s('daily', '2025-02-30'))).toMatch(/Start/);
    expect(validateSchedule(s('daily', '2025-01-02', 1, '2025-01-01'))).toMatch(/End/);
    expect(validateSchedule(s('hourly' as never, '2025-01-01'))).toMatch(/frequency/);
    expect(dueDatesBetween(s('daily', '2025-02-30'), '2025-01-01', '2025-12-31')).toEqual([]);
  });
  it('deterministic UUIDv5 ids differ per purpose and per date', () => {
    expect(occurrenceTransactionId('r', '2025-01-01')).toBe(occurrenceTransactionId('r', '2025-01-01'));
    expect(occurrenceTransactionId('r', '2025-01-01')).not.toBe(occurrenceTransactionId('r', '2025-01-02'));
    expect(occurrenceTransactionId('r', '2025-01-01')).not.toBe(occurrenceId('r', '2025-01-01'));
    expect(occurrenceTransactionId('r', '2025-01-01')).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab]/);
  });
  it('projectUpcoming merges rules sorted and bounds to 400', () => {
    const a = { ...s('weekly', '2025-01-01'), id: 'a' };
    const b = { ...s('monthly', '2025-01-08'), id: 'b' };
    expect(projectUpcoming([a, b], '2025-01-01', '2025-01-15').map((x) => `${x.dueOn}:${x.ruleId}`))
      .toEqual(['2025-01-01:a', '2025-01-08:a', '2025-01-08:b', '2025-01-15:a']);
    expect(projectUpcoming([{ ...s('daily', '2020-01-01'), id: 'd' }], '2020-01-01', '2030-01-01')).toHaveLength(MAX_UPCOMING);
  });
});
