import React, { useState } from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import { useRouter } from 'expo-router';
import type { ConvertedBudgetProgress } from '../../../contracts/services';
import { colors, fonts } from '../../theme';
import { useBaseData } from '../shared/base';
import { useServices } from '../shared/deps';
import { monthName, monthStartOf, money, percentOf, shiftMonths, todayISO } from '../shared/format';
import { mergeRates, RatesStatusLabel, UnconvertedNote } from '../shared/rates';
import { useFocusData } from '../shared/refresh';
import { Btn, Card, EmptyState, ErrorNotice, Header, IconButton, Page, ProgressBar, Skeleton, T } from '../shared/ui';

function statusText(p: ConvertedBudgetProgress): string {
  const cur = p.budget.currency;
  const pct = percentOf(p.spentMinor, p.budget.amountMinor);
  if (p.overBudget) return `Over by ${money(-p.remainingMinor, cur)}`;
  if (p.remainingMinor === 0) return 'Fully used';
  return `${pct}%`;
}

export function BudgetsScreen() {
  const router = useRouter();
  const services = useServices();
  const baseQ = useBaseData();
  const [month, setMonth] = useState(() => monthStartOf(todayISO()));
  const q = useFocusData(() => services.budgets.listForMonthConverted(month, Date.now()), [services, month]);
  const base = baseQ.data;

  const list = q.data ?? [];
  const rates = mergeRates(list);
  const overall = list.find((p) => p.budget.categoryId === null);
  const categories = list
    .filter((p) => p.budget.categoryId !== null)
    .sort((a, b) => percentOf(b.spentMinor, b.budget.amountMinor) - percentOf(a.spentMinor, a.budget.amountMinor));
  const edit = (p: ConvertedBudgetProgress) =>
    router.push({ pathname: '/budget/set', params: { budgetId: p.budget.id, month, categoryId: p.budget.categoryId ?? '' } });

  return (
    <Page>
      <Header title="Budgets" large right={<IconButton label="Set a budget" glyph="+" onPress={() => router.push({ pathname: '/budget/set', params: { month } })} />} />
      {q.error ? (
        <ErrorNotice message={q.error} onRetry={q.reload} />
      ) : !q.data ? (
        <View style={{ paddingHorizontal: 20 }}><Skeleton height={130} /><Skeleton /><Skeleton /></View>
      ) : list.length === 0 ? (
        <>
          <MonthBar month={month} onChange={setMonth} />
          <EmptyState title="No budgets yet" body={`Set a monthly limit for a category, or one for everything. Finny shows what’s left.`}>
            <Btn title="Set a budget" onPress={() => router.push({ pathname: '/budget/set', params: { month } })} />
            <Btn title="Ask Finny to set one" kind="secondary" onPress={() => router.push('/chat')} />
          </EmptyState>
        </>
      ) : (
        <ScrollView contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 24, gap: 12 }}>
          <MonthBar month={month} onChange={setMonth} />
          <RatesStatusLabel rates={rates} />
          {overall ? (
            <Pressable accessibilityRole="button" accessibilityLabel={`Overall budget, ${money(overall.spentMinor, overall.budget.currency)} of ${money(overall.budget.amountMinor, overall.budget.currency)}, ${overall.overBudget ? 'over by ' + money(-overall.remainingMinor, overall.budget.currency) : money(overall.remainingMinor, overall.budget.currency) + ' left'}${overall.unconverted.count > 0 ? `. Not included: ${overall.unconverted.currencies.join(', ')}, no exchange rate` : ''}. Edit`} onPress={() => edit(overall)}>
              <Card style={{ gap: 10 }}>
                <T v="caption" style={{ color: '#4A5A52' }}>{`Overall · ${monthName(month)}`}</T>
                <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 8 }}>
                  <T style={{ fontSize: 28, fontFamily: fonts.display }}>{money(overall.spentMinor, overall.budget.currency)}</T>
                  <T v="small">{`of ${money(overall.budget.amountMinor, overall.budget.currency)}`}</T>
                </View>
                <ProgressBar
                  over={overall.overBudget} percent={percentOf(overall.spentMinor, overall.budget.amountMinor)}
                  label={`${percentOf(overall.spentMinor, overall.budget.amountMinor)} percent of overall budget used`}
                />
                <T v="bodyMedium" style={{ color: overall.overBudget ? colors.danger : colors.ink }}>
                  {overall.overBudget ? `⚠ Over by ${money(-overall.remainingMinor, overall.budget.currency)}` : `${money(overall.remainingMinor, overall.budget.currency)} left`}
                </T>
                <UnconvertedNote unconverted={overall.unconverted} />
              </Card>
            </Pressable>
          ) : null}
          {categories.map((p) => {
            const pct = percentOf(p.spentMinor, p.budget.amountMinor);
            const name = base?.categoryName(p.budget.categoryId) ?? 'Category';
            const cur = p.budget.currency;
            return (
              <Pressable
                key={p.budget.id} accessibilityRole="button" onPress={() => edit(p)}
                accessibilityLabel={`${name}, ${statusText(p)}, ${money(p.spentMinor, cur)} spent of ${money(p.budget.amountMinor, cur)}${p.unconverted.count > 0 ? `. Not included: ${p.unconverted.currencies.join(', ')}, no exchange rate` : ''}. Edit`}
                style={{ minHeight: 60, gap: 8, paddingVertical: 8 }}
              >
                <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                  <T v="bodyMedium" style={{ flex: 1 }}>{name}</T>
                  <T v="caption" style={{ color: p.overBudget ? colors.danger : '#4A5A52' }}>{p.overBudget ? `⚠ ${statusText(p)}` : statusText(p)}</T>
                </View>
                <ProgressBar over={p.overBudget} percent={pct} label={`${pct} percent used`} />
                <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                  <T v="caption">{`${money(p.spentMinor, cur)} spent`}</T>
                  <T v="small">{`of ${money(p.budget.amountMinor, cur)}`}</T>
                </View>
                <UnconvertedNote unconverted={p.unconverted} />
              </Pressable>
            );
          })}
        </ScrollView>
      )}
    </Page>
  );
}

function MonthBar({ month, onChange }: { month: string; onChange: (m: string) => void }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12 }}>
      <IconButton label="Previous month" glyph={'‹'} onPress={() => onChange(shiftMonths(month, -1))} />
      <T v="bodyMedium" style={{ flex: 1, textAlign: 'center' }} accessibilityLiveRegion="polite">{`${monthName(month)} ${month.slice(0, 4)}`}</T>
      <IconButton label="Next month" glyph={'›'} onPress={() => onChange(shiftMonths(month, 1))} />
    </View>
  );
}
