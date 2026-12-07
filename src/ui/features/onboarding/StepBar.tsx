import React from 'react';
import { View } from 'react-native';
import { colors } from '../../theme';
import { palette } from '../../components';

export const ONBOARDING_STEPS = 5;

/** Progress is also exposed as text for screen readers, so it never relies on colour alone. */
export function StepBar({ step }: { step: number }) {
  return (
    <View accessible accessibilityRole="progressbar" accessibilityLabel={`Step ${step} of ${ONBOARDING_STEPS}`} style={{ flex: 1, flexDirection: 'row', gap: 6 }}>
      {Array.from({ length: ONBOARDING_STEPS }, (_, i) => (
        <View key={i} style={{ flex: 1, height: 4, borderRadius: 2, backgroundColor: i < step ? colors.primary : palette.chipBg }} />
      ))}
    </View>
  );
}
