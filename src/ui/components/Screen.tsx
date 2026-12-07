import React from 'react';
import { Pressable, View, type StyleProp, type ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useT } from '../../i18n/react';
import { colors } from '../theme';
import { AppText } from './AppText';
import { Icon } from './Icon';
import { KeyboardAvoider, KeyboardScrollView, useKeyboardVisible } from './KeyboardAware';
import { footerBottomPadding } from './keyboard';
import { palette } from './palette';

export interface ScreenProps {
  children: React.ReactNode;
  /** Large left-aligned title (tab-style screens). */
  title?: string;
  /** Centered compact title with a back button (pushed screens). */
  navTitle?: string;
  onBack?: () => void;
  /** Right-hand header action. */
  action?: { icon: 'plus'; label: string; onPress: () => void };
  /** Pinned footer (primary buttons). */
  footer?: React.ReactNode;
  scroll?: boolean;
  /** 'dark' = deep green backdrop (welcome / lock). */
  tone?: 'light' | 'dark';
  /** Skip bottom safe-area padding (when a tab bar sits below). */
  noBottomInset?: boolean;
  contentStyle?: StyleProp<ViewStyle>;
}

export function Screen({ children, title, navTitle, onBack, action, footer, scroll = false, tone = 'light', noBottomInset, contentStyle }: ScreenProps) {
  const insets = useSafeAreaInsets();
  const t = useT();
  const keyboardVisible = useKeyboardVisible();
  const dark = tone === 'dark';
  const body = scroll ? (
    <KeyboardScrollView style={{ flex: 1 }} contentContainerStyle={[{ paddingHorizontal: 20, paddingTop: 8, paddingBottom: 16, gap: 14 }, contentStyle]}>
      {children}
    </KeyboardScrollView>
  ) : (
    <View style={[{ flex: 1, paddingHorizontal: 20, paddingTop: 8 }, contentStyle]}>{children}</View>
  );
  return (
    <KeyboardAvoider style={{ backgroundColor: dark ? palette.deep : '#FFFFFF', paddingTop: insets.top }}>
      {navTitle !== undefined || onBack ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingTop: 4, minHeight: 56, gap: 8 }}>
          {onBack ? (
            <Pressable onPress={onBack} accessibilityRole="button" accessibilityLabel={t('components.back')} style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}>
              <Icon name="back" size={30} color={colors.ink} />
            </Pressable>
          ) : <View style={{ width: 44 }} />}
          <AppText variant="heading" accessibilityRole="header" align="center" style={{ flex: 1 }}>{navTitle}</AppText>
          <View style={{ width: 44 }} />
        </View>
      ) : null}
      {title ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 20, paddingTop: 12, paddingBottom: 4, gap: 8, minHeight: 56 }}>
          <AppText variant="title" accessibilityRole="header" style={{ flex: 1 }}>{title}</AppText>
          {action ? (
            <Pressable onPress={action.onPress} accessibilityRole="button" accessibilityLabel={action.label} style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}>
              <Icon name={action.icon} size={28} color={colors.ink} />
            </Pressable>
          ) : null}
        </View>
      ) : null}
      {body}
      {footer ? (
        <View style={{ paddingHorizontal: 20, paddingTop: 8, paddingBottom: footerBottomPadding({ insetBottom: insets.bottom, keyboardVisible, noBottomInset }), gap: 10 }}>{footer}</View>
      ) : !noBottomInset && !keyboardVisible ? <View style={{ height: insets.bottom }} /> : null}
    </KeyboardAvoider>
  );
}
