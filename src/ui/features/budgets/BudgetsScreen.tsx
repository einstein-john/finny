import React, { useState } from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import { useRouter } from 'expo-router';
import type { ConvertedBudgetProgress } from '../../../contracts/services';
import { useT } from '../../../i18n/react';
import type { TranslateFn } from '../../../i18n';
import { fonts, useTheme } from '../../theme';
import { useBaseData } from '../shared/base';
import { useServices } from '../shared/deps';
import { monthName, monthStartOf, monthYearLabel, money, percentOf, shiftMonths, todayISO } from '../shared/format';
import { mergeRates, RatesStatusLabel, UnconvertedNote } from '../shared/rates';
import { useFocusData } from '../shared/refresh';
import { ActionRow } from '../../components';
import { Card, EmptyState, ErrorNotice, Header, IconButton, Page, ProgressBar, Skeleton, T } from '../shared/ui';

function statusText(p: ConvertedBudgetProgress, t: TranslateFn): string {
  const cur = p.budget.currency;
  const pct = percentOf(p.spentMinor, p.budget.amountMinor);
  if (p.overBudget) return t('budgets.status.over', { amount: money(-p.remainingMinor, cur) });
  if (p.remainingMinor === 0) return t('budgets.status.full');
  return t('shared.percent', { percent: pct });
}

export function BudgetsScreen() {
  const { colors } = useTheme();
  const router = useRouter();
  const t = useT();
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
      <Header title={t('budgets.title')} large right={<IconButton label={t('budgets.set')} glyph="+" onPress={() => router.push({ pathname: '/budget/set', params: { month } })} />} />
      {q.error ? (
        <ErrorNotice message={q.error} onRetry={q.reload} />
      ) : !q.data ? (
        <View style={{ paddingHorizontal: 20 }}><Skeleton height={130} /><Skeleton /><Skeleton /></View>
      ) : list.length === 0 ? (
        <>
          <MonthBar month={month} onChange={setMonth} />
          <EmptyState title={t('budgets.empty.title')} body={t('budgets.empty.body')}>
            <ActionRow
              primary={{ label: t('budgets.set'), onPress: () => router.push({ pathname: '/budget/set', params: { month } }) }}
              secondary={{ label: t('budgets.askFinny'), onPress: () => router.push('/chat') }}
            />
          </EmptyState>
        </>
      ) : (
        <ScrollView contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 24, gap: 12 }}>
          <MonthBar month={month} onChange={setMonth} />
          <RatesStatusLabel rates={rates} />
          {overall ? (
            <Pressable accessibilityRole="button" accessibilityLabel={t(overall.unconverted.count > 0 ? 'budgets.a11y.overallUnconverted' : 'budgets.a11y.overall', {
                spent: money(overall.spentMinor, overall.budget.currency),
                total: money(overall.budget.amountMinor, overall.budget.currency),
                status: overall.overBudget ? t('budgets.status.over', { amount: money(-overall.remainingMinor, overall.budget.currency) }) : t('budgets.left', { amount: money(overall.remainingMinor, overall.budget.currency) }),
                currencies: overall.unconverted.currencies.join(', '),
              })} onPress={() => edit(overall)}>
              <Card style={{ gap: 10 }}>
                <T v="caption" style={{ color: colors.textMuted }}>{t('budgets.overall', { month: monthName(month) })}</T>
                <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 8 }}>
                  <T style={{ fontSize: 28, fontFamily: fonts.display }}>{money(overall.spentMinor, overall.budget.currency)}</T>
                  <T v="small">{t('budgets.of', { amount: money(overall.budget.amountMinor, overall.budget.currency) })}</T>
                </View>
                <ProgressBar
                  over={overall.overBudget} percent={percentOf(overall.spentMinor, overall.budget.amountMinor)}
                  label={t('budgets.progress.overall', { percent: percentOf(overall.spentMinor, overall.budget.amountMinor) })}
                />
                <T v="bodyMedium" style={{ color: overall.overBudget ? colors.danger : colors.ink }}>
                  {overall.overBudget ? `⚠ ${t('budgets.status.over', { amount: money(-overall.remainingMinor, overall.budget.currency) })}` : t('budgets.left', { amount: money(overall.remainingMinor, overall.budget.currency) })}
                </T>
                <UnconvertedNote unconverted={overall.unconverted} />
              </Card>
            </Pressable>
          ) : null}
          {categories.map((p) => {
            const pct = percentOf(p.spentMinor, p.budget.amountMinor);
            const name = base?.categoryName(p.budget.categoryId) ?? t('shared.field.category');
            const cur = p.budget.currency;
            return (
              <Pressable
                key={p.budget.id} accessibilityRole="button" onPress={() => edit(p)}
                accessibilityLabel={t(p.unconverted.count > 0 ? 'budgets.a11y.categoryUnconverted' : 'budgets.a11y.category', {
                  name, status: statusText(p, t), spent: money(p.spentMinor, cur), total: money(p.budget.amountMinor, cur), currencies: p.unconverted.currencies.join(', '),
                })}
                style={{ minHeight: 60, gap: 8, paddingVertical: 8 }}
              >
                <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                  <T v="bodyMedium" style={{ flex: 1 }}>{name}</T>
                  <T v="caption" style={{ color: p.overBudget ? colors.danger : colors.textMuted }}>{p.overBudget ? `⚠ ${statusText(p, t)}` : statusText(p, t)}</T>
                </View>
                <ProgressBar over={p.overBudget} percent={pct} label={t('budgets.progress.category', { percent: pct })} />
                <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                  <T v="caption">{t('budgets.spent', { amount: money(p.spentMinor, cur) })}</T>
                  <T v="small">{t('budgets.of', { amount: money(p.budget.amountMinor, cur) })}</T>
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
  const t = useT();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12 }}>
      <IconButton label={t('budgets.prevMonth')} glyph={'‹'} onPress={() => onChange(shiftMonths(month, -1))} />
      <T v="bodyMedium" style={{ flex: 1, textAlign: 'center' }} accessibilityLiveRegion="polite">{monthYearLabel(month)}</T>
      <IconButton label={t('budgets.nextMonth')} glyph={'›'} onPress={() => onChange(shiftMonths(month, 1))} />
    </View>
  );
}
