/**
 * Date scanning for receipts. Dates are returned as YYYY-MM-DD and only when they are real calendar dates.
 * Day/month order for ambiguous numeric dates follows the locale: en-US is month first, other locales day first.
 */

import { foldLatin } from './fold';

export interface ResolvedDate {
  readonly iso: string;
  /** True when the numbers also read as a valid date the other way round and the locale picked one. */
  readonly ambiguous: boolean;
}

export interface DateScan {
  /** Input with every date span replaced by spaces, so lengths and offsets are unchanged. */
  readonly masked: string;
  readonly dates: ResolvedDate[];
}

type MonthTable = Readonly<Record<string, number>>;

const ISO_RE = /(?<!\d)(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?!\d)/g;
const NUMERIC_RE = /(?<!\d)(\d{1,2})[-/.](\d{1,2})[-/.](\d{4}|\d{2})(?!\d)/g;
const DAY_NAME_YEAR_RE = /(?<![A-Za-z\d])(\d{1,2})(?:st|nd|rd|th)?[ .-]+([A-Za-z]{3,10})\.?,?[ .-]+(\d{4}|\d{2})(?!\d)/g;
const NAME_DAY_YEAR_RE = /(?<![A-Za-z\d])([A-Za-z]{3,10})\.?[ .-]+(\d{1,2})(?:st|nd|rd|th)?,?[ .-]+(\d{4}|\d{2})(?!\d)/g;

const MIN_YEAR = 1990;
const MAX_YEAR = 2099;

function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

function daysInMonth(year: number, month: number): number {
  if (month === 2) return isLeapYear(year) ? 29 : 28;
  return [4, 6, 9, 11].includes(month) ? 30 : 31;
}

/** YYYY-MM-DD when the parts form a real date, otherwise null. */
function validIso(year: number, month: number, day: number): string | null {
  if (year < MIN_YEAR || year > MAX_YEAR) return null;
  if (month < 1 || month > 12) return null;
  if (day < 1 || day > daysInMonth(year, month)) return null;
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function normalizeYear(text: string): number {
  return text.length === 2 ? 2000 + Number(text) : Number(text);
}

function resolveNumeric(first: string, second: string, yearText: string, monthFirst: boolean): ResolvedDate | null {
  const year = normalizeYear(yearText);
  const asMonthFirst = validIso(year, Number(first), Number(second));
  const asDayFirst = validIso(year, Number(second), Number(first));
  if (asMonthFirst !== null && asDayFirst !== null) {
    if (asMonthFirst === asDayFirst) return { iso: asMonthFirst, ambiguous: false };
    return { iso: monthFirst ? asMonthFirst : asDayFirst, ambiguous: true };
  }
  const only = asMonthFirst ?? asDayFirst;
  return only === null ? null : { iso: only, ambiguous: false };
}

function monthNumber(name: string, months: MonthTable): number | null {
  const key = name.toLowerCase();
  return Object.prototype.hasOwnProperty.call(months, key) ? months[key] : null;
}

function unambiguous(iso: string | null): ResolvedDate | null {
  return iso === null ? null : { iso, ambiguous: false };
}

export function scanDates(line: string, locale: string, months: MonthTable): DateScan {
  const monthFirst = locale.replace('_', '-').toLowerCase().startsWith('en-us');
  const found: { offset: number; date: ResolvedDate }[] = [];
  // Accent folding keeps the length, so offsets still line up with the original text.
  let masked = foldLatin(line);

  // A valid date span is replaced by spaces so later sweeps and amount parsing cannot re-read it.
  // Spaces keep offsets stable. A pattern that is not a real date (e.g. "Total 38.35") is left untouched.
  const sweep = (
    re: RegExp,
    resolve: (a: string, b: string, c: string) => ResolvedDate | null,
  ): void => {
    masked = masked.replace(re, (whole: string, a: string, b: string, c: string, offset: number) => {
      const date = resolve(a, b, c);
      if (date === null) return whole;
      found.push({ offset, date });
      return ' '.repeat(whole.length);
    });
  };

  sweep(ISO_RE, (y, m, d) => unambiguous(validIso(Number(y), Number(m), Number(d))));
  sweep(NUMERIC_RE, (a, b, y) => resolveNumeric(a, b, y, monthFirst));
  sweep(DAY_NAME_YEAR_RE, (d, name, y) => {
    const month = monthNumber(name, months);
    return month === null ? null : unambiguous(validIso(normalizeYear(y), month, Number(d)));
  });
  sweep(NAME_DAY_YEAR_RE, (name, d, y) => {
    const month = monthNumber(name, months);
    return month === null ? null : unambiguous(validIso(normalizeYear(y), month, Number(d)));
  });

  return {
    masked,
    dates: found.sort((x, y) => x.offset - y.offset).map((entry) => entry.date),
  };
}
