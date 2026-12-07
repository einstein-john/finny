import React, { useCallback, useState } from 'react';
import { Switch, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import Constants from 'expo-constants';
import { AppText, Card, Divider, Row, Screen, Sheet, SheetOptions, palette } from '../../components';
import { colors } from '../../theme';
import { SETTING_KEYS, useSecurity, useServices } from '../../providers';
import { CURRENCY_EXPONENTS } from '../../../domain/currency';
import { useBiometricAvailable } from '../lock/useBiometricAvailable';
import { getAnalyticsConsent, applyAnalyticsConsent } from './analyticsConsent';
import type { Account } from '../../../contracts/services';

export const SETTINGS_KEYS = {
  defaultCurrency: 'default_currency',
  defaultAccountId: 'default_account_id',
} as const;

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <View style={{ gap: 8 }}>
      <AppText variant="overline" tone="muted" accessibilityRole="header">{title}</AppText>
      <Card>{children}</Card>
    </View>
  );
}

function SwitchRow({ title, subtitle, value, onChange, disabled }: { title: string; subtitle?: string; value: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  return (
    <Row
      title={title}
      subtitle={subtitle}
      trailing={
        <Switch
          value={value}
          onValueChange={onChange}
          disabled={disabled}
          trackColor={{ true: colors.primary, false: palette.fieldBorder }}
          accessibilityLabel={title}
          accessibilityState={{ checked: value, disabled: !!disabled }}
        />
      }
    />
  );
}

export function SettingsScreen() {
  const router = useRouter();
  const services = useServices();
  const { biometric } = useSecurity();
  const available = useBiometricAvailable();

  const [currency, setCurrency] = useState('USD');
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [defaultAccountId, setDefaultAccountId] = useState<string | null>(null);
  const [biometricOn, setBiometricOn] = useState(false);
  const [analytics, setAnalytics] = useState(false);
  const [sheet, setSheet] = useState<'currency' | 'account' | null>(null);
  const [note, setNote] = useState<string | null>(null);

  // Re-read on focus: accounts may have been added/archived on a pushed screen.
  useFocusEffect(useCallback(() => {
    setCurrency(services.settings.get<string>(SETTINGS_KEYS.defaultCurrency) ?? 'USD');
    setAccounts(services.accounts.list());
    setDefaultAccountId(services.settings.get<string>(SETTINGS_KEYS.defaultAccountId) ?? null);
    setBiometricOn(services.settings.get<boolean>(SETTING_KEYS.biometricEnabled) === true);
    setAnalytics(getAnalyticsConsent(services));
  }, [services]));

  const defaultAccount = accounts.find((a) => a.id === defaultAccountId) ?? accounts[0];
  const lockLabel = biometricOn ? 'Biometrics and PIN' : 'PIN';

  const toggleBiometric = async (next: boolean) => {
    setNote(null);
    if (next) {
      const ok = await biometric.authenticate('Confirm to use biometrics with Finny');
      if (!ok) { setNote('Biometric check did not work, so it stays off.'); return; }
    }
    services.settings.set(SETTING_KEYS.biometricEnabled, next);
    services.settings.set(SETTING_KEYS.lockType, next ? 'biometric_pin' : 'pin');
    setBiometricOn(next);
  };

  const toggleAnalytics = (next: boolean) => {
    applyAnalyticsConsent(services, next);
    setAnalytics(next);
  };

  const version = Constants.expoConfig?.version ?? '1.0.0';

  return (
    <Screen title="Settings" scroll noBottomInset>
      <Section title="General">
        <Row title="Default currency" subtitle={currency} onPress={() => setSheet('currency')} accessibilityLabel={`Default currency, ${currency}`} />
        <Divider />
        <Row title="Default account" subtitle={defaultAccount?.name ?? 'None yet'} onPress={() => setSheet('account')} disabled={accounts.length === 0} accessibilityLabel={`Default account, ${defaultAccount?.name ?? 'none yet'}`} />
        <Divider />
        <Row title="Categories" onPress={() => router.push('/categories')} />
        <Divider />
        <Row title="Accounts" onPress={() => router.push('/accounts')} />
      </Section>

      <Section title="Lock and security">
        <Row title="Lock type" value={lockLabel} subtitle="A PIN is always required." />
        <Divider />
        <SwitchRow
          title="Use Face ID or fingerprint"
          subtitle={available === false ? 'Not available on this device.' : 'Fastest way to unlock. Works offline.'}
          value={biometricOn}
          onChange={toggleBiometric}
          disabled={available !== true}
        />
        {note ? <AppText variant="caption" tone="danger" accessibilityLiveRegion="polite" style={{ paddingBottom: 8 }}>{`Error: ${note}`}</AppText> : null}
      </Section>

      <Section title="Privacy">
        <SwitchRow
          title="Share anonymous usage data"
          subtitle="Off by default. Never includes your amounts, notes or PIN."
          value={analytics}
          onChange={toggleAnalytics}
        />
      </Section>

      <Section title="Data">
        <Row title="Backup and export" subtitle="Coming soon" disabled onPress={() => undefined} accessibilityLabel="Backup and export, coming soon, not available yet" trailing={<View />} />
        <Divider />
        <Row title="Sync and devices" subtitle="Coming soon" disabled onPress={() => undefined} accessibilityLabel="Sync and devices, coming soon, not available yet" trailing={<View />} />
      </Section>

      <Section title="About">
        <Row title="Finny" value={`Version ${version}`} subtitle="Your data stays on this device." />
      </Section>

      <Sheet visible={sheet === 'currency'} title="Default currency" onClose={() => setSheet(null)}>
        <SheetOptions
          options={Object.keys(CURRENCY_EXPONENTS).map((c) => ({ value: c, label: c }))}
          selected={currency}
          onSelect={(c) => { services.settings.set(SETTINGS_KEYS.defaultCurrency, c); setCurrency(c); setSheet(null); }}
        />
      </Sheet>
      <Sheet visible={sheet === 'account'} title="Default account" onClose={() => setSheet(null)}>
        <SheetOptions
          options={accounts.map((a) => ({ value: a.id, label: a.name, description: a.currency }))}
          selected={defaultAccount?.id ?? null}
          onSelect={(id) => { services.settings.set(SETTINGS_KEYS.defaultAccountId, id); setDefaultAccountId(id); setSheet(null); }}
        />
      </Sheet>
    </Screen>
  );
}
