import React, { useState } from 'react';
import { ScrollView, View } from 'react-native';
import { useRouter } from 'expo-router';
import { colors } from '../../theme';
import { useBaseData } from '../shared/base';
import { useServices } from '../shared/deps';
import { monthName, monthStartOf, money, percentOf, shiftMonths, todayISO } from '../shared/format';
import { mergeRates, RatesStatusLabel, RatesSummary, UnconvertedNote } from '../shared/rates';
import { useFocusData } from '../shared/refresh';
import { EmptyState, ErrorNotice, Header, Page, ProgressBar, Segmented, Skeleton, T, ui } from '../shared/ui';

type Range = 'month' | '3m' | 'year';
const SPAN: Record<Range, number> = { month: 1, '3m': 3, year: 12 };

export function SummariesScreen() {
  const router = useRouter();
  const services = useServices();
  const baseQ = useBaseData();
  const currency = baseQ.data?.reportingCurrency ?? 'USD';
  const base = baseQ.data;
  const [range, setRange] = useState<Range>('month');
  const thisMonth = monthStartOf(todayISO());
  const from = shiftMonths(thisMonth, -(SPAN[range] - 1));

  const q = useFocusData(() => {
    const nowMs = Date.now();
    const totals = new Map<string | null, number>();
    const parts: RatesSummary[] = [];
    for (let i = 0; i < SPAN[range]; i++) {
      const res = services.summaries.convertedExpensesByCategory(shiftMonths(from, i), currency, nowMs);
      parts.push(res);
      for (const row of res.totals) totals.set(row.categoryId, (totals.get(row.categoryId) ?? 0) + row.totalMinor);
    }
    const byCategory = [...totals.entries()].map(([categoryId, totalMinor]) => ({ categoryId, totalMinor })).sort((a, b) => b.totalMinor - a.totalMinor);
    const sum = byCategory.reduce((acc, r) => acc + r.totalMinor, 0);
    // Month-by-month bars always cover the last 6 months (or 12 for "Year") for context, converted like the rest.
    const barsFrom = shiftMonths(thisMonth, range === 'year' ? -11 : -5);
    const byMonth: { periodStart: string; expenseMinor: number }[] = [];
    for (let m = barsFrom; m <= thisMonth; m = shiftMonths(m, 1)) {
      const t = services.summaries.convertedMonthTotals(m, currency, nowMs);
      byMonth.push({ periodStart: m, expenseMinor: t.expenseMinor });
      parts.push(t);
    }
    return { byCategory, sum, byMonth, rates: mergeRates(parts) };
  }, [services, range, currency, from, thisMonth]);

  const data = q.data;
  const maxMonth = data ? Math.max(1, ...data.byMonth.map((m) => m.expenseMinor)) : 1;
  const title = range === 'month' ? `${monthName(thisMonth)}` : range === '3m' ? 'Last 3 months' : 'Last 12 months';

  return (
    <Page>
      <Header title="Summaries" onBack={() => router.back()} />
      <View style={{ paddingHorizontal: 20, paddingBottom: 8 }}>
        <Segmented label="Period" value={range} onChange={setRange} options={[{ key: 'month', label: 'Month' }, { key: '3m', label: '3 months' }, { key: 'year', label: 'Year' }]} />
      </View>
      {q.error ? (
        <ErrorNotice message={q.error} onRetry={q.reload} />
      ) : !data ? (
        <View style={{ paddingHorizontal: 20 }}><Skeleton height={80} /><Skeleton /><Skeleton /></View>
      ) : data.sum === 0 && data.rates.unconverted.count === 0 ? (
        <EmptyState title="No spending yet" body={range === 'month' ? `Nothing spent in ${monthName(thisMonth)} yet. Add an expense and it will show up here.` : 'Nothing spent in this period yet. Add an expense and it will show up here.'} />
      ) : (
        <ScrollView contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 24, gap: 12 }}>
          <T v="h2" accessibilityRole="header" style={{ fontSize: 17 }}>Spending by category</T>
          <T v="small">{`${title} · ${money(data.sum, currency)} total`}</T>
          <RatesStatusLabel rates={data.rates} reportingCurrency={currency} />
          <UnconvertedNote unconverted={data.rates.unconverted} />
          {data.byCategory.map((r) => {
            const pct = percentOf(r.totalMinor, data.sum);
            const name = base?.categoryName(r.categoryId) ?? 'Category';
            return (
              <View key={r.categoryId ?? 'none'} accessible accessibilityLabel={`${name}, ${money(r.totalMinor, currency)}, ${pct} percent of spending`} style={{ gap: 6 }}>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                  <T v="bodyMedium">{name}</T>
                  <T v="body"><T v="amount">{money(r.totalMinor, currency)}</T>{`  ${pct}%`}</T>
                </View>
                <ProgressBar percent={pct} label={`${pct} percent of spending`} />
              </View>
            );
          })}
          <T v="h2" accessibilityRole="header" style={{ fontSize: 17, marginTop: 12 }}>By month</T>
          <View style={{ flexDirection: 'row', alignItems: 'flex-end', height: 150, gap: 6 }}>
            {data.byMonth.map((m) => (
              <View
                key={m.periodStart} accessible accessibilityLabel={`${monthName(m.periodStart)} ${m.periodStart.slice(0, 4)}, ${money(m.expenseMinor, currency)} spent`}
                style={{ flex: 1, alignItems: 'center', justifyContent: 'flex-end', height: '100%' }}
              >
                {range !== 'year' ? <T style={{ fontSize: 10 }} numberOfLines={1} adjustsFontSizeToFit>{money(m.expenseMinor, currency)}</T> : null}
                <View style={{ width: '70%', height: `${Math.max(2, percentOf(m.expenseMinor, maxMonth) * 0.8)}%`, backgroundColor: m.periodStart === thisMonth ? colors.primary : ui.fieldBorder, borderRadius: 4, marginVertical: 2 }} />
                <T v="small" style={{ fontSize: 11 }}>{monthName(m.periodStart).slice(0, 3)}</T>
              </View>
            ))}
          </View>
        </ScrollView>
      )}
    </Page>
  );
}
