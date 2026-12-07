import React from 'react';
import { View } from 'react-native';
import { useT } from '../../i18n/react';
import { useTheme } from '../theme';

/** Finny mark: green rounded square with three rising bars (design logo). */
export function FinnyLogo({ size = 36 }: { size?: number }) {
  const t = useT();
  const { colors } = useTheme();
  const u = size / 40;
  const bar = (h: number, left: number) => (
    <View key={left} style={{ position: 'absolute', start: left * u - 2 * u, bottom: 12 * u, width: 4 * u, height: h * u, borderRadius: 2 * u, backgroundColor: colors.onDark }} />
  );
  return (
    <View accessible accessibilityRole="image" accessibilityLabel={t('components.logo.label')} style={{ width: size, height: size, borderRadius: 10 * u, backgroundColor: colors.brandGreen }}>
      {bar(6, 12)}
      {bar(12, 20)}
      {bar(18, 28)}
    </View>
  );
}
