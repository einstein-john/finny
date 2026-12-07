import React, { useState } from 'react';
import { ScrollView, View } from 'react-native';
import { useT } from '../../../i18n/react';
import type { MessageKey } from '../../../i18n';
import type { BaseData } from '../shared/base';
import { BottomSheet, Btn, Chip, Field, T } from '../shared/ui';
import { customRangeError, DEFAULT_FILTERS, ListFilters, RangeKey } from './filters';

const RANGES: { key: RangeKey; labelKey: MessageKey }[] = [
  { key: 'this', labelKey: 'transactions.range.this' },
  { key: 'last', labelKey: 'transactions.range.last' },
  { key: 'custom', labelKey: 'transactions.range.custom' },
  { key: 'all', labelKey: 'transactions.range.all' },
];

/** Design: TransactionsFilter bottom sheet (date range, account, category, type; transfers included). */
export function FilterSheet({
  visible, value, base, onApply, onClose,
}: { visible: boolean; value: ListFilters; base: BaseData; onApply: (f: ListFilters) => void; onClose: () => void }) {
  const t = useT();
  const [draft, setDraft] = useState<ListFilters>(value);
  React.useEffect(() => { if (visible) setDraft(value); }, [visible, value]);
  const rangeError = customRangeError(draft);
  const set = (patch: Partial<ListFilters>) => setDraft((d) => ({ ...d, ...patch }));

  return (
    <BottomSheet visible={visible} title={t('transactions.filters')} onClose={onClose}>
      <ScrollView style={{ maxHeight: 520 }} keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 14 }}>
        <Section title={t('transactions.filter.dateRange')}>
          {RANGES.map((r) => <Chip key={r.key} label={t(r.labelKey)} selected={draft.range === r.key} onPress={() => set({ range: r.key })} />)}
        </Section>
        {draft.range === 'custom' ? (
          <View style={{ gap: 10 }}>
            <Field label={t('transactions.filter.from')} value={draft.customFrom} onChangeText={(text) => set({ customFrom: text })} placeholder="2026-11-01" autoCapitalize="none" keyboardType="numbers-and-punctuation" />
            <Field label={t('transactions.filter.to')} value={draft.customTo} onChangeText={(text) => set({ customTo: text })} placeholder="2026-11-30" autoCapitalize="none" keyboardType="numbers-and-punctuation" error={rangeError} />
          </View>
        ) : null}
        <Section title={t('shared.field.account')}>
          <Chip label={t('transactions.filter.all')} selected={draft.accountId === null} onPress={() => set({ accountId: null })} />
          {base.accounts.map((a) => <Chip key={a.id} label={a.name} selected={draft.accountId === a.id} onPress={() => set({ accountId: a.id })} />)}
        </Section>
        <Section title={t('shared.field.category')}>
          <Chip label={t('transactions.filter.all')} selected={draft.categoryId === null} onPress={() => set({ categoryId: null })} />
          {base.categories.map((c) => <Chip key={c.id} label={c.name} selected={draft.categoryId === c.id} onPress={() => set({ categoryId: c.id })} />)}
        </Section>
        <Section title={t('shared.field.type')}>
          <Chip label={t('transactions.filter.all')} selected={draft.kind === 'all'} onPress={() => set({ kind: 'all' })} />
          <Chip label={t('shared.kind.expense')} selected={draft.kind === 'expense'} onPress={() => set({ kind: 'expense' })} />
          <Chip label={t('shared.kind.income')} selected={draft.kind === 'income'} onPress={() => set({ kind: 'income' })} />
          <Chip label={t('shared.kind.transfer')} selected={draft.kind === 'transfer'} onPress={() => set({ kind: 'transfer' })} />
        </Section>
      </ScrollView>
      <View style={{ flexDirection: 'row', gap: 10, marginTop: 14 }}>
        <View style={{ flex: 1 }}><Btn title={t('transactions.filter.reset')} kind="secondary" onPress={() => setDraft(DEFAULT_FILTERS)} /></View>
        <View style={{ flex: 2 }}><Btn title={t('transactions.filter.apply')} disabled={!!rangeError} onPress={() => onApply(draft)} /></View>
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
