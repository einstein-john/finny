import React, { useState } from 'react';
import { View } from 'react-native';
import { useRouter } from 'expo-router';
import { AppText, Button, FinnyLogo, Screen, palette } from '../../components';

function Bubble({ text, side }: { text: string; side: 'me' | 'finny' }) {
  const me = side === 'me';
  return (
    <View
      style={{
        alignSelf: me ? 'flex-end' : 'flex-start', maxWidth: me ? '80%' : '86%',
        backgroundColor: me ? palette.accent : palette.bubble,
        paddingVertical: 12, paddingHorizontal: 16,
        borderRadius: 18, borderBottomRightRadius: me ? 4 : 18, borderBottomLeftRadius: me ? 18 : 4,
      }}
    >
      <AppText tone={me ? 'ink' : 'onDark'} style={{ fontSize: 15, fontWeight: me ? '500' : '400' }}>{text}</AppText>
    </View>
  );
}

export function WelcomeScreen() {
  const router = useRouter();
  const [showAccountNote, setShowAccountNote] = useState(false);
  return (
    <Screen
      tone="dark"
      scroll
      footer={
        <>
          <Button variant="accent" label="Get started" onPress={() => router.push('/onboarding/mode')} />
          <Button variant="ghost" label="I already have an account" onPress={() => setShowAccountNote(true)} />
          {showAccountNote ? (
            <AppText variant="caption" tone="onDarkMuted" align="center" accessibilityLiveRegion="polite">
              Accounts are coming soon. Get started to use Finny on this device now.
            </AppText>
          ) : null}
        </>
      }
    >
      <View style={{ paddingTop: 24, gap: 12 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          <FinnyLogo size={36} />
          <AppText tone="onDark" style={{ fontSize: 22, fontWeight: '600' }}>Finny</AppText>
        </View>
        <AppText variant="display" tone="onDark" accessibilityRole="header" style={{ marginTop: 16, maxWidth: 300 }}>Your budget, in a chat.</AppText>
        <AppText tone="onDarkMuted" style={{ fontSize: 16, lineHeight: 25 }}>
          Type it, scan it or tap it. Finny works offline, and your data stays on your device unless you choose to sync.
        </AppText>
        <View style={{ marginTop: 16, gap: 10 }} accessible accessibilityLabel="Example chat: you type spent 12 on lunch yesterday. Finny asks to add 12 dollars to Eating out. You confirm.">
          <Bubble side="me" text="spent 12 on lunch yesterday" />
          <Bubble side="finny" text="Got it. Add $12.00 to Eating out for Sat 14 Nov?" />
          <Bubble side="me" text="Confirm" />
        </View>
      </View>
    </Screen>
  );
}
