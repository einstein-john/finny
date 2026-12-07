import React from 'react';
import { View, type StyleProp, type ViewStyle } from 'react-native';
import { radius } from '../theme';
import { palette } from './palette';

/** Soft grouped surface used for lists and info blocks. `flush` removes vertical padding for row lists. */
export function Card({ children, padded = false, style }: { children: React.ReactNode; padded?: boolean; style?: StyleProp<ViewStyle> }) {
  return (
    <View
      style={[
        { backgroundColor: palette.cardBg, borderRadius: radius.lg, paddingHorizontal: padded ? 14 : 16, paddingVertical: padded ? 14 : 4 },
        style,
      ]}
    >
      {children}
    </View>
  );
}

export function Divider() {
  return <View style={{ height: 1, backgroundColor: palette.divider }} />;
}
