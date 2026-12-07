import React from 'react';
import { Pressable, View } from 'react-native';
import type { Account, Category, Transaction } from '../../../contracts/services';
import { colors, hit } from '../../theme';
import { useServices } from './deps';
import { signedMoney } from './format';
import { useFocusData } from './refresh';
import { T, ui } from './ui';

export interface BaseData {
  accounts: Account[];
  categories: Category[];
  defaultAccount: Account | undefined;
  /** Display/entry currency: the default account's currency (multi-currency is out of MVP scope). */
  currency: string;
  accountName: (id: string) => string;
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
    const accountMap = new Map(accounts.map((a) => [a.id, a.name]));
    const categoryMap = new Map(categories.map((c) => [c.id, c.name]));
    return {
      accounts, categories, defaultAccount,
      currency: defaultAccount?.currency ?? 'USD',
      accountName: (id) => accountMap.get(id) ?? 'Unknown account',
      categoryName: (id) => (id ? categoryMap.get(id) ?? 'Uncategorised' : 'Uncategorised'),
    };
  }, [services]);
}

/** One transaction row (design: 40px initial badge, merchant, "Category · Account", signed amount). */
export function TransactionRow({
  tx, base, onPress,
}: { tx: Transaction; base: BaseData; onPress: () => void }) {
  const title = tx.merchant || tx.note || base.categoryName(tx.categoryId);
  const category = base.categoryName(tx.categoryId);
  const account = base.accountName(tx.accountId);
  const amount = signedMoney(tx.kind, tx.amountMinor, tx.currency);
  const kindWord = tx.kind === 'expense' ? 'Expense' : 'Income';
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${title}, ${category}, ${account}, ${kindWord} ${amount}`}
      onPress={onPress}
      style={({ pressed }) => ({
        minHeight: 60, flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 6,
        backgroundColor: pressed ? ui.track : 'transparent',
      })}
    >
      <View accessible={false} style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: ui.tint, alignItems: 'center', justifyContent: 'center' }}>
        <T v="bodyMedium" accessible={false}>{(category[0] ?? '?').toUpperCase()}</T>
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <T v="bodyMedium" numberOfLines={1}>{title}</T>
        <T v="small" numberOfLines={1}>{`${category} · ${account}`}</T>
      </View>
      <T v="amount" style={{ color: tx.kind === 'income' ? colors.primaryDark : colors.ink }}>{amount}</T>
    </Pressable>
  );
}

