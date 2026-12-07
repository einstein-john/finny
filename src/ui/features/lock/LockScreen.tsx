import React, { useCallback, useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import { useRouter } from 'expo-router';
import { AppText, Button, FinnyLogo, Icon, Screen } from '../../components';
import { SETTING_KEYS, useLockGate, useSecurity, useServices } from '../../providers';
import { useBiometricAvailable } from './useBiometricAvailable';

export function LockScreen() {
  const router = useRouter();
  const { biometric } = useSecurity();
  const { unlock } = useLockGate();
  const services = useServices();
  const available = useBiometricAvailable();
  const enabled = services.settings.get<boolean>(SETTING_KEYS.biometricEnabled) === true;
  const biometricOn = enabled && available === true;
  const [failed, setFailed] = useState(false);
  const prompted = useRef(false);
  const mounted = useRef(true);
  useEffect(() => () => { mounted.current = false; }, []);

  const tryBiometric = useCallback(async () => {
    setFailed(false);
    const ok = await biometric.authenticate('Unlock Finny');
    if (!mounted.current) return;
    if (ok) unlock(); else setFailed(true);
  }, [biometric, unlock]);

  // One automatic prompt per lock; after that the user taps.
  useEffect(() => {
    if (biometricOn && !prompted.current) {
      prompted.current = true;
      void tryBiometric();
    }
  }, [biometricOn, tryBiometric]);

  return (
    <Screen
      tone="dark"
      footer={
        <>
          {biometricOn ? <Button variant="accent" label="Unlock with Face ID or fingerprint" leading={<Icon name="fingerprint" size={20} />} onPress={tryBiometric} /> : null}
          <Button variant={biometricOn ? 'secondary' : 'accent'} label="Use PIN" onPress={() => router.push('/lock/enter-pin')} />
        </>
      }
    >
      <View style={{ flex: 1, alignItems: 'center', paddingTop: 72, gap: 16 }}>
        <FinnyLogo size={40} />
        <AppText variant="title" tone="onDark" accessibilityRole="header" style={{ marginTop: 8 }}>Finny is locked</AppText>
        <AppText tone="onDarkMuted" align="center">Unlock to see your budget.</AppText>
        {failed ? (
          <AppText variant="label" tone="onDark" align="center" accessibilityLiveRegion="polite">Biometric unlock did not work. Try again or use your PIN.</AppText>
        ) : null}
      </View>
    </Screen>
  );
}
