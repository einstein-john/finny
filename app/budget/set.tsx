import React from 'react';
import { useLocalSearchParams } from 'expo-router';
import { SetBudgetScreen } from '../../src/ui/features/budgets/SetBudgetScreen';

export default function SetBudget() {
  const p = useLocalSearchParams<{ budgetId?: string; month?: string; categoryId?: string; amount?: string }>();
  const s = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) || undefined;
  return <SetBudgetScreen budgetId={s(p.budgetId)} month={s(p.month)} categoryId={s(p.categoryId)} amount={s(p.amount)} />;
}
