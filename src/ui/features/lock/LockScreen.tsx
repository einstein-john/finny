import React, { useCallback, useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import { useRouter } from 'expo-router';
import { useT } from '../../../i18n/react';
import { ActionRow, AppText, Button, FinnyLogo, Icon, Screen } from '../../components';
import { SETTING_KEYS, useLockGate, useSecurity, useServices } from '../../providers';
import { useTheme } from '../../theme';
import { useBiometricAvailable } from './useBiometricAvailable';

export function LockScreen() {
  const router = useRouter();
  const t = useT();
  const { colors } = useTheme();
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
    const ok = await biometric.authenticate(t('security.lock.biometricPrompt'));
    if (!mounted.current) return;
    if (ok) unlock(); else setFailed(true);
  }, [biometric, unlock, t]);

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
          {biometricOn ? (
            <ActionRow
              primary={{ variant: 'accent', label: t('security.lock.unlockBiometric'), leading: <Icon name="fingerprint" size={20} color={colors.onAccent} />, onPress: tryBiometric }}
              secondary={{ variant: 'secondary', label: t('security.lock.usePin'), onPress: () => router.push('/lock/enter-pin') }}
            />
          ) : <Button variant="accent" label={t('security.lock.usePin')} onPress={() => router.push('/lock/enter-pin')} />}
        </>
      }
    >
      <View style={{ flex: 1, alignItems: 'center', paddingTop: 72, gap: 16 }}>
        <FinnyLogo size={40} />
        <AppText variant="title" tone="onDark" accessibilityRole="header" style={{ marginTop: 8 }}>{t('security.lock.title')}</AppText>
        <AppText tone="onDarkMuted" align="center">{t('security.lock.hint')}</AppText>
        {failed ? (
          <AppText variant="label" tone="onDark" align="center" accessibilityLiveRegion="polite">{t('security.lock.biometricFailed')}</AppText>
        ) : null}
      </View>
    </Screen>
  );
}
