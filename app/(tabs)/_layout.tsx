import React from 'react';
import type { ColorValue } from 'react-native';
import { Tabs } from 'expo-router';
import { hasFeature } from '../../src/core/entitlements';
import { fonts, useTheme } from '../../src/ui/theme';
import { Icon, type IconName } from '../../src/ui/components';
import { useT } from '../../src/i18n/react';

function tabIcon(name: IconName) {
  // Decorative icon; the tab label is always shown, so state is never colour alone.
  const TabIcon = ({ color }: { color: ColorValue }) => <Icon name={name} size={24} color={String(color)} />;
  return TabIcon;
}

export default function TabsLayout() {
  const t = useT();
  const { colors } = useTheme();
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: colors.primary,
        tabBarInactiveTintColor: colors.textMuted,
        tabBarLabelStyle: { fontFamily: fonts.bodyMedium, fontSize: 12 },
        tabBarStyle: { minHeight: 60, backgroundColor: colors.surface, borderTopColor: colors.border },
        tabBarItemStyle: { minHeight: 56 },
      }}
    >
      <Tabs.Screen name="index" options={{ title: t('app.tab.home'), tabBarAccessibilityLabel: t('app.tab.home'), tabBarIcon: tabIcon('home') }} />
      <Tabs.Screen name="transactions" options={{ title: t('app.tab.transactions'), tabBarAccessibilityLabel: t('app.tab.transactions'), tabBarIcon: tabIcon('transactions') }} />
      <Tabs.Screen name="budgets" options={{ title: t('app.tab.budgets'), tabBarAccessibilityLabel: t('app.tab.budgets'), tabBarIcon: tabIcon('budgets') }} />
      <Tabs.Screen
        name="chat"
        options={{ title: t('app.tab.chat'), tabBarAccessibilityLabel: t('app.tab.chat'), tabBarIcon: tabIcon('chat'), href: hasFeature('chat_keyword') ? undefined : null }}
      />
      <Tabs.Screen name="settings" options={{ title: t('app.tab.settings'), tabBarAccessibilityLabel: t('app.tab.settings'), tabBarIcon: tabIcon('settings') }} />
    </Tabs>
  );
}
