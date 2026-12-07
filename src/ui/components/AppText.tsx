import React from 'react';
import { Text, type TextProps, type TextStyle } from 'react-native';
import { fonts, useTheme, type ThemeColors } from '../theme';

export type TextVariant = 'display' | 'title' | 'heading' | 'body' | 'bodyStrong' | 'label' | 'caption' | 'overline' | 'button';

const variants: Record<TextVariant, TextStyle> = {
  display: { fontFamily: fonts.bodySemi, fontSize: 36, lineHeight: 40, letterSpacing: -0.7, fontWeight: '700' },
  title: { fontFamily: fonts.bodySemi, fontSize: 28, lineHeight: 32, letterSpacing: -0.5 },
  heading: { fontFamily: fonts.bodySemi, fontSize: 19, lineHeight: 24 },
  body: { fontFamily: fonts.body, fontSize: 15, lineHeight: 22 },
  bodyStrong: { fontFamily: fonts.bodyMedium, fontSize: 15, lineHeight: 22 },
  label: { fontFamily: fonts.bodyMedium, fontSize: 14, lineHeight: 20 },
  caption: { fontFamily: fonts.body, fontSize: 13, lineHeight: 18 },
  overline: { fontFamily: fonts.bodySemi, fontSize: 13, lineHeight: 18, letterSpacing: 0.5, textTransform: 'uppercase' },
  button: { fontFamily: fonts.bodySemi, fontSize: 16, lineHeight: 20 },
};

export interface AppTextProps extends TextProps {
  variant?: TextVariant;
  /** 'ink' (default) | 'muted' | custom colour string. */
  tone?: 'ink' | 'muted' | 'danger' | 'primary' | 'onDark' | 'onDarkMuted' | 'onAccent' | 'onPrimary';
  align?: TextStyle['textAlign'];
}

/** `onDark*` tones are for the fixed brand-green areas; `onPrimary` is for filled primary/danger buttons. */
export function toneColor(tone: NonNullable<AppTextProps['tone']>, c: ThemeColors): string {
  switch (tone) {
    case 'ink': return c.ink;
    case 'muted': return c.textMuted;
    case 'danger': return c.danger;
    case 'primary': return c.primaryDark;
    case 'onDark': return c.onDark;
    case 'onDarkMuted': return c.deepMuted;
    case 'onAccent': return c.onAccent;
    case 'onPrimary': return c.onPrimary;
  }
}

export function AppText({ variant = 'body', tone = 'ink', align, style, ...rest }: AppTextProps) {
  const { colors } = useTheme();
  return <Text {...rest} style={[variants[variant], { color: toneColor(tone, colors) }, align ? { textAlign: align } : null, style]} />;
}
