import React, { useState } from 'react';
import { Alert, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useT } from '../../../i18n/react';
import { ActionRow, AppText, Button, Screen, SelectField, Sheet, SheetOptions, TextField } from '../../components';
import { useServices } from '../../providers';
import { enabledCurrencies, isEnabledCurrency } from '../../../domain/currency';
import { parseMinor } from '../../../domain/money';
import type { AccountType } from '../../../contracts/services';
import { ACCOUNT_TYPES, accountTypeMeta, minorToPlain } from './accountMeta';
import { SETTINGS_KEYS } from '../settings/SettingsScreen';

export function AccountFormScreen() {
  const router = useRouter();
  const t = useT();
  const services = useServices();
  const { id } = useLocalSearchParams<{ id?: string }>();
  const existing = id ? services.accounts.list({ includeArchived: true }).find((a) => a.id === id) : undefined;
  const editing = !!existing;

  const [name, setName] = useState(existing?.name ?? '');
  const [type, setType] = useState<AccountType>(existing?.type ?? 'bank');
  const [currency, setCurrency] = useState(() => {
    if (existing) return existing.currency;
    const stored = services.settings.get<string>(SETTINGS_KEYS.defaultCurrency);
    return stored && isEnabledCurrency(stored) ? stored : enabledCurrencies()[0].code;
  });
  const [opening, setOpening] = useState(existing ? minorToPlain(existing.openingBalanceMinor, existing.currency) : '0.00');
  const [sheet, setSheet] = useState<'type' | 'currency' | null>(null);
  const [nameError, setNameError] = useState<string | undefined>();
  const [openingError, setOpeningError] = useState<string | undefined>();
  const [formError, setFormError] = useState<string | null>(null);

  const save = () => {
    setFormError(null);
    const trimmed = name.trim();
    setNameError(trimmed ? undefined : t('accounts.form.nameError'));
    let openingMinor = 0;
    let ok = trimmed !== '';
    try {
      openingMinor = parseMinor(opening === '' ? '0' : opening.replace(',', '.'), currency);
      setOpeningError(undefined);
    } catch {
      setOpeningError(t('accounts.form.openingError'));
      ok = false;
    }
    if (!ok) return;
    try {
      if (existing) services.accounts.update(existing.id, { name: trimmed, type, openingBalanceMinor: openingMinor });
      else services.accounts.create({ name: trimmed, type, currency, openingBalanceMinor: openingMinor });
      router.back();
    } catch {
      setFormError(t('accounts.form.saveError'));
    }
  };

  const archive = () => {
    if (!existing) return;
    Alert.alert(t('accounts.form.archiveConfirm.title'), t('accounts.form.archiveConfirm.body'), [
      { text: t('cancel'), style: 'cancel' },
      {
        text: t('shared.archive'), style: 'destructive',
        onPress: () => {
          try { services.accounts.archive(existing.id); router.back(); } catch { setFormError(t('accounts.form.archiveError')); }
        },
      },
    ]);
  };

  return (
    <Screen
      navTitle={editing ? t('accounts.edit') : t('accounts.new')}
      onBack={() => router.back()}
      scroll
      footer={
        <>
          {editing && !existing.isArchived ? (
            <ActionRow primary={{ label: editing ? t('accounts.form.saveEdit') : t('accounts.form.saveNew'), onPress: save }} secondary={{ label: t('accounts.form.archive'), onPress: archive }} />
          ) : <Button label={editing ? t('accounts.form.saveEdit') : t('accounts.form.saveNew')} onPress={save} />}
        </>
      }
    >
      <TextField label={t('shared.field.name')} value={name} onChangeText={setName} placeholder={t('accounts.form.namePlaceholder')} maxLength={60} error={nameError} autoCapitalize="words" returnKeyType="next" />
      <SelectField label={t('shared.field.type')} value={t(accountTypeMeta(type).labelKey)} onPress={() => setSheet('type')} />
      <SelectField label={t('shared.field.currency')} value={currency} onPress={() => setSheet('currency')} disabled={editing} />
      <AppText variant="caption" tone="muted">{t('accounts.form.currencyNote')}</AppText>
      <TextField label={t('accounts.form.opening')} value={opening} onChangeText={setOpening} keyboardType="decimal-pad" error={openingError} />
      <AppText variant="caption" tone="muted">{t('accounts.form.openingNote')}</AppText>
      {formError ? <AppText variant="label" tone="danger" accessibilityLiveRegion="polite">{t('shared.error.prefix', { message: formError })}</AppText> : null}
      <View style={{ height: 8 }} />

      <Sheet visible={sheet === 'type'} title={t('accounts.form.typeSheet')} onClose={() => setSheet(null)}>
        <SheetOptions options={ACCOUNT_TYPES.map((o) => ({ value: o.value, label: t(o.labelKey) }))} selected={type} onSelect={(v) => { setType(v); setSheet(null); }} />
      </Sheet>
      <Sheet visible={sheet === 'currency'} title={t('shared.field.currency')} onClose={() => setSheet(null)}>
        <SheetOptions options={enabledCurrencies().map((c) => ({ value: c.code, label: `${c.code} · ${c.name}` }))} selected={currency} onSelect={(c) => { setCurrency(c); setSheet(null); }} />
      </Sheet>
    </Screen>
  );
}
