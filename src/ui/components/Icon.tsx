import React from 'react';
import { Text, type TextStyle } from 'react-native';
import { colors } from '../theme';

/**
 * Minimal glyph icons (no icon library is installed). Always decorative: pair with a text label or
 * an accessibilityLabel on the parent control.
 */
const glyphs = {
  back: '‹',
  chevron: '›',
  plus: '+',
  check: '✓',
  close: '✕',
  down: '⌄',
  lock: '\u{1F512}',
  fingerprint: '\u{1F446}',
  info: 'i',
  backspace: '⌫',
  food: '\u{1F374}',
  bus: '\u{1F68C}',
  home2: '\u{1F3E0}',
  bolt: '⚡',
  ticket: '\u{1F3AB}',
  tag: '\u{1F3F7}',
  bank: '\u{1F3E6}',
  card: '\u{1F4B3}',
  cash: '\u{1F4B5}',
  savings: '\u{1F437}',
  other: '●',
  trash: '\u{1F5D1}',
  file: '\u{1F4C4}',
} as const;

export type IconName = keyof typeof glyphs;

export function Icon({ name, size = 20, color = colors.ink, style }: { name: IconName; size?: number; color?: string; style?: TextStyle }) {
  return (
    <Text
      accessible={false}
      importantForAccessibility="no-hide-descendants"
      style={[{ fontSize: size, lineHeight: size + 4, color, textAlign: 'center' }, style]}
    >
      {glyphs[name]}
    </Text>
  );
}
