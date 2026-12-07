import React, { useState } from 'react';
import { Alert, View } from 'react-native';
import { useRouter } from 'expo-router';
import { AppText, Button, Card, Icon, Row, Screen } from '../../components';
import { useAppReset, useLockGate, useSecurity } from '../../providers';
import { PinCreateFlow } from './PinCreateFlow';
import { useBiometricAvailable } from './useBiometricAvailable';

export function ForgotPinScreen() {
  const router = useRouter();
  const { pin, biometric } = useSecurity();
  const { unlock } = useLockGate();
  const { eraseLocalDataAndRestart } = useAppReset();
  const available = useBiometricAvailable();
  // Set only after a successful biometric check IN THIS SCREEN. There is deliberately no separate route for "new PIN",
  // so it cannot be reached by a link while locked.
  const [verified, setVerified] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [erasing, setErasing] = useState(false);

  const onBiometric = async () => {
    setNote(null);
    const ok = await biometric.authenticate('Confirm it is you to set a new PIN');
    if (ok) setVerified(true); else setNote('Biometric check did not work. Nothing was changed.');
  };

  const confirmErase = () => {
    Alert.alert(
      'Erase all local data?',
      'This permanently deletes every account, transaction, budget and receipt on this device. It cannot be undone. Data in a backup is not affected.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Erase everything',
          style: 'destructive',
          onPress: async () => {
            setErasing(true);
            try {
              await eraseLocalDataAndRestart();
            } catch {
              setErasing(false);
              setNote('Could not erase the data on this device. Nothing was changed.');
            }
          },
        },
      ],
    );
  };

  if (verified) {
    return (
      <Screen navTitle="New PIN" onBack={() => setVerified(false)}>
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
    <Screen navTitle="Forgot PIN" onBack={() => router.back()}>
      <View style={{ gap: 12 }}>
        <AppText tone="muted">You have three ways forward.</AppText>
        <Card>
          <Row
            title="Unlock with biometrics"
            subtitle={available === false ? 'Not available on this device.' : 'Then set a new PIN. Nothing is lost.'}
            leading={<Icon name="fingerprint" size={22} />}
            onPress={onBiometric}
            disabled={available !== true}
            trailing={<View />}
          />
        </Card>
        <Card>
          <Row
            title="Restore from a backup"
            subtitle="Import a file you saved earlier. Coming soon."
            leading={<Icon name="file" size={22} />}
            disabled
            onPress={() => undefined}
            accessibilityLabel="Restore from a backup, coming soon, not available yet"
            trailing={<View />}
          />
        </Card>
        <Card>
          <Row
            title="Erase local data and start over"
            subtitle="Removes everything on this device. This cannot be undone."
            leading={<Icon name="trash" size={22} />}
            onPress={confirmErase}
            disabled={erasing}
            trailing={<View />}
          />
        </Card>
        {note ? <AppText variant="label" tone="danger" accessibilityLiveRegion="polite">{`Error: ${note}`}</AppText> : null}
        <Button variant="ghost" label="Back to PIN" onPress={() => router.back()} />
      </View>
    </Screen>
  );
}
