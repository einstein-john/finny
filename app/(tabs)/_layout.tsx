import React from 'react';
import { Text, type ColorValue } from 'react-native';
import { Tabs } from 'expo-router';
import { hasFeature } from '../../src/core/entitlements';
import { colors, fonts } from '../../src/ui/theme';

function tabIcon(glyph: string) {
  // Decorative glyph; the tab label is always shown, so state is never colour alone.
  const Icon = ({ color }: { color: ColorValue }) => (
    <Text accessible={false} style={{ fontSize: 22, color, lineHeight: 26 }}>{glyph}</Text>
  );
  return Icon;
}

export default function TabsLayout() {
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: colors.primary,
        tabBarInactiveTintColor: '#4A5A52',
        tabBarLabelStyle: { fontFamily: fonts.bodyMedium, fontSize: 12 },
        tabBarStyle: { minHeight: 60, backgroundColor: colors.surface, borderTopColor: colors.border },
        tabBarItemStyle: { minHeight: 56 },
      }}
    >
      <Tabs.Screen name="index" options={{ title: 'Home', tabBarAccessibilityLabel: 'Home', tabBarIcon: tabIcon('⌂') }} />
      <Tabs.Screen name="transactions" options={{ title: 'Transactions', tabBarAccessibilityLabel: 'Transactions', tabBarIcon: tabIcon('☰') }} />
      <Tabs.Screen name="budgets" options={{ title: 'Budgets', tabBarAccessibilityLabel: 'Budgets', tabBarIcon: tabIcon('◔') }} />
      <Tabs.Screen
        name="chat"
        options={{ title: 'Chat', tabBarAccessibilityLabel: 'Chat', tabBarIcon: tabIcon('✎'), href: hasFeature('chat_keyword') ? undefined : null }}
      />
      <Tabs.Screen name="settings" options={{ title: 'Settings', tabBarAccessibilityLabel: 'Settings', tabBarIcon: tabIcon('⚙') }} />
    </Tabs>
  );
}
