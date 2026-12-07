import React from 'react';
import { ActivityIndicator, Pressable, View, type StyleProp, type ViewStyle } from 'react-native';
import { radius, useTheme } from '../theme';
import { AppText, type AppTextProps } from './AppText';

export type ButtonVariant = 'primary' | 'secondary' | 'accent' | 'danger' | 'dangerQuiet' | 'ghost';
// 'dangerQuiet' = outlined destructive action (danger colour + clear label, but visually quieter than the filled 'danger').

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

const heights: Record<ButtonVariant, number> = { primary: 54, accent: 54, danger: 54, dangerQuiet: 50, secondary: 50, ghost: 44 };

export function Button({ label, onPress, variant = 'primary', disabled, loading, leading, accessibilityLabel, accessibilityHint, style, testID }: ButtonProps) {
  const { colors } = useTheme();
  const inactive = !!disabled || !!loading;
  const bg =
    variant === 'primary' ? colors.primary
    : variant === 'accent' ? colors.accent
    : variant === 'danger' ? colors.danger
    : variant === 'secondary' || variant === 'dangerQuiet' ? colors.surface
    : 'transparent';
  const fg: NonNullable<AppTextProps['tone']> =
    variant === 'primary' || variant === 'danger' ? 'onPrimary'
    : variant === 'accent' ? 'onAccent'
    : variant === 'ghost' ? 'primary'
    : variant === 'dangerQuiet' ? 'danger'
    : 'ink';
  const spinner = fg === 'onPrimary' ? colors.onPrimary : fg === 'onAccent' ? colors.onAccent : colors.ink;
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
          borderWidth: variant === 'secondary' || variant === 'dangerQuiet' ? 1 : 0,
          borderColor: variant === 'dangerQuiet' ? colors.danger : colors.fieldBorder,
          paddingHorizontal: 16,
          alignItems: 'center',
          justifyContent: 'center',
          opacity: inactive && !loading ? 0.45 : pressed ? 0.85 : 1,
        },
        style,
      ]}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, maxWidth: '100%' }}>
        {loading ? <ActivityIndicator color={spinner} /> : leading}
        {/* flexShrink + centre: long translations wrap inside the button instead of overflowing it. */}
        <AppText variant="button" tone={fg} align="center" style={{ flexShrink: 1 }}>{label}</AppText>
      </View>
    </Pressable>
  );
}
