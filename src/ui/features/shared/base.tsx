import React from 'react';
import { Pressable, View } from 'react-native';
import type { Account, Category, Transaction } from '../../../contracts/services';
import { useT } from '../../../i18n/react';
import { hit, useTheme } from '../../theme';
import { useServices } from './deps';
import { money, signedMoney } from './format';
import { readReportingCurrency } from './rates';
import { useFocusData } from './refresh';
import { T } from './ui';

export interface BaseData {
  accounts: Account[];
  categories: Category[];
  defaultAccount: Account | undefined;
  /** Default account's currency: default entry currency and the fallback reporting currency. */
  currency: string;
  /** Reporting currency for converted totals (app_settings `reporting_currency`, default = `currency`). */
  reportingCurrency: string;
  accountName: (id: string) => string;
  /** Currency of any account, archived included (undefined for an unknown id). */
  accountCurrency: (id: string) => string | undefined;
  categoryName: (id: string | null) => string;
}

/** Accounts + categories, refreshed on focus. Shared by every money screen. */
export function useBaseData() {
  const services = useServices();
  const t = useT();
  return useFocusData<BaseData>(() => {
    const accounts = services.accounts.list();
    const categories = services.categories.list();
    const preferred = services.settings.get<string>('defaultAccountId');
    const defaultAccount = accounts.find((a) => a.id === preferred) ?? accounts[0];
    // Names and currencies also resolve for archived accounts, so old transactions never show "Unknown account".
    const everyAccount = services.accounts.list({ includeArchived: true });
    const accountMap = new Map(everyAccount.map((a) => [a.id, a.name]));
    const currencyMap = new Map(everyAccount.map((a) => [a.id, a.currency]));
    const currency = defaultAccount?.currency ?? 'USD';
    const categoryMap = new Map(categories.map((c) => [c.id, c.name]));
    return {
      accounts, categories, defaultAccount,
      currency,
      reportingCurrency: readReportingCurrency(services, currency),
      accountName: (id) => accountMap.get(id) ?? t('shared.unknownAccount'),
      accountCurrency: (id) => currencyMap.get(id),
      categoryName: (id) => (id ? categoryMap.get(id) ?? t('shared.uncategorised') : t('shared.uncategorised')),
    };
  }, [services, t]);
}

/** One transaction row (design: 40px initial badge, merchant, "Category · Account", signed amount). */
export function TransactionRow({
  tx, base, onPress,
}: { tx: Transaction; base: BaseData; onPress: () => void }) {
  const { colors } = useTheme();
  const t = useT();
  const isTransfer = tx.kind === 'transfer';
  const fromName = base.accountName(tx.accountId);
  const toName = tx.toAccountId ? base.accountName(tx.toAccountId) : t('shared.unknownAccount');
  const category = base.categoryName(tx.categoryId);
  const title = isTransfer ? t('shared.transferPair', { from: fromName, to: toName }) : tx.merchant || tx.note || category;
  const subtitle = isTransfer
    ? (tx.note ? t('shared.row.transferNote', { note: tx.note }) : t('shared.kind.transfer'))
    : t('shared.dotJoin', { first: category, second: fromName });
  const amount = signedMoney(tx.kind, tx.amountMinor, tx.currency);
  // Transfers between currencies show what arrives; foreign-currency items show what the account was charged.
  const destCurrency = tx.toAccountId ? base.accountCurrency(tx.toAccountId) : undefined;
  const secondary = isTransfer && tx.toAmountMinor !== null && destCurrency
    ? `→ ${money(tx.toAmountMinor, destCurrency)}`
    : !isTransfer && tx.accountAmountMinor !== null
      ? t('shared.row.charged', { amount: money(tx.accountAmountMinor, base.accountCurrency(tx.accountId) ?? tx.currency) })
      : null;
  const kindWord = isTransfer ? t('shared.kind.transfer') : tx.kind === 'expense' ? t('shared.kind.expense') : t('shared.kind.income');
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={secondary
        ? t('shared.row.a11ySecondary', { title, subtitle, kind: kindWord, amount, secondary })
        : t('shared.row.a11y', { title, subtitle, kind: kindWord, amount })}
      onPress={onPress}
      style={({ pressed }) => ({
        minHeight: 60, flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 6,
        backgroundColor: pressed ? colors.chipBg : 'transparent',
      })}
    >
      <View accessible={false} style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: colors.tintStrong, alignItems: 'center', justifyContent: 'center' }}>
        <T v="bodyMedium" accessible={false}>{isTransfer ? '⇄' : (category[0] ?? '?').toUpperCase()}</T>
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <T v="bodyMedium" numberOfLines={1}>{title}</T>
        <T v="small" numberOfLines={1}>{subtitle}</T>
      </View>
      <View style={{ alignItems: 'flex-end' }}>
        <T v="amount" style={{ color: tx.kind === 'income' ? colors.primaryDark : colors.ink }}>{amount}</T>
        {secondary ? <T v="small" style={{ fontSize: 12 }}>{secondary}</T> : null}
      </View>
    </Pressable>
  );
}
