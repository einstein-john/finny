import React from 'react';
import { useLocalSearchParams } from 'expo-router';
import { TransactionForm, type FormPrefill } from '../../src/ui/features/transactions/TransactionForm';

const first = (v: string | string[] | undefined): string | undefined => (Array.isArray(v) ? v[0] : v);

/** Add transaction. Optional search params prefill the form (used by chat "Edit"). */
export default function NewTransaction() {
  const p = useLocalSearchParams<{ kind?: string; amount?: string; accountId?: string; categoryId?: string; date?: string; merchant?: string; note?: string; currency?: string }>();
  const kind = first(p.kind);
  const prefill: FormPrefill = {
    kind: kind === 'income' ? 'income' : kind === 'expense' ? 'expense' : undefined,
    amountText: first(p.amount), accountId: first(p.accountId) || undefined, categoryId: first(p.categoryId) || null,
    occurredOn: first(p.date), merchant: first(p.merchant), note: first(p.note), currency: first(p.currency) || undefined,
  };
  return <TransactionForm prefill={prefill} />;
}
