import React from 'react';
import { Pressable, View } from 'react-native';
import { AppText, Icon } from '../../components';
import { fonts, useTheme } from '../../theme';
import { PIN_LENGTH } from '../../../security';
import { useT } from '../../../i18n/react';

export function PinDots({ count }: { count: number }) {
  const { colors } = useTheme();
  const t = useT();
  return (
    <View accessible accessibilityRole="image" accessibilityLabel={t('security.pin.dots.a11y', { count, length: PIN_LENGTH })} style={{ flexDirection: 'row', gap: 16, justifyContent: 'center' }}>
      {Array.from({ length: PIN_LENGTH }, (_, i) => (
        <View
          key={i}
          style={
            i < count
              ? { width: 16, height: 16, borderRadius: 8, backgroundColor: colors.ink }
              : { width: 16, height: 16, borderRadius: 8, borderWidth: 2, borderColor: colors.fieldBorder }
          }
        />
      ))}
    </View>
  );
}

const DIGIT_ROWS = [['1', '2', '3'], ['4', '5', '6'], ['7', '8', '9']];

function Key({ label, onPress, disabled, children, a11y }: { label?: string; onPress: () => void; disabled?: boolean; children?: React.ReactNode; a11y: string }) {
  const { colors } = useTheme();
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={a11y}
      accessibilityState={{ disabled: !!disabled }}
      style={({ pressed }) => ({
        flex: 1, height: 64, borderRadius: 32, alignItems: 'center', justifyContent: 'center',
        backgroundColor: pressed ? colors.chipBg : 'transparent', opacity: disabled ? 0.4 : 1,
      })}
    >
      {children ?? <AppText style={{ fontFamily: fonts.bodySemi, fontSize: 28, lineHeight: 34 }}>{label}</AppText>}
    </Pressable>
  );
}

const Spacer = () => <View style={{ flex: 1, height: 64 }} />;

/**
 * Numeric keypad. Digits are reported to the parent and never kept here.
 * `onBiometric` adds the biometric key; without it the slot is empty.
 */
export function PinPad({ onDigit, onDelete, onBiometric, disabled }: { onDigit: (d: string) => void; onDelete: () => void; onBiometric?: () => void; disabled?: boolean }) {
  const t = useT();
  return (
    <View style={{ gap: 12, paddingHorizontal: 24 }}>
      {DIGIT_ROWS.map((row) => (
        <View key={row[0]} style={{ flexDirection: 'row', gap: 20 }}>
          {row.map((d) => <Key key={d} label={d} a11y={d} disabled={disabled} onPress={() => onDigit(d)} />)}
        </View>
      ))}
      <View style={{ flexDirection: 'row', gap: 20 }}>
        {onBiometric ? (
          <Key a11y={t('security.pin.key.biometric')} disabled={disabled} onPress={onBiometric}><Icon name="fingerprint" size={28} /></Key>
        ) : <Spacer />}
        <Key label="0" a11y="0" disabled={disabled} onPress={() => onDigit('0')} />
        <Key a11y={t('security.pin.key.delete')} disabled={disabled} onPress={onDelete}><Icon name="backspace" size={26} /></Key>
      </View>
    </View>
  );
}
