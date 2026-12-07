import type { TransactionFilter, TransactionKind } from '../../../contracts/services';
import { isValidDate } from '../../../domain/dates';
import { t } from '../../../i18n';
import { monthEndOf, monthStartOf, shiftMonths, shortMonthYear } from '../shared/format';

export type RangeKey = 'this' | 'last' | 'all' | 'custom';

export interface ListFilters {
  range: RangeKey;
  customFrom: string;
  customTo: string;
  accountId: string | null;
  categoryId: string | null;
  kind: TransactionKind | 'all';
}

export const DEFAULT_FILTERS: ListFilters = {
  range: 'this', customFrom: '', customTo: '', accountId: null, categoryId: null, kind: 'all',
};

export function rangeBounds(f: ListFilters, today: string): { from?: string; to?: string } {
  const thisMonth = monthStartOf(today);
  switch (f.range) {
    case 'this': return { from: thisMonth, to: monthEndOf(thisMonth) };
    case 'last': {
      const last = shiftMonths(thisMonth, -1);
      return { from: last, to: monthEndOf(last) };
    }
    case 'custom':
      return {
        from: isValidDate(f.customFrom) ? f.customFrom : undefined,
        to: isValidDate(f.customTo) ? f.customTo : undefined,
      };
    default: return {};
  }
}

export function toServiceFilter(f: ListFilters, search: string, today: string): TransactionFilter {
  const out: TransactionFilter = { ...rangeBounds(f, today) };
  if (f.accountId) out.accountId = f.accountId;
  if (f.categoryId) out.categoryId = f.categoryId;
  if (f.kind !== 'all') out.kind = f.kind;
  const q = search.trim();
  if (q) out.search = q;
  return out;
}

export function rangeLabel(f: ListFilters, today: string): string {
  const thisMonth = monthStartOf(today);
  switch (f.range) {
    case 'this': return shortMonthYear(thisMonth);
    case 'last': return shortMonthYear(shiftMonths(thisMonth, -1));
    case 'custom': return f.customFrom || f.customTo ? t('transactions.range.customLabel', { from: f.customFrom || '…', to: f.customTo || '…' }) : t('transactions.range.customEmpty');
    default: return t('transactions.range.all');
  }
}

export function hasActiveFilters(f: ListFilters): boolean {
  return f.range !== 'this' || f.accountId !== null || f.categoryId !== null || f.kind !== 'all';
}

export function customRangeError(f: ListFilters): string | null {
  if (f.range !== 'custom') return null;
  if (f.customFrom && !isValidDate(f.customFrom)) return t('transactions.range.errStart');
  if (f.customTo && !isValidDate(f.customTo)) return t('transactions.range.errEnd');
  if (f.customFrom && f.customTo && f.customFrom > f.customTo) return t('transactions.range.errOrder');
  return null;
}
