/**
 * Pure recurrence math (ADR-016). Dates are local calendar dates as `YYYY-MM-DD` strings; all arithmetic is
 * done on (year, month, day) / epoch-day integers, never through local-time Date offsets.
 * Monthly/yearly dates are anchored to the ORIGINAL start day and clamped to month end per occurrence, so
 * Jan 31 -> Feb 28 -> Mar 31 (no drift).
 */
import { isValidDate } from './dates';
import { uuidv5 } from './ids';

export type RecurrenceFrequency = 'daily' | 'weekly' | 'monthly' | 'yearly';

export interface Schedule {
  frequency: RecurrenceFrequency;
  interval: number;
  startOn: string;
  endOn: string | null;
}

/** Upper bound for `upcoming` results. */
export const MAX_UPCOMING = 400;

const isLeap = (y: number) => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
export const daysInMonth = (y: number, m: number): number =>
  m === 2 ? (isLeap(y) ? 29 : 28) : [4, 6, 9, 11].includes(m) ? 30 : 31;

/** Days since 1970-01-01 (proleptic Gregorian), integer math only. */
function toEpochDay(y: number, m: number, d: number): number {
  const yy = m <= 2 ? y - 1 : y;
  const era = Math.floor(yy / 400);
  const yoe = yy - era * 400;
  const doy = Math.floor((153 * (m + (m > 2 ? -3 : 9)) + 2) / 5) + d - 1;
  const doe = yoe * 365 + Math.floor(yoe / 4) - Math.floor(yoe / 100) + doy;
  return era * 146097 + doe - 719468;
}
function fromEpochDay(z0: number): [number, number, number] {
  const z = z0 + 719468;
  const era = Math.floor(z / 146097);
  const doe = z - era * 146097;
  const yoe = Math.floor((doe - Math.floor(doe / 1460) + Math.floor(doe / 36524) - Math.floor(doe / 146096)) / 365);
  const doy = doe - (365 * yoe + Math.floor(yoe / 4) - Math.floor(yoe / 100));
  const mp = Math.floor((5 * doy + 2) / 153);
  const d = doy - Math.floor((153 * mp + 2) / 5) + 1;
  const m = mp < 10 ? mp + 3 : mp - 9;
  return [yoe + era * 400 + (m <= 2 ? 1 : 0), m, d];
}
const parse = (s: string): [number, number, number] => [Number(s.slice(0, 4)), Number(s.slice(5, 7)), Number(s.slice(8, 10))];
const fmt = (y: number, m: number, d: number) =>
  `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
const dayNumber = (s: string) => { const [y, m, d] = parse(s); return toEpochDay(y, m, d); };

/** Adds calendar days to a date string. */
export function addDays(iso: string, days: number): string {
  const [y, m, d] = fromEpochDay(dayNumber(iso) + days);
  return fmt(y, m, d);
}

/** The n-th (0-based) due date of a schedule, ignoring end_on. */
export function nthDueDate(s: Pick<Schedule, 'frequency' | 'interval' | 'startOn'>, n: number): string {
  const [y, m, d] = parse(s.startOn);
  if (s.frequency === 'daily') return addDays(s.startOn, n * s.interval);
  if (s.frequency === 'weekly') return addDays(s.startOn, n * s.interval * 7);
  const months = n * s.interval * (s.frequency === 'yearly' ? 12 : 1);
  const idx = y * 12 + (m - 1) + months;
  const ny = Math.floor(idx / 12);
  const nm = (idx % 12) + 1;
  return fmt(ny, nm, Math.min(d, daysInMonth(ny, nm)));
}

/** Validates the schedule part of a rule; returns an error message or null. */
export function validateSchedule(s: Schedule): string | null {
  if (!['daily', 'weekly', 'monthly', 'yearly'].includes(s.frequency)) return `Invalid frequency: ${String(s.frequency)}`;
  if (!Number.isSafeInteger(s.interval) || s.interval < 1 || s.interval > 1000) return 'Interval must be an integer between 1 and 1000';
  if (!isValidDate(s.startOn)) return 'Start date must be a valid YYYY-MM-DD';
  if (s.endOn !== null) {
    if (!isValidDate(s.endOn)) return 'End date must be a valid YYYY-MM-DD';
    if (s.endOn < s.startOn) return 'End date must not be before the start date';
  }
  return null;
}

/**
 * Due dates d with from <= d <= to (inclusive) and d <= endOn, ascending, at most `limit` of them.
 * Skips ahead arithmetically, so a far-past `from` does not iterate from the start.
 */
export function dueDatesBetween(s: Schedule, from: string, to: string, limit = MAX_UPCOMING): string[] {
  const out: string[] = [];
  if (limit < 1 || validateSchedule(s) !== null || !isValidDate(from) || !isValidDate(to)) return out;
  const last = s.endOn !== null && s.endOn < to ? s.endOn : to;
  const lo = from < s.startOn ? s.startOn : from;
  if (lo > last) return out;
  let n = 0;
  if (s.frequency === 'daily' || s.frequency === 'weekly') {
    const step = s.interval * (s.frequency === 'weekly' ? 7 : 1);
    n = Math.max(0, Math.ceil((dayNumber(lo) - dayNumber(s.startOn)) / step));
  } else {
    const [sy, sm] = parse(s.startOn);
    const [ly, lm] = parse(lo);
    const step = s.interval * (s.frequency === 'yearly' ? 12 : 1);
    n = Math.max(0, Math.floor(((ly - sy) * 12 + (lm - sm)) / step) - 1);
  }
  for (; ; n++) {
    const due = nthDueDate(s, n);
    if (due > last) break;
    if (due >= lo) {
      out.push(due);
      if (out.length >= limit) break;
    }
  }
  return out;
}

/** True when `date` is one of the schedule's due dates. */
export function isDueDate(s: Schedule, date: string): boolean {
  return dueDatesBetween(s, date, date, 1).length === 1;
}

/** Deterministic ids so two devices converge on the same rows (ADR-016). */
export const occurrenceId = (ruleId: string, dueOn: string): string => uuidv5(`recurring_occurrence:${ruleId}:${dueOn}`);
export const occurrenceTransactionId = (ruleId: string, dueOn: string): string => uuidv5(`recurring_tx:${ruleId}:${dueOn}`);

/** Pure UI projection: due dates of the given rules in [fromIso, toIso], merged by date, at most MAX_UPCOMING. */
export function projectUpcoming<R extends Schedule & { id: string }>(
  rules: readonly R[], fromIso: string, toIso: string,
): { ruleId: string; dueOn: string; rule: R }[] {
  const all: { ruleId: string; dueOn: string; rule: R }[] = [];
  for (const rule of rules) {
    for (const dueOn of dueDatesBetween(rule, fromIso, toIso, MAX_UPCOMING)) all.push({ ruleId: rule.id, dueOn, rule });
  }
  all.sort((a, b) => (a.dueOn < b.dueOn ? -1 : a.dueOn > b.dueOn ? 1 : a.ruleId < b.ruleId ? -1 : a.ruleId > b.ruleId ? 1 : 0));
  return all.slice(0, MAX_UPCOMING);
}
