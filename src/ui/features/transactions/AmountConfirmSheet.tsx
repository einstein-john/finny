import React from 'react';
import { View } from 'react-native';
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
  return (
    <BottomSheet visible={visible} title="Confirm the amount" role="alertdialog" onClose={onCancel}> {/* i18n-pending */}
      <View style={{ gap: 12 }}>
        <T>{`“${typedText}” can be read more than one way. Which amount do you mean?`}</T>{/* i18n-pending */}
        {candidates.map((c) => (
          <Btn
            key={c.minor} title={c.interpretedDisplay} kind="secondary" onPress={() => onPick(c.minor)}
            accessibilityLabel={`Use ${c.interpretedDisplay}`} // i18n-pending
          />
        ))}
        <Btn title="Change what I typed" kind="ghost" onPress={onCancel} accessibilityLabel="Go back and edit the amount" />{/* i18n-pending */}
      </View>
    </BottomSheet>
  );
}
