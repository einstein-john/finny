import React, { useCallback, useRef, useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, View } from 'react-native';
import { useRouter } from 'expo-router';
import type { FlowKind, Transaction } from '../../../contracts/services';
import { isValidDate } from '../../../domain/dates';
import { colors } from '../../theme';
import { useBaseData } from '../shared/base';
import { track, useServices } from '../shared/deps';
import { longDate, minorToInput, shiftDays, todayISO } from '../shared/format';
import { notifyDataChanged } from '../shared/refresh';
import { Btn, Chip, EmptyState, ErrorNotice, Field, Header, Page, SelectField, Segmented, T } from '../shared/ui';
import { DuplicateSheet } from './DuplicateSheet';
import { parseAmountInput } from './amountInput';

export interface FormPrefill {
  kind?: FlowKind; amountText?: string; accountId?: string; categoryId?: string | null;
  occurredOn?: string; merchant?: string; note?: string;
}

/** Add (default) or edit (editId) transaction form. Design: AddTransaction + DuplicateConfirm. */
export function TransactionForm({ editId, prefill }: { editId?: string; prefill?: FormPrefill }) {
  const router = useRouter();
  const services = useServices();
  const baseQ = useBaseData();
  const base = baseQ.data;

  // Id generated ONCE when the form opens: a double-tap or retry resubmits the same id (idempotent create).
  const [newId] = useState(() => services.transactions.newId());
  const [existing] = useState<Transaction | undefined>(() => (editId ? services.transactions.get(editId) : undefined));

  const [kind, setKind] = useState<FlowKind>(existing?.kind ?? prefill?.kind ?? 'expense');
  const [amountText, setAmountText] = useState(() => {
    if (existing) {
      return minorToInput(existing.amountMinor, existing.currency); // re-parsed through parseMinor on save
    }
    return prefill?.amountText ?? '';
  });
  const [accountId, setAccountId] = useState<string | null>(existing?.accountId ?? prefill?.accountId ?? null);
  const [occurredOn, setOccurredOn] = useState(existing?.occurredOn ?? prefill?.occurredOn ?? todayISO());
  const [categoryId, setCategoryId] = useState<string | null>(existing ? existing.categoryId : prefill?.categoryId ?? null);
  const [merchant, setMerchant] = useState(existing?.merchant ?? prefill?.merchant ?? '');
  const [note, setNote] = useState(existing?.note ?? prefill?.note ?? '');
  const [errors, setErrors] = useState<{ amount?: string; date?: string; account?: string; form?: string }>({});
  const [similar, setSimilar] = useState<Transaction | null>(null);
  const [busy, setBusy] = useState(false);
  const submitting = useRef(false);

  const account = base?.accounts.find((a) => a.id === (accountId ?? base.defaultAccount?.id));
  const currency = existing?.currency ?? account?.currency ?? base?.currency ?? 'USD';
  const categories = (base?.categories ?? []).filter((c) => c.kind === kind);

  const save = useCallback((confirmedNotDuplicate: boolean) => {
    if (submitting.current || !base) return;
    const next: typeof errors = {};
    const amount = parseAmountInput(amountText, currency);
    if ('error' in amount) next.amount = amount.error;
    if (!isValidDate(occurredOn)) next.date = 'Date must look like 2026-11-14';
    const acc = existing ? existing.accountId : accountId ?? base.defaultAccount?.id;
    if (!acc) next.account = 'Choose an account';
    setErrors(next);
    if (Object.keys(next).length > 0 || 'error' in amount || !acc) return;

    submitting.current = true;
    setBusy(true);
    try {
      if (existing) {
        services.transactions.update(existing.id, {
          kind, amountMinor: amount.minor, occurredOn, categoryId,
          merchant: merchant.trim() || null, note: note.trim() || null,
        });
        notifyDataChanged();
        router.back();
        return;
      }
      const result = services.transactions.create({
        id: newId, accountId: acc, categoryId, kind, amountMinor: amount.minor, occurredOn,
        merchant: merchant.trim() || undefined, note: note.trim() || undefined,
        source: 'manual', confirmedNotDuplicate: confirmedNotDuplicate || undefined,
      });
      if (result.ok) {
        track('transaction_added', { source: 'manual', kind });
        notifyDataChanged();
        setSimilar(null);
        router.back();
      } else if (result.reason === 'possible_duplicate') {
        setSimilar(result.similar);
      } else {
        setErrors({ form: result.message });
      }
    } catch (e) {
      setErrors({ form: e instanceof Error ? e.message : 'Could not save. Try again.' });
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }, [base, amountText, currency, occurredOn, existing, accountId, services, kind, categoryId, merchant, note, newId, router]);

  if (baseQ.error) return <Page><Header title="Add transaction" onBack={() => router.back()} /><ErrorNotice message={baseQ.error} onRetry={baseQ.reload} /></Page>;
  if (!base) return <Page><Header title="Add transaction" onBack={() => router.back()} /></Page>;
  if (editId && !existing) {
    return (
      <Page><Header title="Edit transaction" onBack={() => router.back()} />
        <EmptyState title="Transaction not found" body="It may have been deleted."><Btn title="Go back" kind="secondary" onPress={() => router.back()} /></EmptyState>
      </Page>
    );
  }
  if (base.accounts.length === 0) {
    return (
      <Page><Header title="Add transaction" onBack={() => router.back()} />
        <EmptyState title="Add an account first" body="Transactions belong to an account, like Cash or a card.">
          <Btn title="Add an account" onPress={() => router.push('/accounts')} />
        </EmptyState>
      </Page>
    );
  }

  const today = todayISO();
  return (
    <Page>
      <Header title={existing ? 'Edit transaction' : 'Add transaction'} onBack={() => router.back()} />
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={{ padding: 20, gap: 16 }} keyboardShouldPersistTaps="handled">
          <Segmented
            label="Type" value={kind}
            options={[{ key: 'expense', label: 'Expense' }, { key: 'income', label: 'Income' }]}
            onChange={(k) => { setKind(k); setCategoryId(null); }}
          />
          <Field
            label="Amount" value={amountText} onChangeText={setAmountText} keyboardType="decimal-pad" placeholder="0.00"
            error={errors.amount} hint={`Currency follows the account (${currency}).`} autoFocus={!existing}
          />
          {existing ? (
            <View style={{ gap: 6 }}><T v="label">Account</T><T>{base.accountName(existing.accountId)}</T></View>
          ) : (
            <SelectField
              label="Account" valueLabel={account?.name ?? null} selected={account?.id ?? null}
              options={base.accounts.map((a) => ({ value: a.id, label: a.name }))}
              onSelect={setAccountId}
            />
          )}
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
          <SelectField
            label="Category" valueLabel={categoryId ? base.categoryName(categoryId) : null} selected={categoryId}
            placeholder="Uncategorised"
            options={categories.map((c) => ({ value: c.id, label: c.name }))}
            onSelect={setCategoryId}
          />
          <Field label="Merchant" value={merchant} onChangeText={setMerchant} placeholder="Optional" />
          <Field label="Note" value={note} onChangeText={setNote} placeholder="Optional" />
          {errors.form ? <T accessibilityRole="alert" style={{ color: colors.danger }}>{errors.form}</T> : null}
          {errors.account ? <T accessibilityRole="alert" style={{ color: colors.danger }}>{errors.account}</T> : null}
          <Btn title="Save transaction" busy={busy} onPress={() => save(false)} />
        </ScrollView>
      </KeyboardAvoidingView>
      <DuplicateSheet
        similar={similar} base={base} busy={busy}
        onAddAnyway={() => save(true)} onCancel={() => setSimilar(null)}
      />
    </Page>
  );
}
