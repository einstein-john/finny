import React from 'react';
import { View, type StyleProp, type ViewStyle } from 'react-native';
import { radius, useTheme } from '../theme';

/** Soft grouped surface used for lists and info blocks. `flush` removes vertical padding for row lists. */
export function Card({ children, padded = false, style }: { children: React.ReactNode; padded?: boolean; style?: StyleProp<ViewStyle> }) {
  const { colors } = useTheme();
  return (
    <View
      style={[
        { backgroundColor: colors.cardBg, borderRadius: radius.lg, paddingHorizontal: padded ? 14 : 16, paddingVertical: padded ? 14 : 4 },
        style,
      ]}
    >
      {children}
    </View>
  );
}

export function Divider() {
  const { colors } = useTheme();
  return <View style={{ height: 1, backgroundColor: colors.divider }} />;
}
