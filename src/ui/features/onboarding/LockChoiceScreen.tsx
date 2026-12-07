import React, { useState } from 'react';
import { Switch, View } from 'react-native';
import { useRouter } from 'expo-router';
import { AppText, Button, Card, Divider, Icon, Screen, palette } from '../../components';
import { colors } from '../../theme';
import { SETTING_KEYS, useSecurity, useServices } from '../../providers';
import { useBiometricAvailable } from '../lock/useBiometricAvailable';
import { OnboardingHeader } from './OnboardingHeader';

export function LockChoiceScreen() {
  const router = useRouter();
  const services = useServices();
  const { biometric } = useSecurity();
  const available = useBiometricAvailable();
  const [enabled, setEnabled] = useState(() => services.settings.get<boolean>(SETTING_KEYS.biometricEnabled) === true);
  const [note, setNote] = useState<string | null>(null);

  const toggle = async (next: boolean) => {
    setNote(null);
    if (!next) { setEnabled(false); return; }
    // Only turn it on once a real biometric check succeeds, so the user cannot lock themselves into a broken setup.
    const ok = await biometric.authenticate('Confirm to use biometrics with Finny');
    if (ok) setEnabled(true); else setNote('Biometric check did not work, so it stays off. You can try again in Settings later.');
  };

  const next = () => {
    services.settings.set(SETTING_KEYS.biometricEnabled, enabled && available === true);
    services.settings.set(SETTING_KEYS.lockType, enabled && available === true ? 'biometric_pin' : 'pin');
    router.push('/onboarding/create-pin');
  };

  return (
    <Screen scroll footer={<Button label="Create a PIN" onPress={next} />}>
      <OnboardingHeader step={2} onBack={() => router.back()} />
      <View style={{ gap: 16, paddingTop: 12 }}>
        <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={{ width: 72, height: 72, borderRadius: 24, backgroundColor: palette.tint, alignItems: 'center', justifyContent: 'center' }}>
          <Icon name="lock" size={34} />
        </View>
        <AppText variant="title" accessibilityRole="header">Lock Finny</AppText>
        <AppText tone="muted">Finny asks for this when you open the app and when you come back to it. It never leaves this device.</AppText>
      </View>

      <Card>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 56, paddingVertical: 6 }}>
          <View style={{ flex: 1, gap: 2 }}>
            <AppText variant="bodyStrong">Use Face ID or fingerprint</AppText>
            <AppText variant="caption" tone="muted">{available === false ? 'Not available on this device. You will use your PIN.' : 'Fastest way to unlock. Works offline.'}</AppText>
          </View>
          <Switch
            value={enabled && available === true}
            onValueChange={toggle}
            disabled={available !== true}
            trackColor={{ true: colors.primary, false: palette.fieldBorder }}
            accessibilityLabel="Use Face ID or fingerprint"
            accessibilityState={{ checked: enabled && available === true, disabled: available !== true }}
          />
        </View>
        <Divider />
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 64, paddingVertical: 6 }}>
          <Icon name="lock" size={20} />
          <View style={{ flex: 1, gap: 2 }}>
            <AppText variant="bodyStrong">PIN (required)</AppText>
            <AppText variant="caption" tone="muted">Used when biometrics are unavailable or your enrolled fingerprints change.</AppText>
          </View>
        </View>
      </Card>
      {note ? <AppText variant="label" tone="danger" accessibilityLiveRegion="polite">{`Error: ${note}`}</AppText> : null}

      <View accessibilityRole="alert" style={{ flexDirection: 'row', gap: 10, backgroundColor: palette.tint, borderRadius: 12, padding: 14 }}>
        <Icon name="info" size={16} />
        <View style={{ flex: 1, gap: 2 }}>
          <AppText variant="label" style={{ fontWeight: '600' }}>Your data is encrypted too</AppText>
          <AppText variant="caption">The database on this device is encrypted, so the lock screen is not the only protection.</AppText>
        </View>
      </View>
    </Screen>
  );
}
