import React, { useState } from 'react';
import { ScrollView, View } from 'react-native';
import type { BaseData } from '../shared/base';
import { BottomSheet, Btn, Chip, Field, T } from '../shared/ui';
import { customRangeError, DEFAULT_FILTERS, ListFilters, RangeKey } from './filters';

const RANGES: { key: RangeKey; label: string }[] = [
  { key: 'this', label: 'This month' },
  { key: 'last', label: 'Last month' },
  { key: 'custom', label: 'Custom' },
  { key: 'all', label: 'All time' },
];

/** Design: TransactionsFilter bottom sheet (date range, account, category, type; transfers included). */
export function FilterSheet({
  visible, value, base, onApply, onClose,
}: { visible: boolean; value: ListFilters; base: BaseData; onApply: (f: ListFilters) => void; onClose: () => void }) {
  const [draft, setDraft] = useState<ListFilters>(value);
  React.useEffect(() => { if (visible) setDraft(value); }, [visible, value]);
  const rangeError = customRangeError(draft);
  const set = (patch: Partial<ListFilters>) => setDraft((d) => ({ ...d, ...patch }));

  return (
    <BottomSheet visible={visible} title="Filters" onClose={onClose}>
      <ScrollView style={{ maxHeight: 520 }} keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 14 }}>
        <Section title="Date range">
          {RANGES.map((r) => <Chip key={r.key} label={r.label} selected={draft.range === r.key} onPress={() => set({ range: r.key })} />)}
        </Section>
        {draft.range === 'custom' ? (
          <View style={{ gap: 10 }}>
            <Field label="From (YYYY-MM-DD)" value={draft.customFrom} onChangeText={(t) => set({ customFrom: t })} placeholder="2026-11-01" autoCapitalize="none" keyboardType="numbers-and-punctuation" />
            <Field label="To (YYYY-MM-DD)" value={draft.customTo} onChangeText={(t) => set({ customTo: t })} placeholder="2026-11-30" autoCapitalize="none" keyboardType="numbers-and-punctuation" error={rangeError} />
          </View>
        ) : null}
        <Section title="Account">
          <Chip label="All" selected={draft.accountId === null} onPress={() => set({ accountId: null })} />
          {base.accounts.map((a) => <Chip key={a.id} label={a.name} selected={draft.accountId === a.id} onPress={() => set({ accountId: a.id })} />)}
        </Section>
        <Section title="Category">
          <Chip label="All" selected={draft.categoryId === null} onPress={() => set({ categoryId: null })} />
          {base.categories.map((c) => <Chip key={c.id} label={c.name} selected={draft.categoryId === c.id} onPress={() => set({ categoryId: c.id })} />)}
        </Section>
        <Section title="Type">
          <Chip label="All" selected={draft.kind === 'all'} onPress={() => set({ kind: 'all' })} />
          <Chip label="Expense" selected={draft.kind === 'expense'} onPress={() => set({ kind: 'expense' })} />
          <Chip label="Income" selected={draft.kind === 'income'} onPress={() => set({ kind: 'income' })} />
          <Chip label="Transfer" selected={draft.kind === 'transfer'} onPress={() => set({ kind: 'transfer' })} />{/* i18n-pending */}
        </Section>
      </ScrollView>
      <View style={{ flexDirection: 'row', gap: 10, marginTop: 14 }}>
        <View style={{ flex: 1 }}><Btn title="Reset" kind="secondary" onPress={() => setDraft(DEFAULT_FILTERS)} /></View>
        <View style={{ flex: 2 }}><Btn title="Show transactions" disabled={!!rangeError} onPress={() => onApply(draft)} /></View>
      </View>
    </BottomSheet>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <View style={{ gap: 8 }}>
      <T v="label" accessibilityRole="header">{title}</T>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>{children}</View>
    </View>
  );
}
