import React from 'react';
import { View } from 'react-native';
import type { Transaction } from '../../../contracts/services';
import type { BaseData } from '../shared/base';
import { shortDate, signedMoney } from '../shared/format';
import { BottomSheet, Btn, Card, T } from '../shared/ui';

/** Design: DuplicateConfirm. Names the existing transaction; "Add anyway" resubmits with confirmedNotDuplicate. */
function titleOf(t: Transaction, base: BaseData | undefined): string {
  if (t.kind === 'transfer') return `${base?.accountName(t.accountId) ?? 'Account'} → ${t.toAccountId ? base?.accountName(t.toAccountId) ?? 'Account' : 'Account'}`;
  return t.merchant ?? t.note ?? base?.categoryName(t.categoryId) ?? 'Transaction';
}

export function DuplicateSheet({
  similar, base, busy, onAddAnyway, onCancel,
}: { similar: Transaction | null; base: BaseData | undefined; busy?: boolean; onAddAnyway: () => void; onCancel: () => void }) {
  return (
    <BottomSheet visible={!!similar} title="Looks like a duplicate" role="alertdialog" onClose={onCancel}>
      {similar ? (
        <View style={{ gap: 12 }}>
          <T>You already have a similar transaction. Is this a different one?</T>
          <Card
            style={{ gap: 2 }}
          >
            <View accessible accessibilityLabel={`Existing transaction: ${titleOf(similar, base)}, ${similar.kind === 'transfer' ? 'Transfer' : base?.categoryName(similar.categoryId) ?? ''}, ${shortDate(similar.occurredOn)}, ${signedMoney(similar.kind, similar.amountMinor, similar.currency)}`}
              style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
              <View style={{ flex: 1 }}>
                <T v="bodyMedium" numberOfLines={1}>{titleOf(similar, base)}</T>
                <T v="small">{`${similar.kind === 'transfer' ? 'Transfer' : base?.categoryName(similar.categoryId) ?? 'Uncategorised'} · ${shortDate(similar.occurredOn)}`}</T>
              </View>
              <T v="amount">{signedMoney(similar.kind, similar.amountMinor, similar.currency)}</T>
            </View>
          </Card>
          <T v="small">{similar.kind === 'transfer' ? 'Same accounts and amount within one day.' : 'Same account, currency and amount within one day.'}</T>
          <Btn title={'Add anyway, it’s different'} busy={busy} onPress={onAddAnyway} />
          <Btn title="Cancel" kind="secondary" onPress={onCancel} />
        </View>
      ) : null}
    </BottomSheet>
  );
}
