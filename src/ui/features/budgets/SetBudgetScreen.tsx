import React, { useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, View } from 'react-native';
import { useRouter } from 'expo-router';
import { colors } from '../../theme';
import { useBaseData } from '../shared/base';
import { track, useServices } from '../shared/deps';
import { enabledCurrencies } from '../../../domain/currency';
import { minorToLocaleInput, monthStartOf, monthYearLabel, plainToLocaleInput, shiftMonths, todayISO, uiLocale } from '../shared/format';
import { notifyDataChanged } from '../shared/refresh';
import { Btn, ErrorNotice, Field, Header, Page, Segmented, SelectField, T } from '../shared/ui';
import { AmountConfirmSheet } from '../transactions/AmountConfirmSheet';
import { AmountCandidateView, parseMoneyField } from '../transactions/amountInput';

type Scope = 'category' | 'overall';

/** Design: SetBudget. Monthly, no rollover; a budget keeps the currency it was made in. */
export function SetBudgetScreen({ budgetId, month: monthParam, categoryId: categoryParam, amount: amountParam }: { budgetId?: string; month?: string; categoryId?: string; amount?: string }) {
  const router = useRouter();
  const services = useServices();
  const baseQ = useBaseData();
  const base = baseQ.data;

  const initialMonth = monthParam && /^\d{4}-\d{2}-01$/.test(monthParam) ? monthParam : monthStartOf(todayISO());
  const existing = budgetId ? services.budgets.listForMonth(initialMonth).find((p) => p.budget.id === budgetId)?.budget : undefined;

  const [scope, setScope] = useState<Scope>(existing ? (existing.categoryId ? 'category' : 'overall') : 'category');
  const [categoryId, setCategoryId] = useState<string | null>(existing?.categoryId ?? (categoryParam || null));
  const [month, setMonth] = useState(initialMonth);
  const [amountText, setAmountText] = useState(existing ? minorToLocaleInput(existing.amountMinor, existing.currency) : amountParam ? plainToLocaleInput(amountParam) : '');
  const [currencyChoice, setCurrencyChoice] = useState<string | null>(null);
  const [pending, setPending] = useState<{ text: string; candidates: AmountCandidateView[] } | null>(null);
  const confirmed = React.useRef<{ text: string; minor: number } | null>(null);
  const [error, setError] = useState<{ amount?: string; category?: string; form?: string }>({});
  const [busy, setBusy] = useState(false);

  if (baseQ.error) return <Page><Header title="Set budget" onBack={() => router.back()} /><ErrorNotice message={baseQ.error} onRetry={baseQ.reload} /></Page>;
  if (!base) return <Page><Header title="Set budget" onBack={() => router.back()} /></Page>;

  const currency = existing?.currency ?? currencyChoice ?? base.reportingCurrency;
  const currencyOptions = enabledCurrencies().map((c) => ({ value: c.code, label: c.code }));
  if (!currencyOptions.some((o) => o.value === currency)) currencyOptions.push({ value: currency, label: currency });
  const thisMonth = monthStartOf(todayISO());
  const monthOptions = [-1, 0, 1, 2, 3, 4].map((d) => shiftMonths(thisMonth, d)).map((m) => ({ value: m, label: monthYearLabel(m) }));
  if (!monthOptions.some((o) => o.value === month)) monthOptions.push({ value: month, label: monthYearLabel(month) });
  const expenseCategories = base.categories.filter((c) => c.kind === 'expense');

  const save = () => {
    if (busy) return;
    const next: typeof error = {};
    const amount = parseMoneyField(amountText, currency, uiLocale(), confirmed.current);
    if (amount.kind === 'error') next.amount = amount.message;
    if (scope === 'category' && !categoryId) next.category = 'Choose a category';
    setError(next);
    if (Object.keys(next).length) return;
    if (amount.kind === 'ambiguous') { setPending({ text: amountText, candidates: amount.candidates }); return; }
    if (amount.kind !== 'ok') return;
    setBusy(true);
    try {
      services.budgets.set(scope === 'overall' ? null : categoryId, month, amount.minor, currency);
      track('budget_set');
      notifyDataChanged();
      router.back();
    } catch (e) {
      setError({ form: e instanceof Error ? e.message : 'Could not save the budget' });
      setBusy(false);
    }
  };

  const remove = () => {
    if (!existing) return;
    try {
      services.budgets.remove(existing.id);
      notifyDataChanged();
      router.back();
    } catch (e) {
      setError({ form: e instanceof Error ? e.message : 'Could not remove the budget' });
    }
  };

  return (
    <Page>
      <Header title={existing ? 'Edit budget' : 'Set budget'} onBack={() => router.back()} />
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={{ padding: 20, gap: 16 }} keyboardShouldPersistTaps="handled">
          {existing ? null : (
            <Segmented
              label="Budget for" value={scope}
              options={[{ key: 'category', label: 'Category' }, { key: 'overall', label: 'Overall' }]}
              onChange={setScope}
            />
          )}
          {scope === 'category' ? (
            existing ? (
              <View style={{ gap: 6 }}><T v="label">Category</T><T>{base.categoryName(existing.categoryId)}</T></View>
            ) : (
              <View style={{ gap: 6 }}>
                <SelectField
                  label="Category" valueLabel={categoryId ? base.categoryName(categoryId) : null} selected={categoryId}
                  options={expenseCategories.map((c) => ({ value: c.id, label: c.name }))} onSelect={setCategoryId}
                />
                {error.category ? <T v="small" style={{ color: colors.danger }} accessibilityRole="alert">{`Error: ${error.category}`}</T> : null}
              </View>
            )
          ) : null}
          {existing ? (
            <View style={{ gap: 6 }}><T v="label">Month</T><T>{monthYearLabel(month)}</T></View>
          ) : (
            <SelectField label="Month" valueLabel={monthYearLabel(month)} selected={month} options={monthOptions} onSelect={setMonth} />
          )}
          <Field label="Amount" value={amountText} onChangeText={setAmountText} keyboardType="decimal-pad" placeholder="0.00" error={error.amount} autoFocus={!existing} />
          {existing ? (
            <View style={{ gap: 6 }} accessible accessibilityLabel={`Currency: ${currency}. Cannot be changed.`}>
              <T v="label">Currency</T>
              <T>{currency}</T>
              <T v="small">{'A budget keeps the currency it’s made in. To use another currency, create a new budget.'}</T>
            </View>
          ) : (
            <View style={{ gap: 6 }}>
              <SelectField label="Currency" valueLabel={currency} selected={currency} options={currencyOptions} onSelect={setCurrencyChoice} />
              <T v="small">{'A budget keeps the currency it’s made in. Spending in other currencies is converted with the last known rate.'}</T>{/* i18n-pending */}
            </View>
          )}
          <T v="small">{'Budgets are monthly with no rollover: unused money doesn’t carry into next month.'}</T>
          {error.form ? <T accessibilityRole="alert" style={{ color: colors.danger }}>{error.form}</T> : null}
          <Btn title="Save budget" busy={busy} onPress={save} />
          {existing ? <Btn title="Remove budget" kind="danger" onPress={remove} /> : null}
        </ScrollView>
      </KeyboardAvoidingView>
      <AmountConfirmSheet
        visible={!!pending} typedText={pending?.text ?? ''} candidates={pending?.candidates ?? []}
        onPick={(minor) => { if (pending) { confirmed.current = { text: pending.text, minor }; setPending(null); save(); } }}
        onCancel={() => setPending(null)}
      />
    </Page>
  );
}
