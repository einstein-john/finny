import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { FlatList, Pressable, RefreshControl, TextInput, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import type { Transaction } from '../../../contracts/services';
import { colors, fonts } from '../../theme';
import { BaseData, TransactionRow, useBaseData } from '../shared/base';
import { useServices } from '../shared/deps';
import { dayHeader, todayISO } from '../shared/format';
import { useDataVersion } from '../shared/refresh';
import { UndoSnackbar } from '../shared/undo';
import { Btn, Chip, EmptyState, ErrorNotice, Glyph, Header, IconButton, Page, Skeleton, T, ui } from '../shared/ui';
import { FilterSheet } from './FilterSheet';
import { DEFAULT_FILTERS, hasActiveFilters, ListFilters, rangeLabel, toServiceFilter } from './filters';

const PAGE_SIZE = 30;

type Row =
  | { type: 'header'; key: string; label: string }
  | { type: 'tx'; key: string; tx: Transaction };

/** Groups an already date-ordered list into day headers + rows (flat, so FlatList can virtualise it). */
export function groupByDay(items: Transaction[], today: string): Row[] {
  const rows: Row[] = [];
  let lastDay = '';
  for (const tx of items) {
    if (tx.occurredOn !== lastDay) {
      lastDay = tx.occurredOn;
      rows.push({ type: 'header', key: `h-${tx.occurredOn}`, label: dayHeader(tx.occurredOn, today) });
    }
    rows.push({ type: 'tx', key: tx.id, tx });
  }
  return rows;
}

export function TransactionsScreen() {
  const router = useRouter();
  const services = useServices();
  const baseQ = useBaseData();
  const dataVersion = useDataVersion();
  const today = todayISO();

  const [filters, setFilters] = useState<ListFilters>(DEFAULT_FILTERS);
  const [searchText, setSearchText] = useState('');
  const [search, setSearch] = useState('');
  const [sheetOpen, setSheetOpen] = useState(false);
  const [items, setItems] = useState<Transaction[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [noRecordsAtAll, setNoRecordsAtAll] = useState(false);
  const loadingMore = useRef(false);

  // Debounce the search box so we do not query on every keystroke.
  useEffect(() => {
    const t = setTimeout(() => setSearch(searchText), 250);
    return () => clearTimeout(t);
  }, [searchText]);

  const filterKey = useMemo(() => JSON.stringify([filters, search]), [filters, search]);

  const loadFirst = useCallback(() => {
    try {
      const page = services.transactions.list(toServiceFilter(filters, search, today), { limit: PAGE_SIZE, offset: 0 });
      setItems(page);
      setHasMore(page.length === PAGE_SIZE);
      setError(null);
      // The default view is "this month": only show the first-run empty state if NO month has data.
      setNoRecordsAtAll(page.length === 0 && services.transactions.list({}, { limit: 1, offset: 0 }).length === 0);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Something went wrong');
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filterKey, services, dataVersion]);

  useFocusEffect(loadFirst);

  const loadMore = useCallback(() => {
    if (!hasMore || loadingMore.current) return;
    loadingMore.current = true;
    try {
      const page = services.transactions.list(toServiceFilter(filters, search, today), { limit: PAGE_SIZE, offset: items.length });
      setItems((prev) => [...prev, ...page]);
      setHasMore(page.length === PAGE_SIZE);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Something went wrong');
    } finally {
      loadingMore.current = false;
    }
  }, [hasMore, items.length, filters, search, services, today]);

  const rows = useMemo(() => groupByDay(items, today), [items, today]);
  const base = baseQ.data;
  const filtered = hasActiveFilters(filters) || search.trim().length > 0;
  const totallyEmpty = !loading && !error && items.length === 0 && !filtered && noRecordsAtAll;

  const openAdd = () => router.push('/transaction/new');

  return (
    <Page>
      <Header title="Transactions" large right={<IconButton label="Filters" glyph={'☰'} onPress={() => setSheetOpen(true)} />} />
      {totallyEmpty ? (
        <EmptyState title="No transactions yet" body="Add your first record. Type it in chat, scan a receipt, or enter it by hand.">
          <Btn title="Type it in chat" onPress={() => router.push('/chat')} />
          <Btn title="Scan a receipt" kind="secondary" onPress={() => router.push('/receipt/scan')} />
          <Btn title="Add manually" kind="secondary" onPress={openAdd} />
        </EmptyState>
      ) : (
        <>
          <View style={{ paddingHorizontal: 20, gap: 10, paddingBottom: 8 }}>
            <View style={{ justifyContent: 'center' }}>
              <View pointerEvents="none" style={{ position: 'absolute', left: 16, zIndex: 1 }}><Glyph size={18} color={ui.mutedText}>{'⌕'}</Glyph></View>
              <TextInput
                accessibilityLabel="Search" placeholder="Search merchant or note" placeholderTextColor={ui.mutedText}
                value={searchText} onChangeText={setSearchText} returnKeyType="search" autoCorrect={false}
                style={{
                  height: 48, borderRadius: 12, borderWidth: 1, borderColor: ui.fieldBorder, paddingLeft: 44, paddingRight: 16,
                  fontSize: 16, color: colors.ink, fontFamily: fonts.body,
                }}
              />
            </View>
            <FilterSummary filters={filters} base={base} today={today} onOpen={() => setSheetOpen(true)} />
          </View>
          {error ? (
            <ErrorNotice message={error} onRetry={loadFirst} />
          ) : loading ? (
            <View style={{ paddingHorizontal: 20 }}><Skeleton /><Skeleton /><Skeleton /></View>
          ) : rows.length === 0 ? (
            <EmptyState
              title={search.trim() ? 'No matches' : filtered ? 'Nothing matches' : 'Nothing this month'}
              body={search.trim() ? 'Try a different merchant or note.' : filtered ? 'No transactions fit these filters.' : 'No transactions in this month yet.'}
            >
              <Btn title={filtered ? 'Clear search and filters' : 'Show all time'} kind="secondary" onPress={() => { setFilters(filtered ? DEFAULT_FILTERS : { ...DEFAULT_FILTERS, range: 'all' }); setSearchText(''); setSearch(''); }} />
            </EmptyState>
          ) : (
            <FlatList
              data={rows}
              keyExtractor={(r) => r.key}
              contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 96 }}
              onEndReached={loadMore} onEndReachedThreshold={0.5}
              refreshControl={<RefreshControl refreshing={false} onRefresh={loadFirst} />}
              renderItem={({ item }) => item.type === 'header'
                ? <T v="label" accessibilityRole="header" style={{ marginTop: 12, marginBottom: 4 }}>{item.label}</T>
                : base ? <TransactionRow tx={item.tx} base={base} onPress={() => router.push(`/transaction/${item.tx.id}`)} /> : null}
            />
          )}
          <Pressable
            accessibilityRole="button" accessibilityLabel="Add transaction" onPress={openAdd}
            style={{
              position: 'absolute', right: 20, bottom: 20, width: 56, height: 56, borderRadius: 28,
              backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center', elevation: 4,
            }}
          >
            <Glyph size={30} color={colors.onPrimary}>+</Glyph>
          </Pressable>
        </>
      )}
      {base ? (
        <FilterSheet
          visible={sheetOpen} value={filters} base={base}
          onClose={() => setSheetOpen(false)} onApply={(f) => { setFilters(f); setSheetOpen(false); }}
        />
      ) : null}
      <UndoSnackbar />
    </Page>
  );
}

function FilterSummary({ filters, base, today, onOpen }: { filters: ListFilters; base: BaseData | undefined; today: string; onOpen: () => void }) {
  const accountLabel = filters.accountId ? base?.accountName(filters.accountId) ?? 'Account' : 'All accounts';
  const typeLabel = filters.categoryId
    ? base?.categoryName(filters.categoryId) ?? 'Category'
    : filters.kind === 'all' ? 'All types' : filters.kind === 'expense' ? 'Expenses' : filters.kind === 'income' ? 'Income' : 'Transfers'; // i18n-pending
  return (
    <View accessibilityRole="toolbar" style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
      <Chip label={rangeLabel(filters, today)} selected={filters.range !== 'all'} onPress={onOpen} accessibilityLabel={`Date range: ${rangeLabel(filters, today)}. Open filters`} />
      <Chip label={accountLabel} selected={filters.accountId !== null} onPress={onOpen} accessibilityLabel={`Account: ${accountLabel}. Open filters`} />
      <Chip label={typeLabel} selected={filters.categoryId !== null || filters.kind !== 'all'} onPress={onOpen} accessibilityLabel={`Type: ${typeLabel}. Open filters`} />
    </View>
  );
}
