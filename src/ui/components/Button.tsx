import React from 'react';
import { ActivityIndicator, Pressable, View, type StyleProp, type ViewStyle } from 'react-native';
import { colors, radius } from '../theme';
import { AppText } from './AppText';
import { palette } from './palette';

export type ButtonVariant = 'primary' | 'secondary' | 'accent' | 'danger' | 'ghost';

export interface ButtonProps {
  label: string;
  onPress: () => void;
  variant?: ButtonVariant;
  disabled?: boolean;
  loading?: boolean;
  /** Optional leading element (e.g. an Icon). Decorative. */
  leading?: React.ReactNode;
  accessibilityLabel?: string;
  accessibilityHint?: string;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

const heights: Record<ButtonVariant, number> = { primary: 54, accent: 54, danger: 54, secondary: 50, ghost: 44 };

export function Button({ label, onPress, variant = 'primary', disabled, loading, leading, accessibilityLabel, accessibilityHint, style, testID }: ButtonProps) {
  const inactive = !!disabled || !!loading;
  const bg =
    variant === 'primary' ? colors.primary
    : variant === 'accent' ? palette.accent
    : variant === 'danger' ? colors.danger
    : variant === 'secondary' ? '#FFFFFF'
    : 'transparent';
  const fg: 'onDark' | 'ink' | 'primary' = variant === 'primary' || variant === 'danger' ? 'onDark' : variant === 'ghost' ? 'primary' : 'ink';
  return (
    <Pressable
      testID={testID}
      onPress={onPress}
      disabled={inactive}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ disabled: inactive, busy: !!loading }}
      style={({ pressed }) => [
        {
          minHeight: heights[variant],
          borderRadius: radius.md,
          backgroundColor: bg,
          borderWidth: variant === 'secondary' ? 1 : 0,
          borderColor: palette.fieldBorder,
          paddingHorizontal: 16,
          alignItems: 'center',
          justifyContent: 'center',
          opacity: inactive && !loading ? 0.45 : pressed ? 0.85 : 1,
        },
        style,
      ]}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        {loading ? <ActivityIndicator color={fg === 'onDark' ? '#FFFFFF' : colors.ink} /> : leading}
        <AppText variant="button" tone={fg}>{label}</AppText>
      </View>
    </Pressable>
  );
}
