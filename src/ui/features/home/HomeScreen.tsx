import React from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import { useRouter } from 'expo-router';
import { colors, fonts } from '../../theme';
import { PendingRecurringBanner } from '../recurring';
import { TransactionRow, useBaseData } from '../shared/base';
import { useServices } from '../shared/deps';
import { monthName, monthStartOf, money, percentOf, todayISO } from '../shared/format';
import { mergeRates, RatesStatusLabel, UnconvertedNote } from '../shared/rates';
import { useFocusData } from '../shared/refresh';
import { UndoSnackbar } from '../shared/undo';
import { Btn, Card, EmptyState, ErrorNotice, Header, Page, ProgressBar, Skeleton, T } from '../shared/ui';

export function HomeScreen() {
  const router = useRouter();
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
      <Header title="Home" large />
      <View style={{ paddingHorizontal: 20 }}><PendingRecurringBanner /></View>
      {err ? (
        <ErrorNotice message={err} onRetry={() => { q.reload(); baseQ.reload(); }} />
      ) : !data || !base ? (
        <View style={{ paddingHorizontal: 20 }}><Skeleton height={150} /><Skeleton height={80} /><Skeleton /></View>
      ) : !data.anyTx ? (
        <EmptyState title="Nothing here yet" body="Add your first record and your month will show up here.">
          <Btn title="Type it in chat" onPress={() => router.push('/chat')} />
          <Btn title="Scan a receipt" kind="secondary" onPress={() => router.push('/receipt/scan')} />
          <Btn title="Add manually" kind="secondary" onPress={goAdd} />
        </EmptyState>
      ) : (
        <ScrollView contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 24, gap: 14 }}>
          <Card style={{ gap: 10 }}>
            {data.overall ? (
              <>
                <T v="caption" style={{ color: '#4A5A52' }}>
                  {data.overall.overBudget ? `Over budget in ${monthName(month)}` : `Remaining in ${monthName(month)}`}
                </T>
                <T
                  style={{ fontFamily: fonts.display, fontSize: 40, letterSpacing: -0.8, color: data.overall.overBudget ? colors.danger : colors.ink }}
                  accessibilityLabel={data.overall.overBudget
                    ? `Over budget by ${money(-data.overall.remainingMinor, budgetCur)}`
                    : `${money(data.overall.remainingMinor, budgetCur)} remaining`}
                >
                  {data.overall.overBudget ? `−${money(-data.overall.remainingMinor, budgetCur)}` : money(data.overall.remainingMinor, budgetCur)}
                </T>
                <ProgressBar
                  over={data.overall.overBudget}
                  percent={percentOf(data.overall.spentMinor, data.overall.budget.amountMinor)}
                  label={`${percentOf(data.overall.spentMinor, data.overall.budget.amountMinor)} percent of overall budget used`}
                />
                <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                  <T v="caption">{`Spent ${money(data.overall.spentMinor, budgetCur)}`}</T>
                  <T v="small">{`Budget ${money(data.overall.budget.amountMinor, budgetCur)}`}</T>
                </View>
              </>
            ) : (
              <>
                <T v="caption" style={{ color: '#4A5A52' }}>{`Spent in ${monthName(month)}`}</T>
                <T style={{ fontFamily: fonts.display, fontSize: 40, letterSpacing: -0.8 }}>{money(data.totals.expenseMinor, reporting)}</T>
                <T v="small">Set an overall monthly budget to see what&apos;s left.</T>
                <Btn title="Set a budget" kind="secondary" onPress={() => router.push('/budget/set')} />
              </>
            )}
          </Card>
          <View style={{ gap: 4 }}>
            <RatesStatusLabel rates={data.rates} reportingCurrency={reporting} />
            <UnconvertedNote unconverted={data.rates.unconverted} />
          </View>
          <View style={{ flexDirection: 'row', gap: 12 }}>
            <Card style={{ flex: 1, gap: 6, padding: 14 }}>
              <T v="caption" style={{ color: '#4A5A52' }}>{'↓ Income'}</T>
              <T style={{ fontFamily: fonts.bodySemi, fontSize: 20 }}>{money(data.totals.incomeMinor, reporting)}</T>
            </Card>
            <Card style={{ flex: 1, gap: 6, padding: 14 }}>
              <T v="caption" style={{ color: '#4A5A52' }}>{'↑ Expenses'}</T>
              <T style={{ fontFamily: fonts.bodySemi, fontSize: 20 }}>{money(data.totals.expenseMinor, reporting)}</T>
            </Card>
          </View>
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <View style={{ flex: 1 }}><Btn title="Scan" kind="secondary" icon={'▣'} onPress={() => router.push('/receipt/scan')} /></View>
            <View style={{ flex: 1 }}><Btn title="Ask Finny" kind="secondary" icon={'✎'} onPress={() => router.push('/chat')} /></View>
          </View>
          <View>
            <View style={{ flexDirection: 'row', alignItems: 'center' }}>
              <T v="h2" accessibilityRole="header" style={{ flex: 1, fontSize: 15 }}>Recent</T>
              <Pressable accessibilityRole="link" accessibilityLabel="See all transactions" onPress={() => router.push('/transactions')} style={{ minHeight: 44, justifyContent: 'center' }}>
                <T v="bodyMedium" style={{ color: colors.primaryDark, fontFamily: fonts.bodySemi, fontSize: 14 }}>See all</T>
              </Pressable>
            </View>
            {data.recent.map((tx) => (
              <TransactionRow key={tx.id} tx={tx} base={base} onPress={() => router.push(`/transaction/${tx.id}`)} />
            ))}
          </View>
          <Pressable
            accessibilityRole="link" accessibilityLabel="Open summaries" onPress={() => router.push('/summaries')}
            style={{ minHeight: 44, justifyContent: 'center' }}
          >
            <T v="bodyMedium" style={{ color: colors.primaryDark, fontFamily: fonts.bodySemi }}>{`View ${monthName(month)} summaries ›`}</T>
          </Pressable>
        </ScrollView>
      )}
      <UndoSnackbar />
    </Page>
  );
}
