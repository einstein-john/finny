import React, { useState } from 'react';
import { Alert, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useT } from '../../../i18n/react';
import { AppText, Button, Card, Icon, Row, Screen } from '../../components';
import { SETTING_KEYS, useAppReset, useLockGate, useSecurity, useServices } from '../../providers';
import { PinCreateFlow } from './PinCreateFlow';
import { useBiometricAvailable } from './useBiometricAvailable';

export function ForgotPinScreen() {
  const router = useRouter();
  const t = useT();
  const { pin, biometric } = useSecurity();
  const { unlock } = useLockGate();
  const { eraseLocalDataAndRestart } = useAppReset();
  const services = useServices();
  const hardwareAvailable = useBiometricAvailable();
  // Security review: a PIN-only user (biometrics turned off) must not be able to reset the PIN with whatever fingerprint
  // or face happens to be enrolled on the phone. Same rule as LockScreen / EnterPinScreen.
  const biometricEnabled = services.settings.get<boolean>(SETTING_KEYS.biometricEnabled) === true;
  const available = biometricEnabled ? hardwareAvailable : false;
  // Set only after a successful biometric check IN THIS SCREEN. There is deliberately no separate route for "new PIN",
  // so it cannot be reached by a link while locked.
  const [verified, setVerified] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [erasing, setErasing] = useState(false);

  const onBiometric = async () => {
    if (!biometricEnabled) return;
    setNote(null);
    const ok = await biometric.authenticate(t('security.forgot.biometric.prompt'));
    if (ok) setVerified(true); else setNote(t('security.forgot.biometric.failed'));
  };

  const confirmErase = () => {
    Alert.alert(
      t('security.forgot.erase.dialogTitle'),
      t('security.forgot.erase.dialogBody'),
      [
        { text: t('cancel'), style: 'cancel' },
        {
          text: t('security.forgot.erase.confirm'),
          style: 'destructive',
          onPress: async () => {
            setErasing(true);
            try {
              await eraseLocalDataAndRestart();
            } catch {
              setErasing(false);
              setNote(t('security.forgot.erase.failed'));
            }
          },
        },
      ],
    );
  };

  if (verified) {
    return (
      <Screen navTitle={t('security.forgot.newPin')} onBack={() => setVerified(false)}>
        <PinCreateFlow
          onSubmit={async (newPin) => {
            await pin.resetPinAfterBiometric(newPin);
            unlock();
          }}
        />
      </Screen>
    );
  }

  return (
    <Screen navTitle={t('security.forgot.title')} onBack={() => router.back()}>
      <View style={{ gap: 12 }}>
        <AppText tone="muted">{t('security.forgot.intro')}</AppText>
        <Card>
          <Row
            title={t('security.forgot.biometric.title')}
            subtitle={!biometricEnabled ? t('security.forgot.biometric.off') : available === false ? t('security.forgot.biometric.unavailable') : t('security.forgot.biometric.subtitle')}
            leading={<Icon name="fingerprint" size={22} />}
            onPress={onBiometric}
            disabled={available !== true}
            trailing={<View />}
          />
        </Card>
        <Card>
          <Row
            title={t('security.forgot.restore.title')}
            subtitle={t('security.forgot.restore.subtitle')}
            leading={<Icon name="file" size={22} />}
            disabled
            onPress={() => undefined}
            accessibilityLabel={t('security.forgot.restore.a11y')}
            trailing={<View />}
          />
        </Card>
        <Card>
          <Row
            title={t('security.forgot.erase.title')}
            subtitle={t('security.forgot.erase.subtitle')}
            leading={<Icon name="trash" size={22} />}
            onPress={confirmErase}
            disabled={erasing}
            trailing={<View />}
          />
        </Card>
        {note ? <AppText variant="label" tone="danger" accessibilityLiveRegion="polite">{t('security.error', { message: note })}</AppText> : null}
        <Button variant="ghost" label={t('security.forgot.back')} onPress={() => router.back()} />
      </View>
    </Screen>
  );
}
