import React, { useCallback, useRef, useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, View } from 'react-native';
import { useRouter } from 'expo-router';
import type { FlowKind, Transaction, TransactionKind, TransactionPatch } from '../../../contracts/services';
import { enabledCurrencies } from '../../../domain/currency';
import { isValidDate } from '../../../domain/dates';
import { useT } from '../../../i18n/react';
import { colors } from '../../theme';
import { useBaseData } from '../shared/base';
import { track, useServices } from '../shared/deps';
import { longDate, minorToLocaleInput, plainToLocaleInput, shiftDays, todayISO, uiLocale } from '../shared/format';
import { notifyDataChanged } from '../shared/refresh';
import { Btn, Chip, EmptyState, ErrorNotice, Field, Header, Page, SelectField, Segmented, T } from '../shared/ui';
import { AmountConfirmSheet } from './AmountConfirmSheet';
import { DuplicateSheet } from './DuplicateSheet';
import { AmountCandidateView, parseMoneyField } from './amountInput';

export interface FormPrefill {
  kind?: FlowKind; amountText?: string; accountId?: string; categoryId?: string | null;
  occurredOn?: string; merchant?: string; note?: string; currency?: string;
}

type AmountField = 'amount' | 'accountAmount' | 'toAmount';
interface Pending { field: AmountField; text: string; candidates: AmountCandidateView[] }
type Errors = Partial<Record<AmountField | 'date' | 'account' | 'toAccount' | 'form', string>>;

/** Add (default) or edit (editId) a transaction or transfer. Design: AddTransaction, AddForeign, AddTransfer, DuplicateConfirm. */
export function TransactionForm({ editId, prefill }: { editId?: string; prefill?: FormPrefill }) {
  const router = useRouter();
  const t = useT();
  const services = useServices();
  const baseQ = useBaseData();
  const base = baseQ.data;
  const locale = uiLocale();

  // Id generated ONCE when the form opens: a double-tap or retry resubmits the same id (idempotent create).
  const [newId] = useState(() => services.transactions.newId());
  const [existing] = useState<Transaction | undefined>(() => (editId ? services.transactions.get(editId) : undefined));

  const [kind, setKind] = useState<TransactionKind>(existing?.kind ?? prefill?.kind ?? 'expense');
  const [amountText, setAmountText] = useState(() => {
    if (existing) return minorToLocaleInput(existing.amountMinor, existing.currency, locale);
    return prefill?.amountText ? plainToLocaleInput(prefill.amountText, locale) : '';
  });
  // Editing: the stored second amounts, formatted in the currency of the account they belong to.
  const [accountAmountText, setAccountAmountText] = useState(() => {
    if (!existing || existing.accountAmountMinor === null) return '';
    const cur = services.accounts.list({ includeArchived: true }).find((a) => a.id === existing.accountId)?.currency;
    return cur ? minorToLocaleInput(existing.accountAmountMinor, cur, locale) : '';
  });
  const [toAmountText, setToAmountText] = useState(() => {
    if (!existing || existing.toAmountMinor === null || !existing.toAccountId) return '';
    const cur = services.accounts.list({ includeArchived: true }).find((a) => a.id === existing.toAccountId)?.currency;
    return cur ? minorToLocaleInput(existing.toAmountMinor, cur, locale) : '';
  });
  const [accountId, setAccountId] = useState<string | null>(existing?.accountId ?? prefill?.accountId ?? null);
  const [toAccountId, setToAccountId] = useState<string | null>(existing?.toAccountId ?? null);
  const [currencyChoice, setCurrencyChoice] = useState<string | null>(prefill?.currency ?? null);
  const [occurredOn, setOccurredOn] = useState(existing?.occurredOn ?? prefill?.occurredOn ?? todayISO());
  const [categoryId, setCategoryId] = useState<string | null>(existing ? existing.categoryId : prefill?.categoryId ?? null);
  const [merchant, setMerchant] = useState(existing?.merchant ?? prefill?.merchant ?? '');
  const [note, setNote] = useState(existing?.note ?? prefill?.note ?? '');
  const [errors, setErrors] = useState<Errors>({});
  const [similar, setSimilar] = useState<Transaction | null>(null);
  const [pending, setPending] = useState<Pending | null>(null);
  const [busy, setBusy] = useState(false);
  const submitting = useRef(false);
  // Interpretations the user explicitly confirmed, per field, valid only for exactly the text they were confirmed for.
  const confirmed = useRef<Partial<Record<AmountField, { text: string; minor: number }>>>({});

  const isTransfer = kind === 'transfer';
  const sourceId = existing ? existing.accountId : accountId ?? base?.defaultAccount?.id ?? null;
  const account = base?.accounts.find((a) => a.id === sourceId);
  const accountCurrency = (sourceId && base?.accountCurrency(sourceId)) || base?.currency || 'USD';
  const currency = isTransfer ? accountCurrency : existing?.currency ?? currencyChoice ?? accountCurrency;
  const crossCurrency = !isTransfer && currency !== accountCurrency;
  const destId = existing ? existing.toAccountId : toAccountId;
  const destCurrency = destId ? base?.accountCurrency(destId) : undefined;
  const crossTransfer = isTransfer && !!destCurrency && destCurrency !== accountCurrency;
  const categories = (base?.categories ?? []).filter((c) => c.kind === kind);

  const currencyOptions = (() => {
    const codes = enabledCurrencies().map((c) => c.code);
    if (!codes.includes(accountCurrency)) codes.push(accountCurrency);
    if (currencyChoice && !codes.includes(currencyChoice)) codes.push(currencyChoice);
    return codes.map((c) => ({ value: c, label: c }));
  })();

  const save = useCallback((confirmedNotDuplicate: boolean) => {
    if (submitting.current || !base) return;
    const next: Errors = {};
    const asked: { p: Pending | null } = { p: null };
    const read = (field: AmountField, text: string, cur: string): number | null => {
      const r = parseMoneyField(text, cur, locale, confirmed.current[field]);
      if (r.kind === 'ok') return r.minor;
      if (r.kind === 'ambiguous') { asked.p = asked.p ?? { field, text, candidates: r.candidates }; return null; }
      next[field] = r.message;
      return null;
    };

    const amountMinor = read('amount', amountText, currency);
    const accountAmountMinor = crossCurrency ? read('accountAmount', accountAmountText, accountCurrency) : null;
    const toAmountMinor = crossTransfer && destCurrency ? read('toAmount', toAmountText, destCurrency) : null;
    if (!isValidDate(occurredOn)) next.date = t('transactions.form.errDate');
    const src = existing ? existing.accountId : sourceId;
    if (!src) next.account = t('transactions.form.chooseAccount');
    if (isTransfer) {
      if (!destId) next.toAccount = t('transactions.form.errDestination');
      else if (destId === src) next.toAccount = t('transactions.form.errDifferent');
    }
    setErrors(next);
    if (Object.keys(next).length > 0) return;
    if (asked.p) { setPending(asked.p); return; }
    if (amountMinor === null || !src) return;
    if (crossCurrency && accountAmountMinor === null) return;
    if (crossTransfer && toAmountMinor === null) return;

    submitting.current = true;
    setBusy(true);
    try {
      if (existing) {
        const patch: TransactionPatch = { amountMinor, occurredOn, note: note.trim() || null };
        if (existing.kind !== 'transfer') {
          patch.kind = kind as FlowKind; patch.categoryId = categoryId; patch.merchant = merchant.trim() || null;
          if (crossCurrency && accountAmountMinor !== null) patch.accountAmountMinor = accountAmountMinor;
        } else if (crossTransfer && toAmountMinor !== null) {
          patch.toAmountMinor = toAmountMinor;
        }
        services.transactions.update(existing.id, patch);
        notifyDataChanged();
        router.back();
        return;
      }
      const result = isTransfer
        ? services.transactions.createTransfer({
          id: newId, accountId: src, toAccountId: destId as string, amountMinor,
          ...(crossTransfer && toAmountMinor !== null ? { toAmountMinor } : {}),
          occurredOn, note: note.trim() || undefined, source: 'manual', confirmedNotDuplicate: confirmedNotDuplicate || undefined,
        })
        : services.transactions.create({
          id: newId, accountId: src, categoryId, kind: kind as FlowKind, amountMinor, occurredOn,
          currency, ...(crossCurrency && accountAmountMinor !== null ? { accountAmountMinor } : {}),
          merchant: merchant.trim() || undefined, note: note.trim() || undefined,
          source: 'manual', confirmedNotDuplicate: confirmedNotDuplicate || undefined,
        });
      if (result.ok) {
        // 'transfer' is not an allowed analytics kind value (src/core/analytics.ts), so transfers are tracked without it.
        track('transaction_added', kind === 'transfer' ? { source: 'manual' } : { source: 'manual', kind });
        notifyDataChanged();
        setSimilar(null);
        router.back();
      } else if (result.reason === 'possible_duplicate') {
        setSimilar(result.similar);
      } else {
        setSimilar(null);
        setErrors({ form: result.message });
      }
    } catch (e) {
      setErrors({ form: e instanceof Error ? e.message : t('transactions.form.errSave') });
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }, [base, amountText, accountAmountText, toAmountText, currency, accountCurrency, destCurrency, destId, crossCurrency, crossTransfer,
    isTransfer, occurredOn, existing, sourceId, services, kind, categoryId, merchant, note, newId, router, locale, t]);

  const pickInterpretation = (minor: number) => {
    if (!pending) return;
    confirmed.current[pending.field] = { text: pending.text, minor };
    setPending(null);
    save(false);
  };

  const title = existing
    ? (isTransfer ? t('transactions.form.editTransfer') : t('transactions.form.editTitle'))
    : isTransfer ? t('transactions.form.addTransfer') : t('transactions.form.addTitle');
  const back = () => router.back();
  if (baseQ.error) return <Page><Header title={title} onBack={back} /><ErrorNotice message={baseQ.error} onRetry={baseQ.reload} /></Page>;
  if (!base) return <Page><Header title={title} onBack={back} /></Page>;
  if (editId && !existing) {
    return (
      <Page><Header title={t('transactions.form.editTitle')} onBack={back} />
        <EmptyState title={t('transactions.detail.notFound.title')} body={t('transactions.detail.notFound.body')}><Btn title={t('transactions.detail.goBack')} kind="secondary" onPress={back} /></EmptyState>
      </Page>
    );
  }
  if (base.accounts.length === 0) {
    return (
      <Page><Header title={t('transactions.form.addTitle')} onBack={back} />
        <EmptyState title={t('transactions.form.needAccount.title')} body={t('transactions.form.needAccount.body')}>
          <Btn title={t('transactions.form.addAccount')} onPress={() => router.push('/accounts')} />
        </EmptyState>
      </Page>
    );
  }
  const needsTwoAccounts = isTransfer && !existing && base.accounts.length < 2;

  const today = todayISO();
  const destName = destId ? base.accountName(destId) : null;
  return (
    <Page>
      <Header title={title} onBack={back} />
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={{ padding: 20, gap: 16 }} keyboardShouldPersistTaps="handled">
          {existing ? null : (
            <Segmented
              label={t('shared.field.type')} value={kind}
              options={[{ key: 'expense', label: t('shared.kind.expense') }, { key: 'income', label: t('shared.kind.income') }, { key: 'transfer', label: t('shared.kind.transfer') }]}
              onChange={(k) => { setKind(k); setCategoryId(null); setErrors({}); }}
            />
          )}
          {existing && !isTransfer ? (
            <Segmented
              label={t('shared.field.type')} value={kind}
              options={[{ key: 'expense', label: t('shared.kind.expense') }, { key: 'income', label: t('shared.kind.income') }]}
              onChange={(k) => { setKind(k); setCategoryId(null); }}
            />
          ) : null}
          {needsTwoAccounts ? (
            <EmptyState title={t('transactions.form.needTwo.title')} body={t('transactions.form.needTwo.body')}>
              <Btn title={t('transactions.form.addAccount')} onPress={() => router.push('/accounts/form')} />
            </EmptyState>
          ) : (
            <>
              <Field
                label={isTransfer ? t('transactions.form.amountSent', { currency }) : t('transactions.form.amount', { currency })}
                value={amountText} onChangeText={setAmountText} keyboardType="decimal-pad" placeholder="0.00"
                error={errors.amount} autoFocus={!existing}
                hint={isTransfer
                  ? (account ? t('transactions.form.hint.transfer', { account: account.name, currency }) : t('transactions.form.hint.transferNoName', { currency }))
                  : crossCurrency ? t('transactions.form.hint.cross', { currency }) : t('transactions.form.hint.follows', { currency })}
              />
              {isTransfer ? null : existing ? (
                <View style={{ gap: 6 }} accessible accessibilityLabel={t('transactions.form.currencyFixedA11y', { currency })}>
                  <T v="label">{t('shared.field.currency')}</T><T>{currency}</T>
                </View>
              ) : (
                <SelectField
                  label={t('shared.field.currency')} valueLabel={currency} selected={currency}
                  options={currencyOptions} onSelect={(c) => { setCurrencyChoice(c); setErrors({}); }}
                />
              )}
              {crossCurrency ? (
                <Field
                  label={t('transactions.form.amountCharged', { currency: accountCurrency })}
                  value={accountAmountText} onChangeText={setAccountAmountText} keyboardType="decimal-pad" placeholder="0.00"
                  error={errors.accountAmount}
                  hint={account ? t('transactions.form.hint.charged', { account: account.name, currency: accountCurrency }) : t('transactions.form.hint.chargedNoName', { currency: accountCurrency })}
                />
              ) : null}

              {existing ? (
                <View style={{ gap: 6 }}>
                  <T v="label">{isTransfer ? t('transactions.form.fromAccount') : t('shared.field.account')}</T>
                  <T>{base.accountName(existing.accountId)}</T>
                </View>
              ) : (
                <SelectField
                  label={isTransfer ? t('transactions.form.fromAccount') : t('shared.field.account')} valueLabel={account?.name ?? null} selected={account?.id ?? null}
                  options={base.accounts.map((a) => ({ value: a.id, label: `${a.name} · ${a.currency}` }))}
                  onSelect={(id) => { setAccountId(id); setErrors({}); }}
                />
              )}
              {isTransfer ? (
                <>
                  {existing ? (
                    <View style={{ gap: 6 }}>
                      <T v="label">{t('transactions.form.toAccount')}</T>
                      <T>{destName ?? t('shared.unknownAccount')}</T>
                    </View>
                  ) : (
                    <View style={{ gap: 6 }}>
                      <SelectField
                        label={t('transactions.form.toAccount')} valueLabel={destName} selected={destId} placeholder={t('transactions.form.chooseAccount')}
                        options={base.accounts.filter((a) => a.id !== sourceId).map((a) => ({ value: a.id, label: `${a.name} · ${a.currency}` }))}
                        onSelect={(id) => { setToAccountId(id); setErrors({}); }}
                      />
                      {errors.toAccount ? <T v="small" style={{ color: colors.danger }} accessibilityRole="alert">{t('shared.error.prefix', { message: errors.toAccount })}</T> : null}
                    </View>
                  )}
                  {crossTransfer && destCurrency ? (
                    <Field
                      label={t('transactions.form.amountReceived', { currency: destCurrency })}
                      value={toAmountText} onChangeText={setToAmountText} keyboardType="decimal-pad" placeholder="0.00"
                      error={errors.toAmount}
                      hint={destName ? t('transactions.form.hint.received', { account: destName, currency: destCurrency }) : t('transactions.form.hint.receivedNoName', { currency: destCurrency })}
                    />
                  ) : null}
                </>
              ) : null}
              {existing ? (
                <T v="small" accessibilityLabel={t('transactions.form.lockedA11y')}>
                  {isTransfer ? t('transactions.form.lockedTransfer') : t('transactions.form.lockedTx')}
                </T>
              ) : null}

              <View style={{ gap: 6 }}>
                <Field
                  label={t('transactions.form.date')} value={occurredOn} onChangeText={setOccurredOn} autoCapitalize="none"
                  keyboardType="numbers-and-punctuation" error={errors.date}
                />
                <View style={{ flexDirection: 'row', gap: 8 }}>
                  <Chip label={t('transactions.form.today')} selected={occurredOn === today} onPress={() => setOccurredOn(today)} />
                  <Chip label={t('transactions.form.yesterday')} selected={occurredOn === shiftDays(today, -1)} onPress={() => setOccurredOn(shiftDays(today, -1))} />
                </View>
                {isValidDate(occurredOn) ? <T v="small">{longDate(occurredOn)}</T> : null}
              </View>
              {isTransfer ? null : (
                <>
                  <SelectField
                    label={t('shared.field.category')} valueLabel={categoryId ? base.categoryName(categoryId) : null} selected={categoryId}
                    placeholder={t('shared.uncategorised')}
                    options={categories.map((c) => ({ value: c.id, label: c.name }))}
                    onSelect={setCategoryId}
                  />
                  <Field label={t('transactions.form.merchant')} value={merchant} onChangeText={setMerchant} placeholder={t('transactions.form.optional')} />
                </>
              )}
              <Field label={t('shared.field.note')} value={note} onChangeText={setNote} placeholder={t('transactions.form.optional')} />
              {errors.form ? <T accessibilityRole="alert" style={{ color: colors.danger }}>{errors.form}</T> : null}
              {errors.account ? <T accessibilityRole="alert" style={{ color: colors.danger }}>{errors.account}</T> : null}
              <Btn
                title={isTransfer ? t('transactions.form.saveTransfer') : t('transactions.form.saveTransaction')} busy={busy} onPress={() => save(false)}
                accessibilityLabel={isTransfer ? t('transactions.form.saveTransfer') : t('transactions.form.saveTransaction')}
              />
            </>
          )}
        </ScrollView>
      </KeyboardAvoidingView>
      <DuplicateSheet
        similar={similar} base={base} busy={busy}
        onAddAnyway={() => save(true)} onCancel={() => setSimilar(null)}
      />
      <AmountConfirmSheet
        visible={!!pending} typedText={pending?.text ?? ''} candidates={pending?.candidates ?? []}
        onPick={pickInterpretation} onCancel={() => setPending(null)}
      />
    </Page>
  );
}
