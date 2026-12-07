import React from 'react';
import { View } from 'react-native';
import type { Transaction } from '../../../contracts/services';
import { useT } from '../../../i18n/react';
import type { TranslateFn } from '../../../i18n';
import type { BaseData } from '../shared/base';
import { shortDate, signedMoney } from '../shared/format';
import { BottomSheet, Btn, Card, T } from '../shared/ui';

/** Design: DuplicateConfirm. Names the existing transaction; "Add anyway" resubmits with confirmedNotDuplicate. */
function titleOf(tx: Transaction, base: BaseData | undefined, t: TranslateFn): string {
  const account = t('shared.field.account');
  if (tx.kind === 'transfer') {
    return t('shared.transferPair', {
      from: base?.accountName(tx.accountId) ?? account,
      to: tx.toAccountId ? base?.accountName(tx.toAccountId) ?? account : account,
    });
  }
  return tx.merchant ?? tx.note ?? base?.categoryName(tx.categoryId) ?? t('transactions.detail.title');
}

export function DuplicateSheet({
  similar, base, busy, onAddAnyway, onCancel,
}: { similar: Transaction | null; base: BaseData | undefined; busy?: boolean; onAddAnyway: () => void; onCancel: () => void }) {
  const t = useT();
  return (
    <BottomSheet visible={!!similar} title={t('transactions.duplicate.title')} role="alertdialog" onClose={onCancel}>
      {similar ? (
        <View style={{ gap: 12 }}>
          <T>{t('transactions.duplicate.body')}</T>
          <Card
            style={{ gap: 2 }}
          >
            <View accessible accessibilityLabel={t('transactions.duplicate.existingA11y', {
                title: titleOf(similar, base, t),
                kind: similar.kind === 'transfer' ? t('shared.kind.transfer') : base?.categoryName(similar.categoryId) ?? '',
                date: shortDate(similar.occurredOn),
                amount: signedMoney(similar.kind, similar.amountMinor, similar.currency),
              })}
              style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
              <View style={{ flex: 1 }}>
                <T v="bodyMedium" numberOfLines={1}>{titleOf(similar, base, t)}</T>
                <T v="small">{t('shared.dotJoin', { first: similar.kind === 'transfer' ? t('shared.kind.transfer') : base?.categoryName(similar.categoryId) ?? t('shared.uncategorised'), second: shortDate(similar.occurredOn) })}</T>
              </View>
              <T v="amount">{signedMoney(similar.kind, similar.amountMinor, similar.currency)}</T>
            </View>
          </Card>
          <T v="small">{similar.kind === 'transfer' ? t('transactions.duplicate.sameTransfer') : t('transactions.duplicate.sameTx')}</T>
          <Btn title={t('transactions.duplicate.addAnyway')} busy={busy} onPress={onAddAnyway} />
          <Btn title={t('cancel')} kind="secondary" onPress={onCancel} />
        </View>
      ) : null}
    </BottomSheet>
  );
}
