import React, { useState } from 'react';
import { ScrollView, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useT } from '../../../i18n/react';
import { useTheme } from '../../theme';
import { useBaseData } from '../shared/base';
import { useServices } from '../shared/deps';
import { monthName, monthShortName, monthStartOf, monthYearLabel, money, percentOf, shiftMonths, todayISO } from '../shared/format';
import { mergeRates, RatesStatusLabel, RatesSummary, UnconvertedNote } from '../shared/rates';
import { useFocusData } from '../shared/refresh';
import { EmptyState, ErrorNotice, Header, Page, ProgressBar, Segmented, Skeleton, T } from '../shared/ui';

type Range = 'month' | '3m' | 'year';
const SPAN: Record<Range, number> = { month: 1, '3m': 3, year: 12 };

export function SummariesScreen() {
  const { colors } = useTheme();
  const router = useRouter();
  const t = useT();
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
      const totalsForMonth = services.summaries.convertedMonthTotals(m, currency, nowMs);
      byMonth.push({ periodStart: m, expenseMinor: totalsForMonth.expenseMinor });
      parts.push(totalsForMonth);
    }
    return { byCategory, sum, byMonth, rates: mergeRates(parts) };
  }, [services, range, currency, from, thisMonth]);

  const data = q.data;
  const maxMonth = data ? Math.max(1, ...data.byMonth.map((m) => m.expenseMinor)) : 1;
  const title = range === 'month' ? monthName(thisMonth) : range === '3m' ? t('summaries.last3') : t('summaries.last12');

  return (
    <Page>
      <Header title={t('summaries.title')} onBack={() => router.back()} />
      <View style={{ paddingHorizontal: 20, paddingBottom: 8 }}>
        <Segmented label={t('summaries.period')} value={range} onChange={setRange} options={[{ key: 'month', label: t('summaries.range.month') }, { key: '3m', label: t('summaries.range.3m') }, { key: 'year', label: t('summaries.range.year') }]} />
      </View>
      {q.error ? (
        <ErrorNotice message={q.error} onRetry={q.reload} />
      ) : !data ? (
        <View style={{ paddingHorizontal: 20 }}><Skeleton height={80} /><Skeleton /><Skeleton /></View>
      ) : data.sum === 0 && data.rates.unconverted.count === 0 ? (
        <EmptyState title={t('summaries.empty.title')} body={range === 'month' ? t('summaries.empty.bodyMonth', { month: monthName(thisMonth) }) : t('summaries.empty.bodyPeriod')} />
      ) : (
        <ScrollView contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 24, gap: 12 }}>
          <T v="h2" accessibilityRole="header" style={{ fontSize: 17 }}>{t('summaries.byCategory')}</T>
          <T v="small">{t('summaries.total', { period: title, amount: money(data.sum, currency) })}</T>
          <RatesStatusLabel rates={data.rates} reportingCurrency={currency} />
          <UnconvertedNote unconverted={data.rates.unconverted} />
          {data.byCategory.map((r) => {
            const pct = percentOf(r.totalMinor, data.sum);
            const name = base?.categoryName(r.categoryId) ?? t('shared.field.category');
            return (
              <View key={r.categoryId ?? 'none'} accessible accessibilityLabel={t('summaries.itemA11y', { name, amount: money(r.totalMinor, currency), percent: pct })} style={{ gap: 6 }}>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                  <T v="bodyMedium">{name}</T>
                  <T v="body"><T v="amount">{money(r.totalMinor, currency)}</T>{`  ${t('shared.percent', { percent: pct })}`}</T>
                </View>
                <ProgressBar percent={pct} label={t('summaries.percentOfSpending', { percent: pct })} />
              </View>
            );
          })}
          <T v="h2" accessibilityRole="header" style={{ fontSize: 17, marginTop: 12 }}>{t('summaries.byMonth')}</T>
          <View style={{ flexDirection: 'row', alignItems: 'flex-end', height: 150, gap: 6 }}>
            {data.byMonth.map((m) => (
              <View
                key={m.periodStart} accessible accessibilityLabel={t('summaries.monthA11y', { month: monthYearLabel(m.periodStart), amount: money(m.expenseMinor, currency) })}
                style={{ flex: 1, alignItems: 'center', justifyContent: 'flex-end', height: '100%' }}
              >
                {range !== 'year' ? <T style={{ fontSize: 10 }} numberOfLines={1} adjustsFontSizeToFit>{money(m.expenseMinor, currency)}</T> : null}
                <View style={{ width: '70%', height: `${Math.max(2, percentOf(m.expenseMinor, maxMonth) * 0.8)}%`, backgroundColor: m.periodStart === thisMonth ? colors.primary : colors.fieldBorder, borderRadius: 4, marginVertical: 2 }} />
                <T v="small" style={{ fontSize: 11 }}>{monthShortName(m.periodStart)}</T>
              </View>
            ))}
          </View>
        </ScrollView>
      )}
    </Page>
  );
}
