import { describe, it, expect } from '@jest/globals';
import { parseInterval, parseScheduleInput } from './recurringInput';

describe('parseInterval', () => {
  it('accepts whole numbers 1..1000 only', () => {
    expect(parseInterval(' 2 ')).toBe(2);
    expect(parseInterval('1000')).toBe(1000);
    for (const bad of ['0', '1001', '1.5', '-1', '', 'x']) expect(parseInterval(bad)).toBeNull();
  });
});

describe('parseScheduleInput', () => {
  it('parses a valid schedule with and without an end date', () => {
    expect(parseScheduleInput('1', '2026-12-01', '')).toEqual({ ok: true, value: { interval: 1, startOn: '2026-12-01', endOn: null } });
    expect(parseScheduleInput('3', '2026-12-01', '2027-01-01')).toEqual({ ok: true, value: { interval: 3, startOn: '2026-12-01', endOn: '2027-01-01' } });
  });
  it('reports each problem', () => {
    expect(parseScheduleInput('0', 'nope', '')).toEqual({ ok: false, errors: { interval: true, startDate: true } });
    expect(parseScheduleInput('1', '2026-12-01', '2026-11-30')).toEqual({ ok: false, errors: { endBeforeStart: true } });
    expect(parseScheduleInput('1', '2026-12-01', '12/31')).toEqual({ ok: false, errors: { endDate: true } });
  });
});
