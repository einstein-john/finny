import React, { useCallback } from 'react';
import { useRouter } from 'expo-router';
import { Screen } from '../../components';
import { useLockGate, useSecurity } from '../../providers';
import { useT } from '../../../i18n/react';
import { PinCreateFlow } from '../lock/PinCreateFlow';

export function CreatePinScreen() {
  const router = useRouter();
  const t = useT();
  const { pin } = useSecurity();
  const { completeOnboarding } = useLockGate();
  const onSubmit = useCallback(async (newPin: string) => {
    await pin.setPin(newPin);
    completeOnboarding(); // guard flips; the root stack moves to the tabs
  }, [pin, completeOnboarding]);
  return (
    <Screen navTitle={t('onboarding.createPin.title')} onBack={() => router.back()}>
      <PinCreateFlow onSubmit={onSubmit} />
    </Screen>
  );
}
