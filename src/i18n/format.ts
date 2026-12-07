/**
 * Pure formatting helpers. Pass the DEVICE locale tag (getDeviceLocaleTag()), not the UI locale:
 * ADR-017 keeps number and date formatting on the device locale even when the UI is English.
 */

export type DateStyle = 'short' | 'medium' | 'long';

const DATE_OPTIONS: Readonly<Record<DateStyle, Intl.DateTimeFormatOptions>> = {
  short: { year: '2-digit', month: 'numeric', day: 'numeric' },
  medium: { year: 'numeric', month: 'short', day: 'numeric' },
  long: { year: 'numeric', month: 'long', day: 'numeric' },
};

const DATE_ONLY = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Date-only strings become local midnight, so a negative UTC offset cannot shift the day. */
export function parseIsoDate(isoDate: string): Date {
  const match = DATE_ONLY.exec(isoDate);
  const date = match
    ? new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]))
    : new Date(isoDate);
  if (Number.isNaN(date.getTime())) {
    throw new RangeError(`Invalid ISO date: ${isoDate}`);
  }
  return date;
}

export function formatDate(isoDate: string, locale: string, style: DateStyle = 'medium'): string {
  return new Intl.DateTimeFormat(locale, DATE_OPTIONS[style]).format(parseIsoDate(isoDate));
}

export function formatNumber(value: number, locale: string, options?: Intl.NumberFormatOptions): string {
  return new Intl.NumberFormat(locale, options).format(value);
}
