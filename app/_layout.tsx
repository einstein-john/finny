import React from 'react';
import { View } from 'react-native';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { useFonts, Inter_400Regular, Inter_500Medium, Inter_600SemiBold } from '@expo-google-fonts/inter';
import { SpaceGrotesk_600SemiBold } from '@expo-google-fonts/space-grotesk';
import { OfflineBanner } from '../src/ui/components';
import { AppBootstrap, useLockGate } from '../src/ui/providers';
import { fonts } from '../src/ui/theme';

function RootStack() {
  const { gate } = useLockGate();
  return (
    <Stack screenOptions={{ headerShown: false, animation: 'fade' }}>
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

export default function RootLayout() {
  const [fontsLoaded, fontError] = useFonts({
    [fonts.body]: Inter_400Regular,
    [fonts.bodyMedium]: Inter_500Medium,
    [fonts.bodySemi]: Inter_600SemiBold,
    [fonts.display]: SpaceGrotesk_600SemiBold,
  });
  // A font failure must not brick the app: fall back to system fonts.
  if (!fontsLoaded && !fontError) return <View style={{ flex: 1, backgroundColor: '#0F3D2E' }} />;
  return (
    <SafeAreaProvider>
      <StatusBar style="auto" />
      <AppBootstrap>
        <View style={{ flex: 1 }}>
          <OfflineBanner />
          <RootStack />
        </View>
      </AppBootstrap>
    </SafeAreaProvider>
  );
}
