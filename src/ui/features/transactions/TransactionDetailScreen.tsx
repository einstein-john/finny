import React from 'react';
import { View } from 'react-native';
import { useRouter } from 'expo-router';
import type { TransactionSource } from '../../../contracts/services';
import { useBaseData } from '../shared/base';
import { useServices } from '../shared/deps';
import { longDate, money, signedMoney } from '../shared/format';
import { notifyDataChanged, setPendingUndo, useFocusData } from '../shared/refresh';
import { Btn, Card, EmptyState, ErrorNotice, Header, IconButton, Page, T } from '../shared/ui';
import { colors, fonts } from '../../theme';

const SOURCE_LABEL: Record<TransactionSource, string> = {
  manual: 'Added by hand',
  chat_keyword: 'Added in chat',
  chat_llm: 'Added in chat',
  receipt_ocr: 'From receipt scan',
  recurring: 'From a recurring rule',
};

export function TransactionDetailScreen({ id }: { id: string }) {
  const router = useRouter();
  const services = useServices();
  const baseQ = useBaseData();
  const txQ = useFocusData(() => services.transactions.get(id), [services, id]);
  const base = baseQ.data;
  const tx = txQ.data;

  const remove = () => {
    if (!tx) return;
    services.transactions.softDelete(tx.id);
    setPendingUndo({ id: tx.id, message: 'Transaction deleted' });
    notifyDataChanged();
    router.back();
  };

  if (txQ.error) return <Page><Header title="Transaction" onBack={() => router.back()} /><ErrorNotice message={txQ.error} onRetry={txQ.reload} /></Page>;
  if (!tx || !base) {
    return (
      <Page>
        <Header title="Transaction" onBack={() => router.back()} />
        {txQ.loading ? null : (
          <EmptyState title="Transaction not found" body="It may have been deleted.">
            <Btn title="Go back" kind="secondary" onPress={() => router.back()} />
          </EmptyState>
        )}
      </Page>
    );
  }

  const isTransfer = tx.kind === 'transfer';
  const kindWord = isTransfer ? 'Transfer' : tx.kind === 'income' ? 'Income' : 'Expense'; // i18n-pending
  const amountText = signedMoney(tx.kind, tx.amountMinor, tx.currency);
  const accountCurrency = base.accountCurrency(tx.accountId) ?? tx.currency;
  const destCurrency = tx.toAccountId ? base.accountCurrency(tx.toAccountId) : undefined;
  const heading = isTransfer
    ? `${base.accountName(tx.accountId)} → ${tx.toAccountId ? base.accountName(tx.toAccountId) : 'Unknown account'}`
    : tx.merchant || tx.note || base.categoryName(tx.categoryId);

  return (
    <Page scroll>
      <Header
        title={isTransfer ? 'Transfer' : 'Transaction'} onBack={() => router.back()}
        right={<IconButton label="Edit" glyph={'✎'} onPress={() => router.push(`/transaction/edit/${tx.id}`)} />}
      />
      <View style={{ paddingHorizontal: 20, gap: 16 }}>
        <Card style={{ alignItems: 'center', gap: 6 }}>
          <T v="h2" accessibilityRole="header">{heading}</T>
          <T
            style={{ fontSize: 36, fontFamily: fonts.display, color: tx.kind === 'income' ? colors.primaryDark : colors.ink }}
            accessibilityLabel={`${kindWord} ${amountText}`}
          >
            {amountText}
          </T>
          {tx.accountAmountMinor !== null ? (
            <T v="bodyMedium" accessibilityLabel={`Charged to account ${money(tx.accountAmountMinor, accountCurrency)}`}>
              {`${money(tx.accountAmountMinor, accountCurrency)} charged to account`}{/* i18n-pending */}
            </T>
          ) : null}
          {isTransfer && tx.toAmountMinor !== null && destCurrency ? (
            <T v="bodyMedium" accessibilityLabel={`Received ${money(tx.toAmountMinor, destCurrency)}`}>
              {`${money(tx.toAmountMinor, destCurrency)} received`}{/* i18n-pending */}
            </T>
          ) : null}
          {isTransfer ? null : <T v="bodyMedium">{base.categoryName(tx.categoryId)}</T>}
          <T v="small">{SOURCE_LABEL[tx.source]}</T>
        </Card>
        <View style={{ gap: 4 }}>
          <Detail label="Type" value={kindWord} />
          <Detail label={isTransfer ? 'From account' : 'Account'} value={base.accountName(tx.accountId)} />
          {isTransfer ? <Detail label="To account" value={tx.toAccountId ? base.accountName(tx.toAccountId) : 'Unknown account'} /> : null}
          <Detail label="Date" value={longDate(tx.occurredOn)} />
          <Detail label="Currency" value={tx.currency} />
          {tx.note ? <Detail label="Note" value={tx.note} /> : null}
        </View>
        <Btn title="Delete" kind="danger" onPress={remove} />
      </View>
    </Page>
  );
}

function Detail({ label, value }: { label: string; value: string }) {
  return (
    <View accessible accessibilityLabel={`${label}: ${value}`} style={{ flexDirection: 'row', justifyContent: 'space-between', minHeight: 44, alignItems: 'center', gap: 16 }}>
      <T v="small">{label}</T>
      <T v="bodyMedium" style={{ flexShrink: 1, textAlign: 'right' }}>{value}</T>
    </View>
  );
}
