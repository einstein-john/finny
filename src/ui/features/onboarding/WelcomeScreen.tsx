import React, { useState } from 'react';
import { View } from 'react-native';
import { useRouter } from 'expo-router';
import { useT } from '../../../i18n/react';
import { AppText, Button, FinnyLogo, Screen } from '../../components';
import { useTheme } from '../../theme';

function Bubble({ text, side }: { text: string; side: 'me' | 'finny' }) {
  const { colors } = useTheme();
  const me = side === 'me';
  return (
    <View
      style={{
        alignSelf: me ? 'flex-end' : 'flex-start', maxWidth: me ? '80%' : '86%',
        backgroundColor: me ? colors.accent : colors.bubble,
        paddingVertical: 12, paddingHorizontal: 16,
        borderRadius: 18, borderBottomRightRadius: me ? 4 : 18, borderBottomLeftRadius: me ? 18 : 4,
      }}
    >
      <AppText tone={me ? 'onAccent' : 'onDark'} style={{ fontSize: 15, fontWeight: me ? '500' : '400' }}>{text}</AppText>
    </View>
  );
}

export function WelcomeScreen() {
  const router = useRouter();
  const t = useT();
  const [showAccountNote, setShowAccountNote] = useState(false);
  return (
    <Screen
      tone="dark"
      scroll
      footer={
        <>
          <Button variant="accent" label={t('onboarding.welcome.start')} onPress={() => router.push('/onboarding/mode')} />
          <Button variant="ghost" label={t('onboarding.welcome.haveAccount')} onPress={() => setShowAccountNote(true)} />
          {showAccountNote ? (
            <AppText variant="caption" tone="onDarkMuted" align="center" accessibilityLiveRegion="polite">
              {t('onboarding.welcome.accountsSoon')}
            </AppText>
          ) : null}
        </>
      }
    >
      <View style={{ paddingTop: 24, gap: 12 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          <FinnyLogo size={36} />
          <AppText tone="onDark" style={{ fontSize: 22, fontWeight: '600' }}>{t('onboarding.welcome.brand')}</AppText>
        </View>
        <AppText variant="display" tone="onDark" accessibilityRole="header" style={{ marginTop: 16, maxWidth: 300 }}>{t('onboarding.welcome.headline')}</AppText>
        <AppText tone="onDarkMuted" style={{ fontSize: 16, lineHeight: 25 }}>
          {t('onboarding.welcome.body')}
        </AppText>
        <View style={{ marginTop: 16, gap: 10 }} accessible accessibilityLabel={t('onboarding.welcome.example.a11y')}>
          <Bubble side="me" text={t('onboarding.welcome.example.user')} />
          <Bubble side="finny" text={t('onboarding.welcome.example.finny')} />
          <Bubble side="me" text={t('onboarding.welcome.example.confirm')} />
        </View>
      </View>
    </Screen>
  );
}
