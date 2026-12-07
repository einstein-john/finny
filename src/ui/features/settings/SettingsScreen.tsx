import React, { useCallback, useState } from 'react';
import { Switch, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import Constants from 'expo-constants';
import { AppText, Card, Divider, Icon, Row, Screen, Sheet, SheetOptions } from '../../components';
import { useTheme } from '../../theme';
import { SETTING_KEYS, useSecurity, useServices } from '../../providers';
import { CURRENCY_EXPONENTS } from '../../../domain/currency';
import { useBiometricAvailable } from '../lock/useBiometricAvailable';
import { useT } from '../../../i18n/react';
import { useLlm } from '../../providers';
import { useSyncStatus } from '../account/useSyncStatus';
import { AppearanceSettingsRow } from '../appearance';
import { LanguageSettingsRow } from '../language';
import { RatesSettingsRow } from '../rates';
import { RecurringSettingsRow } from '../recurring';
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
  const { colors } = useTheme();
  return (
    <Row
      title={title}
      subtitle={subtitle}
      trailing={
        <Switch
          value={value}
          onValueChange={onChange}
          disabled={disabled}
          trackColor={{ true: colors.primary, false: colors.fieldBorder }}
          accessibilityLabel={title}
          accessibilityState={{ checked: value, disabled: !!disabled }}
        />
      }
    />
  );
}

export function SettingsScreen() {
  const { colors } = useTheme();
  const t = useT();
  const router = useRouter();
  const llm = useLlm();
  const { status: sync } = useSyncStatus();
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
  const lockLabel = t(biometricOn ? 'settings.lock.biometricPin' : 'settings.lock.pin');
  const accountValue = !sync ? undefined : !sync.signedIn ? t('settings.account.signedOut') : sync.enabled ? t('settings.account.syncOn') : t('settings.account.finish');

  const toggleBiometric = async (next: boolean) => {
    setNote(null);
    if (next) {
      const ok = await biometric.authenticate(t('settings.biometric.prompt'));
      if (!ok) { setNote(t('settings.biometric.failed')); return; }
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
    <Screen title={t('settings.title')} scroll noBottomInset>
      <Section title={t('settings.section.account')}>
        <Row leading={<Icon name="account" size={22} color={colors.icon} />} title={t('settings.account.row')} value={accountValue} onPress={() => router.push('/account')}
          accessibilityLabel={`${t('settings.account.row')}${accountValue ? `, ${accountValue}` : ''}`} />
      </Section>

      <Section title={t('settings.section.currency')}>
        <Row leading={<Icon name="cash" size={22} color={colors.icon} />} title={t('settings.defaultCurrency')} value={currency} onPress={() => setSheet('currency')} accessibilityLabel={`${t('settings.defaultCurrency')}, ${currency}`} />
        <Divider />
        <RatesSettingsRow />
      </Section>

      <Section title={t('settings.section.recurring')}>
        <RecurringSettingsRow />
      </Section>

      <Section title={t('settings.section.language')}>
        <LanguageSettingsRow />
      </Section>

      <Section title={t('settings.section.appearance')}>
        <AppearanceSettingsRow />
      </Section>

      <Section title={t('settings.section.general')}>
        <Row leading={<Icon name="savings" size={22} color={colors.icon} />} title={t('settings.defaultAccount')} subtitle={defaultAccount?.name ?? t('settings.none')} onPress={() => setSheet('account')} disabled={accounts.length === 0}
          accessibilityLabel={`${t('settings.defaultAccount')}, ${defaultAccount?.name ?? t('settings.none')}`} />
        <Divider />
        <Row leading={<Icon name="tag" size={22} color={colors.icon} />} title={t('settings.categories')} onPress={() => router.push('/categories')} />
        <Divider />
        <Row leading={<Icon name="bank" size={22} color={colors.icon} />} title={t('settings.accounts')} onPress={() => router.push('/accounts')} />
      </Section>

      <Section title={t('settings.section.backup')}>
        <Row leading={<Icon name="backup" size={22} color={colors.icon} />} title={t('settings.backup.row')} subtitle={t('settings.backup.hint')} onPress={() => router.push('/backup')} />
      </Section>

      <Section title={t('settings.section.localAi')}>
        <Row leading={<Icon name="localAi" size={22} color={colors.icon} />} title={t('settings.localAi.row')} subtitle={t('settings.localAi.hint')} value={llm.isEnabled() ? t('settings.on') : t('settings.off')}
          onPress={() => router.push('/local-ai')} accessibilityLabel={`${t('settings.localAi.row')}, ${llm.isEnabled() ? t('settings.on') : t('settings.off')}`} />
      </Section>

      <Section title={t('settings.section.security')}>
        <Row leading={<Icon name="lock" size={22} color={colors.icon} />} title={t('settings.lock.type')} value={lockLabel} subtitle={t('settings.lock.hint')} />
        <Divider />
        <SwitchRow
          title={t('settings.biometric.title')}
          subtitle={available === false ? t('settings.biometric.unavailable') : t('settings.biometric.hint')}
          value={biometricOn}
          onChange={toggleBiometric}
          disabled={available !== true}
        />
        {note ? <AppText variant="caption" tone="danger" accessibilityLiveRegion="polite" style={{ paddingBottom: 8 }}>{t('settings.errorPrefix', { message: note })}</AppText> : null}
        <Divider />
        <SwitchRow title={t('settings.analytics.title')} subtitle={t('settings.analytics.hint')} value={analytics} onChange={toggleAnalytics} />
      </Section>

      <Section title={t('settings.section.about')}>
        <Row title={t('settings.about.name')} value={t('settings.about.version', { version })} subtitle={t('settings.about.hint')} />
      </Section>

      <Sheet visible={sheet === 'currency'} title={t('settings.defaultCurrency')} onClose={() => setSheet(null)}>
        <SheetOptions
          options={Object.keys(CURRENCY_EXPONENTS).map((c) => ({ value: c, label: c }))}
          selected={currency}
          onSelect={(c) => { services.settings.set(SETTINGS_KEYS.defaultCurrency, c); setCurrency(c); setSheet(null); }}
        />
      </Sheet>
      <Sheet visible={sheet === 'account'} title={t('settings.defaultAccount')} onClose={() => setSheet(null)}>
        <SheetOptions
          options={accounts.map((a) => ({ value: a.id, label: a.name, description: a.currency }))}
          selected={defaultAccount?.id ?? null}
          onSelect={(id) => { services.settings.set(SETTINGS_KEYS.defaultAccountId, id); setDefaultAccountId(id); setSheet(null); }}
        />
      </Sheet>
    </Screen>
  );
}
