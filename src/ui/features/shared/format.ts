import type { RatesStatus } from '../../../contracts/rates';
import type { TransactionKind } from '../../../contracts/services';
import { exponentOf } from '../../../domain/currency';
import { formatMoneyForLocale, getLocaleSeparators } from '../../../domain/money';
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

/** Device locale tag for number formatting and parsing (src/i18n is not wired into the UI yet). */
export function uiLocale(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().locale || 'en-US';
  } catch {
    return 'en-US';
  }
}

/** Display-only money formatting; the amounts themselves stay integer minor units. */
export function money(minor: number, currency: string, locale: string = uiLocale()): string {
  return formatMoneyForLocale(minor, currency, locale);
}

/** Money with the ISO code, for places where two currencies appear together ("1,234.56 USD"). */
export function moneyWithCode(minor: number, currency: string, locale: string = uiLocale()): string {
  return formatMoneyForLocale(minor, currency, locale, { display: 'code' });
}

/** Signed display for a transaction row: expense "−$6.50", income "+$3,200.00". Transfers carry no sign. */
export function signedMoney(kind: TransactionKind, minor: number, currency: string, locale: string = uiLocale()): string {
  const text = formatMoneyForLocale(minor, currency, locale);
  if (kind === 'transfer') return text;
  return `${kind === 'expense' ? '−' : '+'}${text}`;
}

/** Short, human label for the rates status shown on summary screens. */
export function ratesLabel(status: RatesStatus, oldestRateDate: string | null): string {
  switch (status) {
    case 'fresh': return 'Rates up to date'; // i18n-pending
    case 'last_known': return oldestRateDate ? `Last known rates · ${shortDate(oldestRateDate)}` : 'Last known rates'; // i18n-pending
    case 'old': return oldestRateDate ? `Old rates · ${shortDate(oldestRateDate)}` : 'Old rates'; // i18n-pending
    case 'manual': return 'Manual rate used'; // i18n-pending
    default: return 'No rate available'; // i18n-pending
  }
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

/**
 * Minor units -> editable text in the locale's decimal separator, no grouping ("4820" USD, tr -> "48,20").
 * Used to prefill amount fields so the text round-trips through parseAmountForLocale unambiguously.
 */
export function minorToLocaleInput(minor: number, currency: string, locale: string = uiLocale()): string {
  const plain = minorToInput(minor, currency);
  return plain.replace('.', getLocaleSeparators(locale).decimal);
}

/** Converts a canonical plain decimal ("12.50", as built by minorToInput) into the locale's decimal separator. */
export function plainToLocaleInput(plain: string, locale: string = uiLocale()): string {
  return plain.replace('.', getLocaleSeparators(locale).decimal);
}
