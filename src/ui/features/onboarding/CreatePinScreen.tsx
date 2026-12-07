import React, { useCallback } from 'react';
import { useRouter } from 'expo-router';
import { Screen } from '../../components';
import { useLockGate, useSecurity } from '../../providers';
import { PinCreateFlow } from '../lock/PinCreateFlow';

export function CreatePinScreen() {
  const router = useRouter();
  const { pin } = useSecurity();
  const { completeOnboarding } = useLockGate();
  const onSubmit = useCallback(async (newPin: string) => {
    await pin.setPin(newPin);
    completeOnboarding(); // guard flips; the root stack moves to the tabs
  }, [pin, completeOnboarding]);
  return (
    <Screen navTitle="Create PIN" onBack={() => router.back()}>
      <PinCreateFlow onSubmit={onSubmit} />
    </Screen>
  );
}
