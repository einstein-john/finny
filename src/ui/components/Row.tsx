import React from 'react';
import { Pressable, View, type StyleProp, type ViewStyle } from 'react-native';
import { AppText } from './AppText';
import { Icon } from './Icon';
import { useTheme } from '../theme';

export interface RowProps {
  title: string;
  subtitle?: string;
  /** Leading decorative element (icon). */
  leading?: React.ReactNode;
  /** Trailing text (e.g. a value or a status like "Coming soon"). */
  value?: string;
  valueSecondary?: string;
  /** Trailing custom element (e.g. Switch); shown instead of chevron. */
  trailing?: React.ReactNode;
  onPress?: () => void;
  disabled?: boolean;
  accessibilityLabel?: string;
  accessibilityHint?: string;
  style?: StyleProp<ViewStyle>;
}

/** List row, min 56px high (design). Pressable only when onPress is given. */
export function Row({ title, subtitle, leading, value, valueSecondary, trailing, onPress, disabled, accessibilityLabel, accessibilityHint, style }: RowProps) {
  const { colors } = useTheme();
  const body = (
    <>
      {leading ? <View style={{ width: 40, height: 40, alignItems: 'center', justifyContent: 'center' }}>{leading}</View> : null}
      <View style={{ flex: 1, minWidth: 0 }}>
        <AppText variant="bodyStrong">{title}</AppText>
        {subtitle ? <AppText variant="caption" tone="muted">{subtitle}</AppText> : null}
      </View>
      {value || valueSecondary ? (
        <View style={{ alignItems: 'flex-end' }}>
          {value ? <AppText variant="bodyStrong" style={{ fontWeight: '600' }}>{value}</AppText> : null}
          {valueSecondary ? <AppText variant="caption" tone="muted">{valueSecondary}</AppText> : null}
        </View>
      ) : null}
      {trailing ?? (onPress ? <Icon name="chevron" size={22} color={colors.textMuted} /> : null)}
    </>
  );
  const base: ViewStyle = { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 56, paddingVertical: 6 };
  if (!onPress) {
    return <View accessible={!trailing} style={[base, style]}>{body}</View>;
  }
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? [title, value, subtitle].filter(Boolean).join(', ')}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ disabled: !!disabled }}
      style={({ pressed }) => [base, { opacity: disabled ? 0.5 : pressed ? 0.7 : 1 }, style]}
    >
      {body}
    </Pressable>
  );
}
