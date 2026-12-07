import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useT } from '../../../i18n/react';
import { AppText, Screen } from '../../components';
import { PIN_LENGTH } from '../../../security';
import { SETTING_KEYS, useLockGate, useSecurity, useServices } from '../../providers';
import { PinDots, PinPad } from './PinPad';
import { useBiometricAvailable } from './useBiometricAvailable';
import { useTheme } from '../../theme';

function formatCountdown(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

export function EnterPinScreen() {
  const { colors } = useTheme();
  const router = useRouter();
  const t = useT();
  const { pin, biometric } = useSecurity();
  const { unlock } = useLockGate();
  const services = useServices();
  const biometricAvailable = useBiometricAvailable();
  const biometricOn = services.settings.get<boolean>(SETTING_KEYS.biometricEnabled) === true && biometricAvailable === true;

  const [entry, setEntry] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const [lockedUntil, setLockedUntil] = useState<number | null>(null);
  const [remainingMs, setRemainingMs] = useState(0);
  const [busy, setBusy] = useState(false);
  const mounted = useRef(true);
  useEffect(() => () => { mounted.current = false; }, []);

  // Lockout countdown. The timestamp is only a display aid; the PIN service enforces the lockout.
  useEffect(() => {
    if (lockedUntil === null) return;
    const tick = () => {
      const left = lockedUntil - Date.now();
      if (left <= 0) { setLockedUntil(null); setRemainingMs(0); setMessage(null); } else { setRemainingMs(left); }
    };
    tick();
    const id = setInterval(tick, 500);
    return () => clearInterval(id);
  }, [lockedUntil]);

  const locked = lockedUntil !== null;

  const submit = useCallback(async (candidate: string) => {
    setBusy(true);
    try {
      let res = await pin.verifyPin(candidate);
      if (!res.ok && res.reason === 'wrong_pin' && res.attemptsUntilDelay === 0) {
        // The failure that triggered a delay: ask again (a locked-out check does not count as an attempt) to learn how long.
        const again = await pin.verifyPin(candidate);
        if (!again.ok && again.reason === 'locked_out') res = again;
      }
      if (!mounted.current) return;
      if (res.ok) { unlock(); return; }
      if (res.reason === 'locked_out') {
        setLockedUntil(Date.now() + res.retryAfterMs);
        setMessage(t('security.enterPin.tooMany'));
      } else if (res.reason === 'wrong_pin') {
        setMessage(
          res.attemptsUntilDelay > 0
            ? t('security.enterPin.wrong', { count: res.attemptsUntilDelay })
            : t('security.enterPin.wrongLocked'),
        );
      } else {
        setMessage(t('security.enterPin.noPin'));
      }
    } catch {
      if (mounted.current) setMessage(t('security.enterPin.checkFailed'));
    } finally {
      if (mounted.current) { setEntry(''); setBusy(false); }
    }
  }, [pin, unlock, t]);

  const onDigit = (d: string) => {
    if (busy || locked || entry.length >= PIN_LENGTH) return;
    setMessage(null);
    const next = entry + d;
    setEntry(next);
    if (next.length === PIN_LENGTH) void submit(next);
  };

  const onBiometric = async () => {
    if (await biometric.authenticate(t('security.lock.biometricPrompt'))) unlock();
  };

  return (
    <Screen navTitle={t('security.enterPin.title')} onBack={() => (router.canGoBack() ? router.back() : router.replace('/lock'))}>
      <View style={{ flex: 1, gap: 20, paddingTop: 8 }}>
        <AppText tone="muted" align="center">{t('security.enterPin.prompt', { length: PIN_LENGTH })}</AppText>
        <PinDots count={entry.length} />
        <View style={{ minHeight: 44, paddingHorizontal: 12 }} accessibilityLiveRegion="polite">
          {locked ? (
            <AppText variant="label" tone="danger" align="center">{t('security.enterPin.lockedRetry', { message: message ?? t('security.enterPin.lockedDefault'), time: formatCountdown(remainingMs) })}</AppText>
          ) : message ? (
            <AppText variant="label" tone="danger" align="center">{t('security.error', { message })}</AppText>
          ) : busy ? (
            <AppText variant="label" tone="muted" align="center">{t('security.enterPin.checking')}</AppText>
          ) : null}
        </View>
        <PinPad onDigit={onDigit} onDelete={() => { if (!busy && !locked) setEntry((e) => e.slice(0, -1)); }} onBiometric={biometricOn ? onBiometric : undefined} disabled={busy || locked} />
        <Pressable
          onPress={() => router.push('/lock/forgot-pin')}
          accessibilityRole="button"
          accessibilityLabel={t('security.enterPin.forgot.a11y')}
          style={{ alignSelf: 'center', minHeight: 44, justifyContent: 'center', paddingHorizontal: 16 }}
        >
          <AppText variant="label" style={{ fontWeight: '600', color: colors.primaryDark }}>{t('security.enterPin.forgot')}</AppText>
        </Pressable>
      </View>
    </Screen>
  );
}
