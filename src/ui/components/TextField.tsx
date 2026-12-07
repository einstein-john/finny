import React from 'react';
import { Pressable, TextInput, View, type TextInputProps } from 'react-native';
import { fonts, radius, useTheme } from '../theme';
import { AppText } from './AppText';
import { Icon } from './Icon';

export interface TextFieldProps extends Omit<TextInputProps, 'style'> {
  label: string;
  error?: string;
  hint?: string;
}

export function TextField({ label, error, hint, ...input }: TextFieldProps) {
  const { colors, scheme } = useTheme();
  return (
    <View style={{ gap: 6 }}>
      <AppText variant="label">{label}</AppText>
      <TextInput
        accessibilityLabel={label}
        placeholderTextColor={colors.textMuted}
        keyboardAppearance={scheme}
        {...input}
        style={{
          height: 52,
          paddingHorizontal: 16,
          borderRadius: radius.md,
          borderWidth: error ? 2 : 1,
          borderColor: error ? colors.danger : colors.fieldBorder,
          backgroundColor: colors.surface,
          fontFamily: fonts.body,
          fontSize: 16,
          color: colors.ink,
        }}
      />
      {error ? <AppText variant="caption" tone="danger" accessibilityLiveRegion="polite">{`Error: ${error}`}</AppText> : null}
      {hint && !error ? <AppText variant="caption" tone="muted">{hint}</AppText> : null}
    </View>
  );
}

/** Looks like a field, opens a Sheet. Shows current value and a chevron. */
export function SelectField({ label, value, onPress, disabled }: { label: string; value: string; onPress: () => void; disabled?: boolean }) {
  return (
    <View style={{ gap: 6 }}>
      <AppText variant="label">{label}</AppText>
      <PressableField label={label} value={value} onPress={onPress} disabled={disabled} />
    </View>
  );
}

function PressableField({ label, value, onPress, disabled }: { label: string; value: string; onPress: () => void; disabled?: boolean }) {
  const { colors } = useTheme();
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={`${label}: ${value}`}
      accessibilityState={{ disabled: !!disabled }}
      style={{
        height: 52, paddingHorizontal: 16, borderRadius: radius.md, borderWidth: 1, borderColor: colors.fieldBorder,
        backgroundColor: disabled ? colors.chipBg : colors.surface, flexDirection: 'row', alignItems: 'center', gap: 10,
      }}
    >
      <AppText variant="body" style={{ flex: 1, fontSize: 16 }}>{value}</AppText>
      <Icon name="down" size={18} color={colors.textMuted} />
    </Pressable>
  );
}
