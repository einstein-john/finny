import React from 'react';
import { View } from 'react-native';
import { useRouter } from 'expo-router';
import { AppText, Button, Icon, Row, Screen, palette } from '../../components';
import { colors } from '../../theme';
import { SETTING_KEYS, useServices } from '../../providers';
import { OnboardingHeader } from './OnboardingHeader';

function Chip({ text }: { text: string }) {
  return (
    <View style={{ backgroundColor: palette.chipBg, borderRadius: 14, paddingVertical: 4, paddingHorizontal: 10 }}>
      <AppText variant="caption" style={{ fontWeight: '600' }}>{text}</AppText>
    </View>
  );
}

export function ChooseModeScreen() {
  const router = useRouter();
  const services = useServices();
  const next = () => {
    services.settings.set(SETTING_KEYS.usageMode, 'local');
    router.push('/onboarding/lock-choice');
  };
  return (
    <Screen
      scroll
      footer={<Button label="Continue" onPress={next} />}
    >
      <OnboardingHeader step={1} onBack={() => router.back()} />
      <View style={{ gap: 16, paddingTop: 12 }}>
        <AppText variant="title" accessibilityRole="header">How do you want to use Finny?</AppText>
        <AppText tone="muted">You can add an account later without losing anything.</AppText>
      </View>

      <View accessibilityRole="radiogroup" style={{ gap: 12 }}>
        <View
          accessible accessibilityRole="radio" accessibilityState={{ selected: true }}
          accessibilityLabel="Local mode, default. No account. Your data stays on this device and is unlocked with biometrics or a PIN."
          style={{ flexDirection: 'row', gap: 12, padding: 16, borderRadius: 14, backgroundColor: palette.tint, borderWidth: 2, borderColor: colors.primary }}
        >
          <View style={{ width: 24, height: 24, borderRadius: 12, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center' }}>
            <Icon name="check" size={14} color="#FFFFFF" />
          </View>
          <View style={{ flex: 1, gap: 4 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <AppText style={{ fontSize: 16, fontWeight: '600' }}>Local mode</AppText>
              <Chip text="Default" />
            </View>
            <AppText variant="body" tone="muted" style={{ fontSize: 14, lineHeight: 20 }}>No account. Your data stays on this device and is unlocked with biometrics or a PIN.</AppText>
          </View>
        </View>

        <View
          accessible accessibilityRole="radio" accessibilityState={{ selected: false, disabled: true }}
          accessibilityLabel="Account mode, coming soon. Sign in with a passkey to sync across your devices."
          style={{ flexDirection: 'row', gap: 12, padding: 16, borderRadius: 14, borderWidth: 1, borderColor: palette.fieldBorder, opacity: 0.75 }}
        >
          <View style={{ width: 24, height: 24, borderRadius: 12, borderWidth: 2, borderColor: palette.fieldBorder }} />
          <View style={{ flex: 1, gap: 4 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <AppText style={{ fontSize: 16, fontWeight: '600' }}>Account mode</AppText>
              <Chip text="Coming soon" />
            </View>
            <AppText variant="body" tone="muted" style={{ fontSize: 14, lineHeight: 20 }}>Sign in with a passkey to sync across your devices. Biometrics or a PIN still unlock the app on each one.</AppText>
          </View>
        </View>
      </View>

      <View style={{ height: 1, backgroundColor: palette.divider, marginVertical: 4 }} />
      <AppText variant="bodyStrong" style={{ fontWeight: '600' }}>Used Finny before?</AppText>
      <View>
        <Row title="Sign in to restore" subtitle="Get your records back from your account. Coming soon." leading={<Icon name="file" size={20} />} disabled onPress={() => undefined} accessibilityLabel="Sign in to restore, coming soon, not available yet" trailing={<View />} />
        <Row title="Import a backup" subtitle="Restore from a file you saved. Coming soon." leading={<Icon name="file" size={20} />} disabled onPress={() => undefined} accessibilityLabel="Import a backup, coming soon, not available yet" trailing={<View />} />
        <Row title="Start fresh" subtitle="Set up a new, empty Finny" leading={<Icon name="plus" size={20} />} onPress={next} />
      </View>
    </Screen>
  );
}
