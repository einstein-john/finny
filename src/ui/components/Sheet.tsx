import React from 'react';
import { Modal, Pressable, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useT } from '../../i18n/react';
import { AppText } from './AppText';
import { Icon } from './Icon';
import { KeyboardAvoider, KeyboardScrollView, useKeyboardVisible } from './KeyboardAware';
import { sheetBottomPadding } from './keyboard';
import { useTheme } from '../theme';

export interface SheetProps {
  visible: boolean;
  title: string;
  onClose: () => void;
  children: React.ReactNode;
}

/** Bottom sheet. Scrim tap, hardware back and the Close button all dismiss. */
export function Sheet({ visible, title, onClose, children }: SheetProps) {
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const t = useT();
  const keyboardVisible = useKeyboardVisible();
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose} statusBarTranslucent>
      {/* The keyboard-avoiding container must live INSIDE the Modal: a Modal is its own window. */}
      <KeyboardAvoider measureOffset={false} contentStyle={{ flex: 1, justifyContent: 'flex-end' }}>
        <Pressable accessibilityRole="button" accessibilityLabel={t('components.close')} onPress={onClose} style={{ flex: 1, backgroundColor: colors.scrimBrand }} />
        <View style={{ backgroundColor: colors.surface, borderTopStartRadius: 20, borderTopEndRadius: 20, maxHeight: '75%', paddingBottom: sheetBottomPadding(insets.bottom, keyboardVisible, 12) }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', paddingStart: 20, paddingEnd: 8, minHeight: 56 }}>
            <AppText variant="heading" accessibilityRole="header" style={{ flex: 1 }}>{title}</AppText>
            <Pressable
              onPress={onClose}
              accessibilityRole="button"
              accessibilityLabel={t('components.close')}
              style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}
            >
              <Icon name="close" size={18} color={colors.textMuted} />
            </Pressable>
          </View>
          <KeyboardScrollView contentContainerStyle={{ paddingHorizontal: 20 }}>{children}</KeyboardScrollView>
        </View>
      </KeyboardAvoider>
    </Modal>
  );
}

export interface SheetOption<T extends string> { value: T; label: string; description?: string }

/** Single-choice list for a Sheet. Selected state is shown with a check mark AND selected accessibility state. */
export function SheetOptions<T extends string>({ options, selected, onSelect }: { options: SheetOption<T>[]; selected: T | null; onSelect: (v: T) => void }) {
  const { colors } = useTheme();
  return (
    <View>
      {options.map((o) => {
        const isSel = o.value === selected;
        return (
          <Pressable
            key={o.value}
            onPress={() => onSelect(o.value)}
            accessibilityRole="radio"
            accessibilityState={{ selected: isSel }}
            accessibilityLabel={o.label}
            style={{ minHeight: 52, flexDirection: 'row', alignItems: 'center', gap: 12 }}
          >
            <View style={{ flex: 1 }}>
              <AppText variant="bodyStrong" style={isSel ? { fontWeight: '700' } : undefined}>{o.label}</AppText>
              {o.description ? <AppText variant="caption" tone="muted">{o.description}</AppText> : null}
            </View>
            {isSel ? <Icon name="check" size={20} color={colors.icon} /> : null}
          </Pressable>
        );
      })}
    </View>
  );
}
