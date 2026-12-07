import React, { useCallback, useRef, useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, View } from 'react-native';
import { useRouter } from 'expo-router';
import type { FlowKind, Transaction, TransactionKind, TransactionPatch } from '../../../contracts/services';
import { enabledCurrencies } from '../../../domain/currency';
import { isValidDate } from '../../../domain/dates';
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
    if (!isValidDate(occurredOn)) next.date = 'Date must look like 2026-11-14'; // i18n-pending
    const src = existing ? existing.accountId : sourceId;
    if (!src) next.account = 'Choose an account'; // i18n-pending
    if (isTransfer) {
      if (!destId) next.toAccount = 'Choose the account the money goes to'; // i18n-pending
      else if (destId === src) next.toAccount = 'Choose two different accounts'; // i18n-pending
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
      setErrors({ form: e instanceof Error ? e.message : 'Could not save. Try again.' }); // i18n-pending
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }, [base, amountText, accountAmountText, toAmountText, currency, accountCurrency, destCurrency, destId, crossCurrency, crossTransfer,
    isTransfer, occurredOn, existing, sourceId, services, kind, categoryId, merchant, note, newId, router, locale]);

  const pickInterpretation = (minor: number) => {
    if (!pending) return;
    confirmed.current[pending.field] = { text: pending.text, minor };
    setPending(null);
    save(false);
  };

  const title = existing ? (isTransfer ? 'Edit transfer' : 'Edit transaction') : isTransfer ? 'Add transfer' : 'Add transaction'; // i18n-pending
  const back = () => router.back();
  if (baseQ.error) return <Page><Header title={title} onBack={back} /><ErrorNotice message={baseQ.error} onRetry={baseQ.reload} /></Page>;
  if (!base) return <Page><Header title={title} onBack={back} /></Page>;
  if (editId && !existing) {
    return (
      <Page><Header title="Edit transaction" onBack={back} />
        <EmptyState title="Transaction not found" body="It may have been deleted."><Btn title="Go back" kind="secondary" onPress={back} /></EmptyState>
      </Page>
    );
  }
  if (base.accounts.length === 0) {
    return (
      <Page><Header title="Add transaction" onBack={back} />
        <EmptyState title="Add an account first" body="Transactions belong to an account, like Cash or a card.">
          <Btn title="Add an account" onPress={() => router.push('/accounts')} />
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
              label="Type" value={kind}
              options={[{ key: 'expense', label: 'Expense' }, { key: 'income', label: 'Income' }, { key: 'transfer', label: 'Transfer' }]} // i18n-pending
              onChange={(k) => { setKind(k); setCategoryId(null); setErrors({}); }}
            />
          )}
          {existing && !isTransfer ? (
            <Segmented
              label="Type" value={kind}
              options={[{ key: 'expense', label: 'Expense' }, { key: 'income', label: 'Income' }]}
              onChange={(k) => { setKind(k); setCategoryId(null); }}
            />
          ) : null}
          {needsTwoAccounts ? (
            <EmptyState title="You need two accounts" body="A transfer moves money from one account to another.">{/* i18n-pending */}
              <Btn title="Add an account" onPress={() => router.push('/accounts/form')} />
            </EmptyState>
          ) : (
            <>
              <Field
                label={isTransfer ? `Amount sent (${currency})` : `Amount (${currency})`} // i18n-pending
                value={amountText} onChangeText={setAmountText} keyboardType="decimal-pad" placeholder="0.00"
                error={errors.amount} autoFocus={!existing}
                hint={isTransfer ? `Leaves ${account?.name ?? 'the source account'} in ${currency}.` // i18n-pending
                  : crossCurrency ? `The amount in ${currency}, as on the receipt.` : `Currency follows the account (${currency}).`} // i18n-pending
              />
              {isTransfer ? null : existing ? (
                <View style={{ gap: 6 }} accessible accessibilityLabel={`Currency: ${currency}. Cannot be changed.`}>
                  <T v="label">Currency</T><T>{currency}</T>
                </View>
              ) : (
                <SelectField
                  label="Currency" valueLabel={currency} selected={currency}
                  options={currencyOptions} onSelect={(c) => { setCurrencyChoice(c); setErrors({}); }}
                />
              )}
              {crossCurrency ? (
                <Field
                  label={`Amount charged to account (${accountCurrency})`} // i18n-pending
                  value={accountAmountText} onChangeText={setAccountAmountText} keyboardType="decimal-pad" placeholder="0.00"
                  error={errors.accountAmount}
                  hint={`${account?.name ?? 'This account'} is in ${accountCurrency}. Enter what your bank actually took (or paid in), so your balance stays right. Required.`} // i18n-pending
                />
              ) : null}

              {existing ? (
                <View style={{ gap: 6 }}>
                  <T v="label">{isTransfer ? 'From account' : 'Account'}</T>{/* i18n-pending */}
                  <T>{base.accountName(existing.accountId)}</T>
                </View>
              ) : (
                <SelectField
                  label={isTransfer ? 'From account' : 'Account'} valueLabel={account?.name ?? null} selected={account?.id ?? null} // i18n-pending
                  options={base.accounts.map((a) => ({ value: a.id, label: `${a.name} · ${a.currency}` }))}
                  onSelect={(id) => { setAccountId(id); setErrors({}); }}
                />
              )}
              {isTransfer ? (
                <>
                  {existing ? (
                    <View style={{ gap: 6 }}>
                      <T v="label">To account</T>{/* i18n-pending */}
                      <T>{destName ?? 'Unknown account'}</T>
                    </View>
                  ) : (
                    <View style={{ gap: 6 }}>
                      <SelectField
                        label="To account" valueLabel={destName} selected={destId} placeholder="Choose an account" // i18n-pending
                        options={base.accounts.filter((a) => a.id !== sourceId).map((a) => ({ value: a.id, label: `${a.name} · ${a.currency}` }))}
                        onSelect={(id) => { setToAccountId(id); setErrors({}); }}
                      />
                      {errors.toAccount ? <T v="small" style={{ color: colors.danger }} accessibilityRole="alert">{`Error: ${errors.toAccount}`}</T> : null}
                    </View>
                  )}
                  {crossTransfer && destCurrency ? (
                    <Field
                      label={`Amount received (${destCurrency})`} // i18n-pending
                      value={toAmountText} onChangeText={setToAmountText} keyboardType="decimal-pad" placeholder="0.00"
                      error={errors.toAmount}
                      hint={`${destName ?? 'The destination'} is in ${destCurrency}. Enter what arrives after conversion and fees. Required.`} // i18n-pending
                    />
                  ) : null}
                </>
              ) : null}
              {existing ? (
                <T v="small" accessibilityLabel="Account and currency cannot be changed after saving">
                  {isTransfer
                    ? 'The accounts can’t be changed after saving. To fix them, delete this transfer and add a new one.' // i18n-pending
                    : 'The account and currency can’t be changed after saving. To fix them, delete this transaction and add a new one.'}
                </T>
              ) : null}

              <View style={{ gap: 6 }}>
                <Field
                  label="Date (YYYY-MM-DD)" value={occurredOn} onChangeText={setOccurredOn} autoCapitalize="none"
                  keyboardType="numbers-and-punctuation" error={errors.date}
                />
                <View style={{ flexDirection: 'row', gap: 8 }}>
                  <Chip label="Today" selected={occurredOn === today} onPress={() => setOccurredOn(today)} />
                  <Chip label="Yesterday" selected={occurredOn === shiftDays(today, -1)} onPress={() => setOccurredOn(shiftDays(today, -1))} />
                </View>
                {isValidDate(occurredOn) ? <T v="small">{longDate(occurredOn)}</T> : null}
              </View>
              {isTransfer ? null : (
                <>
                  <SelectField
                    label="Category" valueLabel={categoryId ? base.categoryName(categoryId) : null} selected={categoryId}
                    placeholder="Uncategorised"
                    options={categories.map((c) => ({ value: c.id, label: c.name }))}
                    onSelect={setCategoryId}
                  />
                  <Field label="Merchant" value={merchant} onChangeText={setMerchant} placeholder="Optional" />
                </>
              )}
              <Field label="Note" value={note} onChangeText={setNote} placeholder="Optional" />
              {errors.form ? <T accessibilityRole="alert" style={{ color: colors.danger }}>{errors.form}</T> : null}
              {errors.account ? <T accessibilityRole="alert" style={{ color: colors.danger }}>{errors.account}</T> : null}
              <Btn
                title={isTransfer ? 'Save transfer' : 'Save transaction'} busy={busy} onPress={() => save(false)} // i18n-pending
                accessibilityLabel={isTransfer ? 'Save transfer' : 'Save transaction'}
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
