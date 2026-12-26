import React from 'react';
import { View } from 'react-native';
import { DarkTheme, DefaultTheme, Stack, ThemeProvider as NavigationThemeProvider, type Theme } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { KeyboardProvider } from 'react-native-keyboard-controller';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { useFonts, Inter_400Regular, Inter_500Medium, Inter_600SemiBold } from '@expo-google-fonts/inter';
import { SpaceGrotesk_600SemiBold } from '@expo-google-fonts/space-grotesk';
import { OfflineBanner } from '../src/ui/components';
import { AppBootstrap, useLockGate } from '../src/ui/providers';
import { brandColors, fonts, useTheme, type ThemeColors } from '../src/ui/theme';

/** React Navigation theme built from our tokens, so headers, tab bar, modals and transitions never flash the default colours. */
function navigationTheme(dark: boolean, c: ThemeColors): Theme {
  const base = dark ? DarkTheme : DefaultTheme;
  return { ...base, dark, colors: { primary: c.primary, background: c.bg, card: c.surface, text: c.ink, border: c.border, notification: c.danger } };
}

function RootStack() {
  const { gate } = useLockGate();
  const { colors } = useTheme();
  return (
    <Stack screenOptions={{ headerShown: false, animation: 'fade', contentStyle: { backgroundColor: colors.bg } }}>
      {/* Order matters: the first screen of the visible group is the anchor after a guard flips. */}
      <Stack.Protected guard={gate === 'unlocked'}>
        <Stack.Screen name="(tabs)" />
        <Stack.Screen name="accounts" />
        <Stack.Screen name="categories" />
        <Stack.Screen name="transaction" />
        <Stack.Screen name="budget" />
        <Stack.Screen name="receipt" />
        <Stack.Screen name="summaries" />
        <Stack.Screen name="account" />
        <Stack.Screen name="backup" />
        <Stack.Screen name="local-ai" />
        <Stack.Screen name="language" />
        <Stack.Screen name="rates" />
        <Stack.Screen name="recurring" />
      </Stack.Protected>
      <Stack.Protected guard={gate === 'locked'}>
        <Stack.Screen name="lock" />
      </Stack.Protected>
      <Stack.Protected guard={gate === 'onboarding'}>
        <Stack.Screen name="onboarding" />
      </Stack.Protected>
    </Stack>
  );
}

/** Inside the providers: status bar, navigation theme and the root background follow the resolved scheme. */
function ThemedShell() {
  const { colors, scheme } = useTheme();
  const navTheme = React.useMemo(() => navigationTheme(scheme === 'dark', colors), [scheme, colors]);
  return (
    <NavigationThemeProvider value={navTheme}>
      <StatusBar style={scheme === 'dark' ? 'light' : 'dark'} />
      <View style={{ flex: 1, backgroundColor: colors.bg }}>
        <OfflineBanner />
        <RootStack />
      </View>
    </NavigationThemeProvider>
  );
}

export default function RootLayout() {
  const [fontsLoaded, fontError] = useFonts({
    [fonts.body]: Inter_400Regular,
    [fonts.bodyMedium]: Inter_500Medium,
    [fonts.bodySemi]: Inter_600SemiBold,
    [fonts.display]: SpaceGrotesk_600SemiBold,
  });
  // A font failure must not brick the app: fall back to system fonts.
  if (!fontsLoaded && !fontError) return <View style={{ flex: 1, backgroundColor: brandColors.deep }} />;
  return (
    <KeyboardProvider>
      <SafeAreaProvider>
        {/* Bootstrap screens (before the stored preference exists) follow the OS scheme. */}
        <StatusBar style="auto" />
        <AppBootstrap>
          <ThemedShell />
        </AppBootstrap>
      </SafeAreaProvider>
    </KeyboardProvider>
  );
}
