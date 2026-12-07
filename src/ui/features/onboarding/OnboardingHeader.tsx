import React from 'react';
import { Pressable, View } from 'react-native';
import { Icon } from '../../components';
import { useT } from '../../../i18n/react';
import { StepBar } from './StepBar';

export function OnboardingHeader({ step, onBack }: { step: number; onBack: () => void }) {
  const t = useT();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 20, paddingTop: 4 }}>
      <Pressable onPress={onBack} accessibilityRole="button" accessibilityLabel={t('onboarding.back')} style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}>
        <Icon name="back" size={30} />
      </Pressable>
      <StepBar step={step} />
    </View>
  );
}
