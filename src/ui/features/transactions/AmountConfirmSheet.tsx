import React from 'react';
import { View } from 'react-native';
import { useT } from '../../../i18n/react';
import { BottomSheet, Btn, T } from '../shared/ui';
import type { AmountCandidateView } from './amountInput';

/**
 * Shown when typed text could mean different amounts (e.g. "1,234" may be 1.234 or 1234). The user must pick the
 * interpretation; the app never guesses (a wrong guess is a 1000x error).
 */
export function AmountConfirmSheet({
  visible, typedText, candidates, onPick, onCancel,
}: {
  visible: boolean; typedText: string; candidates: AmountCandidateView[];
  onPick: (minor: number) => void; onCancel: () => void;
}) {
  const t = useT();
  return (
    <BottomSheet visible={visible} title={t('transactions.confirm.title')} role="alertdialog" onClose={onCancel}>
      <View style={{ gap: 12 }}>
        <T>{t('transactions.confirm.body', { text: typedText })}</T>
        {candidates.map((c) => (
          <Btn
            key={c.minor} title={c.interpretedDisplay} kind="secondary" onPress={() => onPick(c.minor)}
            accessibilityLabel={t('transactions.confirm.use', { amount: c.interpretedDisplay })}
          />
        ))}
        <Btn title={t('transactions.confirm.change')} kind="ghost" onPress={onCancel} accessibilityLabel={t('transactions.confirm.changeA11y')} />
      </View>
    </BottomSheet>
  );
}
