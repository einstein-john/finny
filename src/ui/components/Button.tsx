import React from 'react';
import { ActivityIndicator, Pressable, View, type StyleProp, type ViewStyle } from 'react-native';
import { colors, radius } from '../theme';
import { AppText } from './AppText';
import { palette } from './palette';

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
  const inactive = !!disabled || !!loading;
  const bg =
    variant === 'primary' ? colors.primary
    : variant === 'accent' ? palette.accent
    : variant === 'danger' ? colors.danger
    : variant === 'secondary' || variant === 'dangerQuiet' ? '#FFFFFF'
    : 'transparent';
  const fg: 'onDark' | 'ink' | 'primary' | 'danger' = variant === 'primary' || variant === 'danger' ? 'onDark' : variant === 'ghost' ? 'primary' : variant === 'dangerQuiet' ? 'danger' : 'ink';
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
          borderColor: variant === 'dangerQuiet' ? colors.danger : palette.fieldBorder,
          paddingHorizontal: 16,
          alignItems: 'center',
          justifyContent: 'center',
          opacity: inactive && !loading ? 0.45 : pressed ? 0.85 : 1,
        },
        style,
      ]}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, maxWidth: '100%' }}>
        {loading ? <ActivityIndicator color={fg === 'onDark' ? '#FFFFFF' : colors.ink} /> : leading}
        {/* flexShrink + centre: long translations wrap inside the button instead of overflowing it. */}
        <AppText variant="button" tone={fg} align="center" style={{ flexShrink: 1 }}>{label}</AppText>
      </View>
    </Pressable>
  );
}
