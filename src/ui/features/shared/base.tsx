import React from 'react';
import { Pressable, View } from 'react-native';
import type { Account, Category, Transaction } from '../../../contracts/services';
import { colors, hit } from '../../theme';
import { useServices } from './deps';
import { money, signedMoney } from './format';
import { readReportingCurrency } from './rates';
import { useFocusData } from './refresh';
import { T, ui } from './ui';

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
      accountName: (id) => accountMap.get(id) ?? 'Unknown account',
      accountCurrency: (id) => currencyMap.get(id),
      categoryName: (id) => (id ? categoryMap.get(id) ?? 'Uncategorised' : 'Uncategorised'),
    };
  }, [services]);
}

/** One transaction row (design: 40px initial badge, merchant, "Category · Account", signed amount). */
export function TransactionRow({
  tx, base, onPress,
}: { tx: Transaction; base: BaseData; onPress: () => void }) {
  const isTransfer = tx.kind === 'transfer';
  const fromName = base.accountName(tx.accountId);
  const toName = tx.toAccountId ? base.accountName(tx.toAccountId) : 'Unknown account';
  const category = base.categoryName(tx.categoryId);
  const title = isTransfer ? `${fromName} → ${toName}` : tx.merchant || tx.note || category;
  const subtitle = isTransfer ? `Transfer${tx.note ? ` · ${tx.note}` : ''}` : `${category} · ${fromName}`; // i18n-pending
  const amount = signedMoney(tx.kind, tx.amountMinor, tx.currency);
  // Transfers between currencies show what arrives; foreign-currency items show what the account was charged.
  const destCurrency = tx.toAccountId ? base.accountCurrency(tx.toAccountId) : undefined;
  const secondary = isTransfer && tx.toAmountMinor !== null && destCurrency
    ? `→ ${money(tx.toAmountMinor, destCurrency)}`
    : !isTransfer && tx.accountAmountMinor !== null
      ? `${money(tx.accountAmountMinor, base.accountCurrency(tx.accountId) ?? tx.currency)} charged` // i18n-pending
      : null;
  const kindWord = isTransfer ? 'Transfer' : tx.kind === 'expense' ? 'Expense' : 'Income'; // i18n-pending
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${title}, ${subtitle}, ${kindWord} ${amount}${secondary ? `, ${secondary}` : ''}`}
      onPress={onPress}
      style={({ pressed }) => ({
        minHeight: 60, flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 6,
        backgroundColor: pressed ? ui.track : 'transparent',
      })}
    >
      <View accessible={false} style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: ui.tint, alignItems: 'center', justifyContent: 'center' }}>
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
