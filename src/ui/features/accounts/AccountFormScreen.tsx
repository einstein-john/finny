import React, { useState } from 'react';
import { Alert, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { AppText, Button, Screen, SelectField, Sheet, SheetOptions, TextField } from '../../components';
import { useServices } from '../../providers';
import { enabledCurrencies, isEnabledCurrency } from '../../../domain/currency';
import { parseMinor } from '../../../domain/money';
import type { AccountType } from '../../../contracts/services';
import { ACCOUNT_TYPES, accountTypeMeta, minorToPlain } from './accountMeta';
import { SETTINGS_KEYS } from '../settings/SettingsScreen';

export function AccountFormScreen() {
  const router = useRouter();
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
    setNameError(trimmed ? undefined : 'Enter a name for this account.');
    let openingMinor = 0;
    let ok = trimmed !== '';
    try {
      openingMinor = parseMinor(opening === '' ? '0' : opening.replace(',', '.'), currency);
      setOpeningError(undefined);
    } catch {
      setOpeningError('Enter an amount like 250.00 (digits and one decimal point).');
      ok = false;
    }
    if (!ok) return;
    try {
      if (existing) services.accounts.update(existing.id, { name: trimmed, type, openingBalanceMinor: openingMinor });
      else services.accounts.create({ name: trimmed, type, currency, openingBalanceMinor: openingMinor });
      router.back();
    } catch {
      setFormError('Could not save the account. Check the details and try again.');
    }
  };

  const archive = () => {
    if (!existing) return;
    Alert.alert('Archive this account?', 'It is hidden from your lists. Its transactions are kept.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Archive', style: 'destructive',
        onPress: () => {
          try { services.accounts.archive(existing.id); router.back(); } catch { setFormError('Could not archive the account.'); }
        },
      },
    ]);
  };

  return (
    <Screen
      navTitle={editing ? 'Edit account' : 'New account'}
      onBack={() => router.back()}
      scroll
      footer={
        <>
          <Button label={editing ? 'Save changes' : 'Save account'} onPress={save} />
          {editing && !existing.isArchived ? <Button variant="secondary" label="Archive account" onPress={archive} /> : null}
        </>
      }
    >
      <TextField label="Name" value={name} onChangeText={setName} placeholder="e.g. Savings" maxLength={60} error={nameError} autoCapitalize="words" returnKeyType="next" />
      <SelectField label="Type" value={accountTypeMeta(type).label} onPress={() => setSheet('type')} />
      <SelectField label="Currency" value={currency} onPress={() => setSheet('currency')} disabled={editing} />
      <AppText variant="caption" tone="muted">An account keeps its currency once it has transactions. To use another currency, create a new account.</AppText>
      <TextField label="Opening balance" value={opening} onChangeText={setOpening} keyboardType="decimal-pad" error={openingError} />
      <AppText variant="caption" tone="muted">The balance is worked out from your transactions, so it never drifts.</AppText>
      {formError ? <AppText variant="label" tone="danger" accessibilityLiveRegion="polite">{`Error: ${formError}`}</AppText> : null}
      <View style={{ height: 8 }} />

      <Sheet visible={sheet === 'type'} title="Account type" onClose={() => setSheet(null)}>
        <SheetOptions options={ACCOUNT_TYPES.map((t) => ({ value: t.value, label: t.label }))} selected={type} onSelect={(v) => { setType(v); setSheet(null); }} />
      </Sheet>
      <Sheet visible={sheet === 'currency'} title="Currency" onClose={() => setSheet(null)}>
        <SheetOptions options={enabledCurrencies().map((c) => ({ value: c.code, label: `${c.code} · ${c.name}` }))} selected={currency} onSelect={(c) => { setCurrency(c); setSheet(null); }} />
      </Sheet>
    </Screen>
  );
}
