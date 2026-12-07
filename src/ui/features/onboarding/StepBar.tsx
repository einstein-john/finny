import React from 'react';
import { View } from 'react-native';
import { useTheme } from '../../theme';
import {  } from '../../components';
import { useT } from '../../../i18n/react';

export const ONBOARDING_STEPS = 5;

/** Progress is also exposed as text for screen readers, so it never relies on colour alone. */
export function StepBar({ step }: { step: number }) {
  const { colors } = useTheme();
  const t = useT();
  return (
    <View accessible accessibilityRole="progressbar" accessibilityLabel={t('onboarding.step.a11y', { step, total: ONBOARDING_STEPS })} style={{ flex: 1, flexDirection: 'row', gap: 6 }}>
      {Array.from({ length: ONBOARDING_STEPS }, (_, i) => (
        <View key={i} style={{ flex: 1, height: 4, borderRadius: 2, backgroundColor: i < step ? colors.primary : colors.chipBg }} />
      ))}
    </View>
  );
}
