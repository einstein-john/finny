import React from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useT } from '../../../i18n/react';
import { fonts, useTheme } from '../../theme';
import { PendingRecurringBanner } from '../recurring';
import { TransactionRow, useBaseData } from '../shared/base';
import { useServices } from '../shared/deps';
import { monthName, monthStartOf, money, percentOf, todayISO } from '../shared/format';
import { mergeRates, RatesStatusLabel, UnconvertedNote } from '../shared/rates';
import { useFocusData } from '../shared/refresh';
import { UndoSnackbar } from '../shared/undo';
import { ActionRow } from '../../components';
import { Btn, Card, EmptyState, ErrorNotice, Header, Page, ProgressBar, Skeleton, T } from '../shared/ui';

export function HomeScreen() {
  const { colors } = useTheme();
  const router = useRouter();
  const t = useT();
  const services = useServices();
  const baseQ = useBaseData();
  const base = baseQ.data;
  const today = todayISO();
  const month = monthStartOf(today);
  const reporting = base?.reportingCurrency ?? 'USD';

  const q = useFocusData(() => {
    const nowMs = Date.now();
    const totals = services.summaries.convertedMonthTotals(month, reporting, nowMs);
    // The overall budget is shown in its own currency, with spending converted into it (ADR-012).
    const overall = services.budgets.listForMonthConverted(month, nowMs).find((p) => p.budget.categoryId === null);
    const recent = services.transactions.list({}, { limit: 5, offset: 0 });
    const anyTx = recent.length > 0 || services.transactions.list({}, { limit: 1, offset: 0 }).length > 0;
    const rates = mergeRates([totals, ...(overall ? [overall] : [])]);
    return { totals, overall, recent, anyTx, rates };
  }, [services, month, reporting]);

  const data = q.data;
  const err = q.error ?? baseQ.error;
  const goAdd = () => router.push('/transaction/new');
  const budgetCur = data?.overall?.budget.currency ?? reporting;

  return (
    <Page>
      <Header title={t('home.title')} large />
      <View style={{ paddingHorizontal: 20 }}><PendingRecurringBanner /></View>
      {err ? (
        <ErrorNotice message={err} onRetry={() => { q.reload(); baseQ.reload(); }} />
      ) : !data || !base ? (
        <View style={{ paddingHorizontal: 20 }}><Skeleton height={150} /><Skeleton height={80} /><Skeleton /></View>
      ) : !data.anyTx ? (
        <EmptyState title={t('home.empty.title')} body={t('home.empty.body')}>
          <Btn title={t('home.empty.chat')} onPress={() => router.push('/chat')} />
          <ActionRow
            balanced
            primary={{ label: t('home.empty.scan'), variant: 'secondary', onPress: () => router.push('/receipt/scan') }}
            secondary={{ label: t('home.empty.manual'), variant: 'secondary', onPress: goAdd }}
          />
        </EmptyState>
      ) : (
        <ScrollView contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 24, gap: 14 }}>
          <Card style={{ gap: 10 }}>
            {data.overall ? (
              <>
                <T v="caption" style={{ color: colors.textMuted }}>
                  {t(data.overall.overBudget ? 'home.over.label' : 'home.remaining.label', { month: monthName(month) })}
                </T>
                <T
                  style={{ fontFamily: fonts.display, fontSize: 40, letterSpacing: -0.8, color: data.overall.overBudget ? colors.danger : colors.ink }}
                  accessibilityLabel={data.overall.overBudget
                    ? t('home.over.a11y', { amount: money(-data.overall.remainingMinor, budgetCur) })
                    : t('home.remaining.a11y', { amount: money(data.overall.remainingMinor, budgetCur) })}
                >
                  {data.overall.overBudget ? `−${money(-data.overall.remainingMinor, budgetCur)}` : money(data.overall.remainingMinor, budgetCur)}
                </T>
                <ProgressBar
                  over={data.overall.overBudget}
                  percent={percentOf(data.overall.spentMinor, data.overall.budget.amountMinor)}
                  label={t('home.progress.a11y', { percent: percentOf(data.overall.spentMinor, data.overall.budget.amountMinor) })}
                />
                <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                  <T v="caption">{t('home.spent', { amount: money(data.overall.spentMinor, budgetCur) })}</T>
                  <T v="small">{t('home.budget', { amount: money(data.overall.budget.amountMinor, budgetCur) })}</T>
                </View>
              </>
            ) : (
              <>
                <T v="caption" style={{ color: colors.textMuted }}>{t('home.spentIn', { month: monthName(month) })}</T>
                <T style={{ fontFamily: fonts.display, fontSize: 40, letterSpacing: -0.8 }}>{money(data.totals.expenseMinor, reporting)}</T>
                <T v="small">{t('home.setBudget.hint')}</T>
                <Btn title={t('home.setBudget.action')} kind="secondary" onPress={() => router.push('/budget/set')} />
              </>
            )}
          </Card>
          <View style={{ gap: 4 }}>
            <RatesStatusLabel rates={data.rates} reportingCurrency={reporting} />
            <UnconvertedNote unconverted={data.rates.unconverted} />
          </View>
          <View style={{ flexDirection: 'row', gap: 12 }}>
            <Card style={{ flex: 1, gap: 6, padding: 14 }}>
              <T v="caption" style={{ color: colors.textMuted }}>{t('home.income')}</T>
              <T style={{ fontFamily: fonts.bodySemi, fontSize: 20 }}>{money(data.totals.incomeMinor, reporting)}</T>
            </Card>
            <Card style={{ flex: 1, gap: 6, padding: 14 }}>
              <T v="caption" style={{ color: colors.textMuted }}>{t('home.expenses')}</T>
              <T style={{ fontFamily: fonts.bodySemi, fontSize: 20 }}>{money(data.totals.expenseMinor, reporting)}</T>
            </Card>
          </View>
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <View style={{ flex: 1 }}><Btn title={t('home.scan')} kind="secondary" icon={'▣'} onPress={() => router.push('/receipt/scan')} /></View>
            <View style={{ flex: 1 }}><Btn title={t('home.askFinny')} kind="secondary" icon={'✎'} onPress={() => router.push('/chat')} /></View>
          </View>
          <View>
            <View style={{ flexDirection: 'row', alignItems: 'center' }}>
              <T v="h2" accessibilityRole="header" style={{ flex: 1, fontSize: 15 }}>{t('home.recent')}</T>
              <Pressable accessibilityRole="link" accessibilityLabel={t('home.seeAll.a11y')} onPress={() => router.push('/transactions')} style={{ minHeight: 44, justifyContent: 'center' }}>
                <T v="bodyMedium" style={{ color: colors.primaryDark, fontFamily: fonts.bodySemi, fontSize: 14 }}>{t('home.seeAll')}</T>
              </Pressable>
            </View>
            {data.recent.map((tx) => (
              <TransactionRow key={tx.id} tx={tx} base={base} onPress={() => router.push(`/transaction/${tx.id}`)} />
            ))}
          </View>
          <Pressable
            accessibilityRole="link" accessibilityLabel={t('home.summaries.a11y')} onPress={() => router.push('/summaries')}
            style={{ minHeight: 44, justifyContent: 'center' }}
          >
            <T v="bodyMedium" style={{ color: colors.primaryDark, fontFamily: fonts.bodySemi }}>{t('home.summaries.link', { month: monthName(month) })}</T>
          </Pressable>
        </ScrollView>
      )}
      <UndoSnackbar />
    </Page>
  );
}
