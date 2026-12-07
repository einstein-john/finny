import type { RecurringRule } from '../../../contracts/services';
import type { TranslateFn } from '../../../i18n';

/** "Every month" / "Every 3 months". */
export function scheduleLabel(rule: Pick<RecurringRule, 'frequency' | 'interval'>, t: TranslateFn): string {
  const n = rule.interval;
  switch (rule.frequency) {
    case 'daily': return n === 1 ? t('recurring.schedule.daily') : t('recurring.schedule.dailyN', { count: n });
    case 'weekly': return n === 1 ? t('recurring.schedule.weekly') : t('recurring.schedule.weeklyN', { count: n });
    case 'monthly': return n === 1 ? t('recurring.schedule.monthly') : t('recurring.schedule.monthlyN', { count: n });
    default: return n === 1 ? t('recurring.schedule.yearly') : t('recurring.schedule.yearlyN', { count: n });
  }
}

export interface NameLookup {
  account: (id: string) => string;
  category: (id: string) => string | undefined;
}

/** Transfer: "From → To". Otherwise merchant, then note, then category, then the kind word. */
export function ruleTitle(rule: RecurringRule, names: NameLookup, t: TranslateFn): string {
  if (rule.kind === 'transfer') {
    return t('recurring.transfer.title', { from: names.account(rule.accountId), to: rule.toAccountId ? names.account(rule.toAccountId) : '' });
  }
  const category = rule.categoryId ? names.category(rule.categoryId) : undefined;
  return rule.merchant || rule.note || category || t(rule.kind === 'income' ? 'recurring.kind.income' : 'recurring.kind.expense');
}
