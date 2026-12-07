import React from 'react';
import { View } from 'react-native';
import type { Transaction } from '../../../contracts/services';
import type { BaseData } from '../shared/base';
import { shortDate, signedMoney } from '../shared/format';
import { BottomSheet, Btn, Card, T } from '../shared/ui';

/** Design: DuplicateConfirm. Names the existing transaction; "Add anyway" resubmits with confirmedNotDuplicate. */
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
            <View accessible accessibilityLabel={`Existing transaction: ${similar.merchant ?? similar.note ?? 'Untitled'}, ${base?.categoryName(similar.categoryId) ?? ''}, ${shortDate(similar.occurredOn)}, ${signedMoney(similar.kind, similar.amountMinor, similar.currency)}`}
              style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
              <View style={{ flex: 1 }}>
                <T v="bodyMedium" numberOfLines={1}>{similar.merchant ?? similar.note ?? base?.categoryName(similar.categoryId) ?? 'Transaction'}</T>
                <T v="small">{`${base?.categoryName(similar.categoryId) ?? 'Uncategorised'} · ${shortDate(similar.occurredOn)}`}</T>
              </View>
              <T v="amount">{signedMoney(similar.kind, similar.amountMinor, similar.currency)}</T>
            </View>
          </Card>
          <T v="small">Same account, currency and amount within one day.</T>
          <Btn title={'Add anyway, it’s different'} busy={busy} onPress={onAddAnyway} />
          <Btn title="Cancel" kind="secondary" onPress={onCancel} />
        </View>
      ) : null}
    </BottomSheet>
  );
}
