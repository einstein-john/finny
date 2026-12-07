import { isValidDate } from '../../../domain/dates';

export type ScheduleInputError = 'interval' | 'startDate' | 'endDate' | 'endBeforeStart';

export interface ScheduleInput {
  interval: number;
  startOn: string;
  endOn: string | null;
}

/** Whole number 1..1000 (the service's own bounds), digits only. */
export function parseInterval(text: string): number | null {
  const trimmed = text.trim();
  if (!/^\d{1,4}$/.test(trimmed)) return null;
  const n = Number(trimmed);
  return n >= 1 && n <= 1000 ? n : null;
}

/** Validates the text fields of the schedule. An empty end date means "repeat until stopped". */
export function parseScheduleInput(
  intervalText: string, startText: string, endText: string,
): { ok: true; value: ScheduleInput } | { ok: false; errors: Partial<Record<ScheduleInputError, true>> } {
  const errors: Partial<Record<ScheduleInputError, true>> = {};
  const interval = parseInterval(intervalText);
  if (interval === null) errors.interval = true;
  const startOn = startText.trim();
  if (!isValidDate(startOn)) errors.startDate = true;
  const endRaw = endText.trim();
  let endOn: string | null = null;
  if (endRaw !== '') {
    if (!isValidDate(endRaw)) errors.endDate = true;
    else if (isValidDate(startOn) && endRaw < startOn) errors.endBeforeStart = true;
    else endOn = endRaw;
  }
  if (Object.keys(errors).length > 0 || interval === null) return { ok: false, errors };
  return { ok: true, value: { interval, startOn, endOn } };
}
