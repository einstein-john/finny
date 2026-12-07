import React, { useRef, useState } from 'react';
import { Alert, Switch, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import type {
  NewRecurringRule, RecurrenceFrequency, RecurringRule, RecurringRulePatch, TransactionKind,
} from '../../../contracts/services';
import { enabledCurrencies } from '../../../domain/currency';
import { useT } from '../../../i18n/react';
import { ActionRow, AppText, Button, Row, Screen, SelectField, Sheet, SheetOptions, TextField } from '../../components';
import { useTheme } from '../../theme';
import { useBaseData } from '../shared/base';
import { useServices } from '../shared/deps';
import { minorToLocaleInput, todayISO, uiLocale } from '../shared/format';
import { notifyDataChanged } from '../shared/refresh';
import { Segmented } from '../shared/ui';
import { AmountConfirmSheet } from '../transactions/AmountConfirmSheet';
import { parseMoneyField, type AmountCandidateView } from '../transactions/amountInput';
import { parseScheduleInput } from './recurringInput';

type AmountField = 'amount' | 'accountAmount' | 'toAmount';
interface Pending { field: AmountField; text: string; candidates: AmountCandidateView[] }
type Errors = Partial<Record<AmountField | 'interval' | 'start' | 'end' | 'account' | 'toAccount' | 'form', string>>;
type SheetKind = 'frequency' | 'account' | 'toAccount' | 'currency' | 'category' | null;

const FREQUENCIES: readonly RecurrenceFrequency[] = ['daily', 'weekly', 'monthly', 'yearly'];

export function RecurringFormScreen() {
  const { colors } = useTheme();
  const router = useRouter();
  const t = useT();
  const services = useServices();
  const baseQ = useBaseData();
  const base = baseQ.data;
  const locale = uiLocale();
  const { id } = useLocalSearchParams<{ id?: string }>();
  const editId = Array.isArray(id) ? id[0] : id;

  const [existing] = useState<RecurringRule | undefined>(() => (editId ? services.recurring.list({ includeInactive: true }).find((r) => r.id === editId) : undefined));
  const accountCur = (accountId: string | null | undefined) => (accountId ? services.accounts.list({ includeArchived: true }).find((a) => a.id === accountId)?.currency : undefined);

  const [kind, setKind] = useState<TransactionKind>(existing?.kind ?? 'expense');
  const [frequency, setFrequency] = useState<RecurrenceFrequency>(existing?.frequency ?? 'monthly');
  const [intervalText, setIntervalText] = useState(String(existing?.interval ?? 1));
  const [startText, setStartText] = useState(existing?.startOn ?? todayISO());
  const [endText, setEndText] = useState(existing?.endOn ?? '');
  const [accountId, setAccountId] = useState<string | null>(existing?.accountId ?? null);
  const [toAccountId, setToAccountId] = useState<string | null>(existing?.toAccountId ?? null);
  const [currencyChoice, setCurrencyChoice] = useState<string | null>(null);
  const [categoryId, setCategoryId] = useState<string | null>(existing?.categoryId ?? null);
  const [amountText, setAmountText] = useState(existing ? minorToLocaleInput(existing.amountMinor, existing.currency, locale) : '');
  const [accountAmountText, setAccountAmountText] = useState(() => {
    const cur = accountCur(existing?.accountId);
    return existing && existing.accountAmountMinor !== null && cur ? minorToLocaleInput(existing.accountAmountMinor, cur, locale) : '';
  });
  const [toAmountText, setToAmountText] = useState(() => {
    const cur = accountCur(existing?.toAccountId);
    return existing && existing.toAmountMinor !== null && cur ? minorToLocaleInput(existing.toAmountMinor, cur, locale) : '';
  });
  const [merchant, setMerchant] = useState(existing?.merchant ?? '');
  const [note, setNote] = useState(existing?.note ?? '');
  const [autoPost, setAutoPost] = useState(existing?.autoPost ?? false); // default OFF: the user confirms each occurrence
  const [errors, setErrors] = useState<Errors>({});
  const [pending, setPending] = useState<Pending | null>(null);
  const [sheet, setSheet] = useState<SheetKind>(null);
  const [busy, setBusy] = useState(false);
  const submitting = useRef(false);
  const confirmed = useRef<Partial<Record<AmountField, { text: string; minor: number }>>>({});

  const back = () => router.back();
  const title = existing ? t('recurring.form.edit') : t('recurring.form.new');

  if (baseQ.error) {
    return (
      <Screen navTitle={title} onBack={back} scroll>
        <AppText variant="label" tone="danger" accessibilityRole="alert">{t('recurring.loadError')}</AppText>
        <Button variant="secondary" label={t('retry')} onPress={baseQ.reload} />
      </Screen>
    );
  }
  if (!base) return <Screen navTitle={title} onBack={back}><AppText variant="body" tone="muted">…</AppText></Screen>;
  if (editId && !existing) {
    return (
      <Screen navTitle={title} onBack={back}>
        <View style={{ gap: 10, paddingTop: 24 }}>
          <AppText variant="heading" accessibilityRole="header">{t('recurring.notFound.title')}</AppText>
          <AppText variant="body" tone="muted">{t('recurring.notFound.body')}</AppText>
        </View>
      </Screen>
    );
  }
  if (!existing && base.accounts.length === 0) {
    return (
      <Screen navTitle={title} onBack={back} footer={<Button label={t('recurring.noAccounts.action')} onPress={() => router.push('/accounts/form')} />}>
        <View style={{ gap: 10, paddingTop: 24 }}>
          <AppText variant="heading" accessibilityRole="header">{t('recurring.noAccounts.title')}</AppText>
          <AppText variant="body" tone="muted">{t('recurring.noAccounts.body')}</AppText>
        </View>
      </Screen>
    );
  }
  const isTransfer = kind === 'transfer';

  const sourceId = existing ? existing.accountId : accountId ?? base.defaultAccount?.id ?? null;
  const source = base.accounts.find((a) => a.id === sourceId);
  const accountCurrency = (sourceId && base.accountCurrency(sourceId)) || base.currency;
  const currency = isTransfer ? accountCurrency : existing?.currency ?? currencyChoice ?? accountCurrency;
  const crossCurrency = !isTransfer && currency !== accountCurrency;
  const destId = existing ? existing.toAccountId : toAccountId;
  const destCurrency = destId ? base.accountCurrency(destId) : undefined;
  const crossTransfer = isTransfer && !!destCurrency && destCurrency !== accountCurrency;
  const destName = destId ? base.accountName(destId) : null;
  const categories = base.categories.filter((c) => c.kind === kind);
  const needsTwoAccounts = isTransfer && !existing && base.accounts.length < 2;

  const currencyOptions = (() => {
    const codes = enabledCurrencies().map((c) => c.code);
    for (const extra of [accountCurrency, currencyChoice]) if (extra && !codes.includes(extra)) codes.push(extra);
    return codes.map((c) => ({ value: c, label: c }));
  })();
  const freqLabel = (f: RecurrenceFrequency) => t(`recurring.schedule.${f}`);

  const save = () => {
    if (submitting.current) return;
    const next: Errors = {};
    let ask: Pending | null = null;
    const read = (field: AmountField, text: string, cur: string): number | null => {
      const r = parseMoneyField(text, cur, locale, confirmed.current[field]);
      if (r.kind === 'ok') return r.minor;
      if (r.kind === 'ambiguous') { ask = ask ?? { field, text, candidates: r.candidates }; return null; }
      next[field] = r.message;
      return null;
    };
    const amountMinor = read('amount', amountText, currency);
    const accountAmountMinor = crossCurrency ? read('accountAmount', accountAmountText, accountCurrency) : null;
    const toAmountMinor = crossTransfer && destCurrency ? read('toAmount', toAmountText, destCurrency) : null;
    const sched = parseScheduleInput(intervalText, startText, endText);
    if (!sched.ok) {
      if (sched.errors.interval) next.interval = t('recurring.error.interval');
      if (sched.errors.startDate) next.start = t('recurring.error.date');
      if (sched.errors.endDate) next.end = t('recurring.error.date');
      if (sched.errors.endBeforeStart) next.end = t('recurring.error.endBeforeStart');
    }
    if (!sourceId) next.account = t('recurring.error.account');
    if (isTransfer && !existing) {
      if (!destId) next.toAccount = t('recurring.error.toAccount');
      else if (destId === sourceId) next.toAccount = t('recurring.error.sameAccount');
    }
    setErrors(next);
    if (Object.keys(next).length > 0 || !sched.ok) return;
    if (ask) { setPending(ask); return; }
    if (amountMinor === null || !sourceId) return;
    if ((crossCurrency && accountAmountMinor === null) || (crossTransfer && toAmountMinor === null)) return;

    submitting.current = true;
    setBusy(true);
    try {
      const { interval, startOn, endOn } = sched.value;
      let res;
      if (existing) {
        const patch: RecurringRulePatch = {
          amountMinor, frequency, interval, startOn, endOn, autoPost, note: note.trim() || null,
        };
        if (!isTransfer) { patch.kind = kind; patch.categoryId = categoryId; patch.merchant = merchant.trim() || null; }
        if (existing.accountAmountMinor !== null && accountAmountMinor !== null) patch.accountAmountMinor = accountAmountMinor;
        if (existing.toAmountMinor !== null && toAmountMinor !== null) patch.toAmountMinor = toAmountMinor;
        res = services.recurring.update(existing.id, patch);
      } else {
        const input: NewRecurringRule = {
          kind, accountId: sourceId, amountMinor, frequency, interval, startOn, endOn, autoPost,
          note: note.trim() || undefined,
          ...(isTransfer
            ? { toAccountId: destId, ...(crossTransfer && toAmountMinor !== null ? { toAmountMinor } : {}) }
            : {
              currency, categoryId, merchant: merchant.trim() || undefined,
              ...(crossCurrency && accountAmountMinor !== null ? { accountAmountMinor } : {}),
            }),
        };
        res = services.recurring.create(input);
      }
      if (res.ok) {
        notifyDataChanged();
        back();
      } else {
        setErrors({ form: t('recurring.error.save') });
      }
    } catch {
      setErrors({ form: t('recurring.error.save') });
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  };

  const pickInterpretation = (minor: number) => {
    if (!pending) return;
    confirmed.current[pending.field] = { text: pending.text, minor };
    setPending(null);
    save();
  };

  const remove = () => {
    if (!existing) return;
    Alert.alert(t('recurring.delete.title'), t('recurring.delete.body'), [
      { text: t('cancel'), style: 'cancel' },
      {
        text: t('delete'), style: 'destructive',
        onPress: () => {
          try {
            const res = services.recurring.delete(existing.id);
            if (!res.ok) { setErrors({ form: t('recurring.error.delete') }); return; }
            notifyDataChanged();
            back();
          } catch {
            setErrors({ form: t('recurring.error.delete') });
          }
        },
      },
    ]);
  };

  const allKinds: { key: TransactionKind; label: string }[] = [
    { key: 'expense', label: t('recurring.kind.expense') },
    { key: 'income', label: t('recurring.kind.income') },
    { key: 'transfer', label: t('recurring.kind.transfer') },
  ];
  // A rule can never become or stop being a transfer, so editing offers only the kinds in its own family.
  const kindOptions = allKinds.filter((o) => !existing || (existing.kind === 'transfer' ? o.key === 'transfer' : o.key !== 'transfer'));

  const accountOptions = base.accounts.map((a) => ({ value: a.id, label: `${a.name} · ${a.currency}` }));
  const amountLabel = isTransfer ? t('recurring.form.amountSent', { currency }) : t('recurring.form.amount', { currency });
  const amountHint = isTransfer
    ? t('recurring.form.hint.sent', { account: source?.name ?? '', currency })
    : crossCurrency ? t('recurring.form.hint.foreign', { currency }) : t('recurring.form.hint.sameCurrency', { currency });

  return (
    <Screen
      navTitle={title} onBack={back} scroll
      footer={
        <>
          {existing ? (
            <ActionRow
              primary={{ label: t('recurring.form.saveChanges'), loading: busy, disabled: needsTwoAccounts, onPress: save }}
              secondary={{ label: t('recurring.form.delete'), variant: 'dangerQuiet', onPress: remove }}
            />
          ) : <Button label={t('recurring.form.save')} loading={busy} disabled={needsTwoAccounts} onPress={save} />}
        </>
      }
    >
      {kindOptions.length > 1 ? (
        <Segmented
          label={t('recurring.kind.label')} value={kind} options={kindOptions}
          onChange={(k) => { setKind(k); setCategoryId(null); setErrors({}); }}
        />
      ) : null}
      {needsTwoAccounts ? (
        <View style={{ gap: 6 }}>
          <AppText variant="heading" accessibilityRole="header">{t('recurring.needTwo.title')}</AppText>
          <AppText variant="body" tone="muted">{t('recurring.needTwo.body')}</AppText>
          <Button variant="secondary" label={t('recurring.noAccounts.action')} onPress={() => router.push('/accounts/form')} />
        </View>
      ) : (
        <>
          <TextField
            label={amountLabel} value={amountText} onChangeText={setAmountText} keyboardType="decimal-pad" placeholder="0.00"
            error={errors.amount} hint={amountHint}
          />
          {isTransfer ? null : existing ? (
            <View style={{ gap: 6 }} accessible accessibilityLabel={`${t('recurring.form.currency')}: ${currency}`}>
              <AppText variant="label">{t('recurring.form.currency')}</AppText>
              <AppText>{currency}</AppText>
            </View>
          ) : (
            <SelectField label={t('recurring.form.currency')} value={currency} onPress={() => setSheet('currency')} />
          )}
          {crossCurrency ? (
            <TextField
              label={t('recurring.form.amountCharged', { currency: accountCurrency })} value={accountAmountText}
              onChangeText={setAccountAmountText} keyboardType="decimal-pad" placeholder="0.00" error={errors.accountAmount}
              hint={t('recurring.form.hint.charged', { account: source?.name ?? '', currency: accountCurrency })}
            />
          ) : null}

          {existing ? (
            <View style={{ gap: 6 }}>
              <AppText variant="label">{isTransfer ? t('recurring.form.fromAccount') : t('recurring.form.account')}</AppText>
              <AppText>{base.accountName(existing.accountId)}</AppText>
            </View>
          ) : (
            <View style={{ gap: 6 }}>
              <SelectField
                label={isTransfer ? t('recurring.form.fromAccount') : t('recurring.form.account')}
                value={source ? `${source.name} · ${source.currency}` : t('recurring.form.choose')} onPress={() => setSheet('account')}
              />
              {errors.account ? <AppText variant="caption" tone="danger" accessibilityRole="alert">{`Error: ${errors.account}`}</AppText> : null}
            </View>
          )}
          {isTransfer ? (
            <>
              {existing ? (
                <View style={{ gap: 6 }}>
                  <AppText variant="label">{t('recurring.form.toAccount')}</AppText>
                  <AppText>{destName ?? ''}</AppText>
                </View>
              ) : (
                <View style={{ gap: 6 }}>
                  <SelectField label={t('recurring.form.toAccount')} value={destName ?? t('recurring.form.choose')} onPress={() => setSheet('toAccount')} />
                  {errors.toAccount ? <AppText variant="caption" tone="danger" accessibilityRole="alert">{`Error: ${errors.toAccount}`}</AppText> : null}
                </View>
              )}
              {crossTransfer && destCurrency ? (
                <TextField
                  label={t('recurring.form.amountReceived', { currency: destCurrency })} value={toAmountText}
                  onChangeText={setToAmountText} keyboardType="decimal-pad" placeholder="0.00" error={errors.toAmount}
                  hint={t('recurring.form.hint.received', { account: destName ?? '', currency: destCurrency })}
                />
              ) : null}
            </>
          ) : null}
          {existing ? <AppText variant="caption" tone="muted">{t('recurring.form.locked')}</AppText> : null}

          <SelectField label={t('recurring.form.frequency')} value={freqLabel(frequency)} onPress={() => setSheet('frequency')} />
          <TextField
            label={t('recurring.form.interval')} value={intervalText} onChangeText={setIntervalText} keyboardType="number-pad"
            error={errors.interval} hint={t('recurring.form.interval.hint')}
          />
          <TextField
            label={t('recurring.form.start')} value={startText} onChangeText={setStartText} autoCapitalize="none"
            keyboardType="numbers-and-punctuation" error={errors.start}
          />
          <TextField
            label={t('recurring.form.end')} value={endText} onChangeText={setEndText} autoCapitalize="none"
            keyboardType="numbers-and-punctuation" error={errors.end} hint={t('recurring.form.end.hint')}
          />
          {isTransfer ? null : (
            <>
              <SelectField
                label={t('recurring.form.category')} value={categoryId ? base.categoryName(categoryId) : t('recurring.form.uncategorised')}
                onPress={() => setSheet('category')}
              />
              <TextField label={t('recurring.form.merchant')} value={merchant} onChangeText={setMerchant} placeholder={t('recurring.form.optional')} />
            </>
          )}
          <TextField label={t('recurring.form.note')} value={note} onChangeText={setNote} placeholder={t('recurring.form.optional')} />

          <Row
            title={t('recurring.form.autoPost')}
            trailing={
              <Switch
                value={autoPost} onValueChange={setAutoPost} trackColor={{ true: colors.primary, false: colors.fieldBorder }}
                accessibilityLabel={t('recurring.form.autoPost')} accessibilityState={{ checked: autoPost }}
              />
            }
          />
          <AppText variant="caption" tone="muted">{t('recurring.form.autoPost.hint')}</AppText>
          {errors.form ? <AppText variant="label" tone="danger" accessibilityRole="alert" accessibilityLiveRegion="polite">{errors.form}</AppText> : null}
        </>
      )}

      <Sheet visible={sheet === 'frequency'} title={t('recurring.form.frequency')} onClose={() => setSheet(null)}>
        <SheetOptions options={FREQUENCIES.map((f) => ({ value: f, label: freqLabel(f) }))} selected={frequency} onSelect={(f) => { setFrequency(f); setSheet(null); }} />
      </Sheet>
      <Sheet visible={sheet === 'account'} title={t('recurring.form.account')} onClose={() => setSheet(null)}>
        <SheetOptions options={accountOptions} selected={sourceId} onSelect={(v) => { setAccountId(v); if (v === toAccountId) setToAccountId(null); setCurrencyChoice(null); setErrors({}); setSheet(null); }} />
      </Sheet>
      <Sheet visible={sheet === 'toAccount'} title={t('recurring.form.toAccount')} onClose={() => setSheet(null)}>
        <SheetOptions options={accountOptions.filter((o) => o.value !== sourceId)} selected={toAccountId} onSelect={(v) => { setToAccountId(v); setErrors({}); setSheet(null); }} />
      </Sheet>
      <Sheet visible={sheet === 'currency'} title={t('recurring.form.currency')} onClose={() => setSheet(null)}>
        <SheetOptions options={currencyOptions} selected={currency} onSelect={(c) => { setCurrencyChoice(c); setErrors({}); setSheet(null); }} />
      </Sheet>
      <Sheet visible={sheet === 'category'} title={t('recurring.form.category')} onClose={() => setSheet(null)}>
        <SheetOptions
          options={[{ value: '', label: t('recurring.form.uncategorised') }, ...categories.map((c) => ({ value: c.id, label: c.name }))]}
          selected={categoryId ?? ''} onSelect={(v) => { setCategoryId(v === '' ? null : v); setSheet(null); }}
        />
      </Sheet>
      <AmountConfirmSheet
        visible={!!pending} typedText={pending?.text ?? ''} candidates={pending?.candidates ?? []}
        onPick={pickInterpretation} onCancel={() => setPending(null)}
      />
    </Screen>
  );
}
