import React from 'react';
import { View } from 'react-native';
import { useRouter } from 'expo-router';
import { useT } from '../../../i18n/react';
import { AppText, Button, Icon, Row, Screen } from '../../components';
import { useTheme } from '../../theme';
import { SETTING_KEYS, useServices } from '../../providers';
import { OnboardingHeader } from './OnboardingHeader';

function Chip({ text }: { text: string }) {
  const { colors } = useTheme();
  return (
    <View style={{ backgroundColor: colors.chipBg, borderRadius: 14, paddingVertical: 4, paddingHorizontal: 10 }}>
      <AppText variant="caption" style={{ fontWeight: '600' }}>{text}</AppText>
    </View>
  );
}

export function ChooseModeScreen() {
  const { colors } = useTheme();
  const router = useRouter();
  const t = useT();
  const services = useServices();
  const next = () => {
    services.settings.set(SETTING_KEYS.usageMode, 'local');
    router.push('/onboarding/lock-choice');
  };
  return (
    <Screen
      scroll
      footer={<Button label={t('onboarding.mode.continue')} onPress={next} />}
    >
      <OnboardingHeader step={1} onBack={() => router.back()} />
      <View style={{ gap: 16, paddingTop: 12 }}>
        <AppText variant="title" accessibilityRole="header">{t('onboarding.mode.title')}</AppText>
        <AppText tone="muted">{t('onboarding.mode.subtitle')}</AppText>
      </View>

      <View accessibilityRole="radiogroup" style={{ gap: 12 }}>
        <View
          accessible accessibilityRole="radio" accessibilityState={{ selected: true }}
          accessibilityLabel={t('onboarding.mode.local.a11y')}
          style={{ flexDirection: 'row', gap: 12, padding: 16, borderRadius: 14, backgroundColor: colors.tint, borderWidth: 2, borderColor: colors.primary }}
        >
          <View style={{ width: 24, height: 24, borderRadius: 12, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center' }}>
            <Icon name="check" size={14} color={colors.onPrimary} />
          </View>
          <View style={{ flex: 1, gap: 4 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <AppText style={{ fontSize: 16, fontWeight: '600' }}>{t('onboarding.mode.local.title')}</AppText>
              <Chip text={t('onboarding.mode.local.badge')} />
            </View>
            <AppText variant="body" tone="muted" style={{ fontSize: 14, lineHeight: 20 }}>{t('onboarding.mode.local.body')}</AppText>
          </View>
        </View>

        <View
          accessible accessibilityRole="radio" accessibilityState={{ selected: false, disabled: true }}
          accessibilityLabel={t('onboarding.mode.account.a11y')}
          style={{ flexDirection: 'row', gap: 12, padding: 16, borderRadius: 14, borderWidth: 1, borderColor: colors.fieldBorder, opacity: 0.75 }}
        >
          <View style={{ width: 24, height: 24, borderRadius: 12, borderWidth: 2, borderColor: colors.fieldBorder }} />
          <View style={{ flex: 1, gap: 4 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <AppText style={{ fontSize: 16, fontWeight: '600' }}>{t('onboarding.mode.account.title')}</AppText>
              <Chip text={t('onboarding.mode.account.badge')} />
            </View>
            <AppText variant="body" tone="muted" style={{ fontSize: 14, lineHeight: 20 }}>{t('onboarding.mode.account.body')}</AppText>
          </View>
        </View>
      </View>

      <View style={{ height: 1, backgroundColor: colors.divider, marginVertical: 4 }} />
      <AppText variant="bodyStrong" style={{ fontWeight: '600' }}>{t('onboarding.mode.usedBefore')}</AppText>
      <View>
        <Row title={t('onboarding.mode.signIn.title')} subtitle={t('onboarding.mode.signIn.subtitle')} leading={<Icon name="file" size={20} />} disabled onPress={() => undefined} accessibilityLabel={t('onboarding.mode.signIn.a11y')} trailing={<View />} />
        <Row title={t('onboarding.mode.import.title')} subtitle={t('onboarding.mode.import.subtitle')} leading={<Icon name="file" size={20} />} disabled onPress={() => undefined} accessibilityLabel={t('onboarding.mode.import.a11y')} trailing={<View />} />
        <Row title={t('onboarding.mode.fresh.title')} subtitle={t('onboarding.mode.fresh.subtitle')} leading={<Icon name="plus" size={20} />} onPress={next} />
      </View>
    </Screen>
  );
}
