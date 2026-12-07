import React, { useState } from 'react';
import { Switch, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useT } from '../../../i18n/react';
import { AppText, Button, Card, Divider, Icon, Screen } from '../../components';
import { useTheme } from '../../theme';
import { SETTING_KEYS, useSecurity, useServices } from '../../providers';
import { useBiometricAvailable } from '../lock/useBiometricAvailable';
import { OnboardingHeader } from './OnboardingHeader';

export function LockChoiceScreen() {
  const { colors } = useTheme();
  const router = useRouter();
  const t = useT();
  const services = useServices();
  const { biometric } = useSecurity();
  const available = useBiometricAvailable();
  const [enabled, setEnabled] = useState(() => services.settings.get<boolean>(SETTING_KEYS.biometricEnabled) === true);
  const [note, setNote] = useState<string | null>(null);

  const toggle = async (next: boolean) => {
    setNote(null);
    if (!next) { setEnabled(false); return; }
    // Only turn it on once a real biometric check succeeds, so the user cannot lock themselves into a broken setup.
    const ok = await biometric.authenticate(t('onboarding.lock.biometric.prompt'));
    if (ok) setEnabled(true); else setNote(t('onboarding.lock.biometric.failed'));
  };

  const next = () => {
    services.settings.set(SETTING_KEYS.biometricEnabled, enabled && available === true);
    services.settings.set(SETTING_KEYS.lockType, enabled && available === true ? 'biometric_pin' : 'pin');
    router.push('/onboarding/create-pin');
  };

  return (
    <Screen scroll footer={<Button label={t('onboarding.lock.create')} onPress={next} />}>
      <OnboardingHeader step={2} onBack={() => router.back()} />
      <View style={{ gap: 16, paddingTop: 12 }}>
        <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={{ width: 72, height: 72, borderRadius: 24, backgroundColor: colors.tint, alignItems: 'center', justifyContent: 'center' }}>
          <Icon name="lock" size={34} />
        </View>
        <AppText variant="title" accessibilityRole="header">{t('onboarding.lock.title')}</AppText>
        <AppText tone="muted">{t('onboarding.lock.body')}</AppText>
      </View>

      <Card>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 56, paddingVertical: 6 }}>
          <View style={{ flex: 1, gap: 2 }}>
            <AppText variant="bodyStrong">{t('onboarding.lock.biometric.title')}</AppText>
            <AppText variant="caption" tone="muted">{available === false ? t('onboarding.lock.biometric.unavailable') : t('onboarding.lock.biometric.hint')}</AppText>
          </View>
          <Switch
            value={enabled && available === true}
            onValueChange={toggle}
            disabled={available !== true}
            trackColor={{ true: colors.primary, false: colors.fieldBorder }}
            accessibilityLabel={t('onboarding.lock.biometric.title')}
            accessibilityState={{ checked: enabled && available === true, disabled: available !== true }}
          />
        </View>
        <Divider />
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 64, paddingVertical: 6 }}>
          <Icon name="lock" size={20} />
          <View style={{ flex: 1, gap: 2 }}>
            <AppText variant="bodyStrong">{t('onboarding.lock.pin.title')}</AppText>
            <AppText variant="caption" tone="muted">{t('onboarding.lock.pin.body')}</AppText>
          </View>
        </View>
      </Card>
      {note ? <AppText variant="label" tone="danger" accessibilityLiveRegion="polite">{t('security.error', { message: note })}</AppText> : null}

      <View accessibilityRole="alert" style={{ flexDirection: 'row', gap: 10, backgroundColor: colors.tint, borderRadius: 12, padding: 14 }}>
        <Icon name="info" size={16} />
        <View style={{ flex: 1, gap: 2 }}>
          <AppText variant="label" style={{ fontWeight: '600' }}>{t('onboarding.lock.encrypted.title')}</AppText>
          <AppText variant="caption">{t('onboarding.lock.encrypted.body')}</AppText>
        </View>
      </View>
    </Screen>
  );
}
