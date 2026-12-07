import { exponentOf } from '../../../domain/currency';
import { formatMinor } from '../../../domain/money';
import { nextPeriodStart } from '../../../domain/dates';

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTHS_LONG = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

const pad = (n: number) => String(n).padStart(2, '0');

/** Today in the device's local calendar as YYYY-MM-DD. */
export function todayISO(now: Date = new Date()): string {
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

export function monthStartOf(iso: string): string {
  return `${iso.slice(0, 7)}-01`;
}

export function shiftDays(iso: string, days: number): string {
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return `${dt.getUTCFullYear()}-${pad(dt.getUTCMonth() + 1)}-${pad(dt.getUTCDate())}`;
}

export function shiftMonths(periodStart: string, months: number): string {
  const y = Number(periodStart.slice(0, 4));
  const m = Number(periodStart.slice(5, 7)) - 1 + months;
  const yy = y + Math.floor(m / 12);
  const mm = ((m % 12) + 12) % 12;
  return `${yy}-${pad(mm + 1)}-01`;
}

/** Last day (inclusive) of the month beginning at periodStart. */
export function monthEndOf(periodStart: string): string {
  return shiftDays(nextPeriodStart(periodStart), -1);
}

export function monthName(periodStart: string): string {
  return MONTHS_LONG[Number(periodStart.slice(5, 7)) - 1];
}

export function monthYearLabel(periodStart: string): string {
  return `${monthName(periodStart)} ${periodStart.slice(0, 4)}`;
}

export function shortMonthYear(periodStart: string): string {
  return `${MONTHS[Number(periodStart.slice(5, 7)) - 1]} ${periodStart.slice(0, 4)}`;
}

function weekdayOf(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number);
  return WEEKDAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
}

/** "Sat 14 Nov" */
export function shortDate(iso: string): string {
  return `${weekdayOf(iso)} ${Number(iso.slice(8, 10))} ${MONTHS[Number(iso.slice(5, 7)) - 1]}`;
}

/** "Sat 14 Nov 2026" */
export function longDate(iso: string): string {
  return `${shortDate(iso)} ${iso.slice(0, 4)}`;
}

/** Day-group header: "Today · Sun 15 Nov" or "Sat 14 Nov". */
export function dayHeader(iso: string, today: string): string {
  return iso === today ? `Today · ${shortDate(iso)}` : shortDate(iso);
}

/** Display-only money formatting; the amounts themselves stay integer minor units. */
export function money(minor: number, currency: string): string {
  return formatMinor(minor, currency);
}

/** Signed display for a transaction row: expense "−$6.50", income "+$3,200.00". */
export function signedMoney(kind: 'expense' | 'income', minor: number, currency: string): string {
  return `${kind === 'expense' ? '−' : '+'}${formatMinor(minor, currency)}`;
}

/** Whole-number percentage using integer maths only. Not clamped. */
export function percentOf(partMinor: number, wholeMinor: number): number {
  if (wholeMinor <= 0) return 0;
  return Math.round((partMinor * 100) / wholeMinor);
}

/** Minor units -> plain decimal text for an input field ("4820" USD -> "48.20"). Integer string maths only. */
export function minorToInput(minor: number, currency: string): string {
  const exp = exponentOf(currency);
  const digits = String(Math.abs(minor)).padStart(exp + 1, '0');
  return exp === 0 ? digits : `${digits.slice(0, -exp)}.${digits.slice(-exp)}`;
}
