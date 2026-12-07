import React from 'react';
import { View } from 'react-native';
import { useRouter } from 'expo-router';
import type { TransactionSource } from '../../../contracts/services';
import { useT } from '../../../i18n/react';
import type { MessageKey } from '../../../i18n';
import { useBaseData } from '../shared/base';
import { useServices } from '../shared/deps';
import { longDate, money, signedMoney } from '../shared/format';
import { notifyDataChanged, setPendingUndo, useFocusData } from '../shared/refresh';
import { Btn, Card, EmptyState, ErrorNotice, Header, IconButton, Page, T } from '../shared/ui';
import { fonts, useTheme } from '../../theme';

const SOURCE_LABEL: Record<TransactionSource, MessageKey> = {
  manual: 'transactions.source.manual',
  chat_keyword: 'transactions.source.chat',
  chat_llm: 'transactions.source.chat',
  receipt_ocr: 'transactions.source.receipt',
  recurring: 'transactions.source.recurring',
};

export function TransactionDetailScreen({ id }: { id: string }) {
  const { colors } = useTheme();
  const router = useRouter();
  const t = useT();
  const services = useServices();
  const baseQ = useBaseData();
  const txQ = useFocusData(() => services.transactions.get(id), [services, id]);
  const base = baseQ.data;
  const tx = txQ.data;

  const remove = () => {
    if (!tx) return;
    services.transactions.softDelete(tx.id);
    setPendingUndo({ id: tx.id, message: t('transactions.detail.deleted') });
    notifyDataChanged();
    router.back();
  };

  if (txQ.error) return <Page><Header title={t('transactions.detail.title')} onBack={() => router.back()} /><ErrorNotice message={txQ.error} onRetry={txQ.reload} /></Page>;
  if (!tx || !base) {
    return (
      <Page>
        <Header title={t('transactions.detail.title')} onBack={() => router.back()} />
        {txQ.loading ? null : (
          <EmptyState title={t('transactions.detail.notFound.title')} body={t('transactions.detail.notFound.body')}>
            <Btn title={t('transactions.detail.goBack')} kind="secondary" onPress={() => router.back()} />
          </EmptyState>
        )}
      </Page>
    );
  }

  const isTransfer = tx.kind === 'transfer';
  const kindWord = isTransfer ? t('shared.kind.transfer') : tx.kind === 'income' ? t('shared.kind.income') : t('shared.kind.expense');
  const amountText = signedMoney(tx.kind, tx.amountMinor, tx.currency);
  const accountCurrency = base.accountCurrency(tx.accountId) ?? tx.currency;
  const destCurrency = tx.toAccountId ? base.accountCurrency(tx.toAccountId) : undefined;
  const heading = isTransfer
    ? t('shared.transferPair', { from: base.accountName(tx.accountId), to: tx.toAccountId ? base.accountName(tx.toAccountId) : t('shared.unknownAccount') })
    : tx.merchant || tx.note || base.categoryName(tx.categoryId);

  return (
    <Page scroll>
      <Header
        title={isTransfer ? t('shared.kind.transfer') : t('transactions.detail.title')} onBack={() => router.back()}
        right={<IconButton label={t('transactions.detail.edit')} glyph={'✎'} onPress={() => router.push(`/transaction/edit/${tx.id}`)} />}
      />
      <View style={{ paddingHorizontal: 20, gap: 16 }}>
        <Card style={{ alignItems: 'center', gap: 6 }}>
          <T v="h2" accessibilityRole="header">{heading}</T>
          <T
            style={{ fontSize: 36, fontFamily: fonts.display, color: tx.kind === 'income' ? colors.primaryDark : colors.ink }}
            accessibilityLabel={t('shared.kindAmount', { kind: kindWord, amount: amountText })}
          >
            {amountText}
          </T>
          {tx.accountAmountMinor !== null ? (
            <T v="bodyMedium" accessibilityLabel={t('transactions.detail.chargedA11y', { amount: money(tx.accountAmountMinor, accountCurrency) })}>
              {t('transactions.detail.charged', { amount: money(tx.accountAmountMinor, accountCurrency) })}
            </T>
          ) : null}
          {isTransfer && tx.toAmountMinor !== null && destCurrency ? (
            <T v="bodyMedium" accessibilityLabel={t('transactions.detail.receivedA11y', { amount: money(tx.toAmountMinor, destCurrency) })}>
              {t('transactions.detail.received', { amount: money(tx.toAmountMinor, destCurrency) })}
            </T>
          ) : null}
          {isTransfer ? null : <T v="bodyMedium">{base.categoryName(tx.categoryId)}</T>}
          <T v="small">{t(SOURCE_LABEL[tx.source])}</T>
        </Card>
        <View style={{ gap: 4 }}>
          <Detail label={t('shared.field.type')} value={kindWord} />
          <Detail label={isTransfer ? t('transactions.detail.fromAccount') : t('shared.field.account')} value={base.accountName(tx.accountId)} />
          {isTransfer ? <Detail label={t('transactions.detail.toAccount')} value={tx.toAccountId ? base.accountName(tx.toAccountId) : t('shared.unknownAccount')} /> : null}
          <Detail label={t('shared.field.date')} value={longDate(tx.occurredOn)} />
          <Detail label={t('shared.field.currency')} value={tx.currency} />
          {tx.note ? <Detail label={t('shared.field.note')} value={tx.note} /> : null}
        </View>
        <Btn title={t('delete')} kind="danger" onPress={remove} />
      </View>
    </Page>
  );
}

function Detail({ label, value }: { label: string; value: string }) {
  const t = useT();
  return (
    <View accessible accessibilityLabel={t('shared.labelValue', { label, value })} style={{ flexDirection: 'row', justifyContent: 'space-between', minHeight: 44, alignItems: 'center', gap: 16 }}>
      <T v="small">{label}</T>
      <T v="bodyMedium" style={{ flexShrink: 1, textAlign: 'right' }}>{value}</T>
    </View>
  );
}
