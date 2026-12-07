import React, { useCallback, useState } from 'react';
import { Pressable, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { AppText, Card, Divider, Icon, Row, Screen, palette } from '../../components';
import { useServices } from '../../providers';
import { money as formatMinor } from '../shared/format';
import type { Category, FlowKind } from '../../../contracts/services';
import { colors } from '../../theme';
import { currentPeriodStart, isIconName } from './categoryMeta';

function Segmented({ value, onChange }: { value: FlowKind; onChange: (v: FlowKind) => void }) {
  const opts: { v: FlowKind; label: string }[] = [{ v: 'expense', label: 'Expense' }, { v: 'income', label: 'Income' }];
  return (
    <View accessibilityRole="tablist" style={{ flexDirection: 'row', backgroundColor: palette.chipBg, borderRadius: 12, padding: 4 }}>
      {opts.map((o) => {
        const sel = o.v === value;
        return (
          <Pressable
            key={o.v}
            onPress={() => onChange(o.v)}
            accessibilityRole="tab"
            accessibilityState={{ selected: sel }}
            accessibilityLabel={o.label}
            style={{ flex: 1, minHeight: 44, borderRadius: 9, alignItems: 'center', justifyContent: 'center', backgroundColor: sel ? '#FFFFFF' : 'transparent', borderWidth: sel ? 1 : 0, borderColor: palette.divider }}
          >
            <AppText variant="label" tone={sel ? 'ink' : 'muted'} style={{ fontWeight: '600' }}>{o.label}</AppText>
          </Pressable>
        );
      })}
    </View>
  );
}

export function CategoriesScreen() {
  const router = useRouter();
  const services = useServices();
  const [kind, setKind] = useState<FlowKind>('expense');
  const [cats, setCats] = useState<Category[]>([]);
  const [budgets, setBudgets] = useState<Map<string, { amountMinor: number; currency: string }>>(new Map());
  const [showArchived, setShowArchived] = useState(false);
  const [error, setError] = useState(false);

  useFocusEffect(useCallback(() => {
    try {
      setCats(services.categories.list({ includeArchived: true }));
      const m = new Map<string, { amountMinor: number; currency: string }>();
      for (const p of services.budgets.listForMonth(currentPeriodStart())) {
        if (p.budget.categoryId) m.set(p.budget.categoryId, { amountMinor: p.budget.amountMinor, currency: p.budget.currency });
      }
      setBudgets(m);
      setError(false);
    } catch {
      setError(true);
    }
  }, [services]));

  const ofKind = cats.filter((c) => c.kind === kind);
  const live = ofKind.filter((c) => !c.isArchived);
  const archived = ofKind.filter((c) => c.isArchived);
  const roots = live.filter((c) => !c.parentId || !live.some((p) => p.id === c.parentId));
  const ordered: { cat: Category; depth: number }[] = [];
  for (const r of roots) {
    ordered.push({ cat: r, depth: 0 });
    for (const child of live.filter((c) => c.parentId === r.id)) ordered.push({ cat: child, depth: 1 });
  }

  const open = (id?: string) => router.push({ pathname: '/categories/edit', params: id ? { id } : { kind } });
  const leading = (c: Category) => {
    const tint = c.color ?? colors.primary;
    return (
      <View style={{ width: 36, height: 36, borderRadius: 18, backgroundColor: `${tint}26`, alignItems: 'center', justifyContent: 'center' }}>
        <Icon name={isIconName(c.icon) ? c.icon : 'tag'} size={18} />
      </View>
    );
  };

  return (
    <Screen title="Categories" onBack={() => router.back()} action={{ icon: 'plus', label: 'New category', onPress: () => open() }} scroll>
      <Segmented value={kind} onChange={setKind} />
      {error ? <AppText tone="danger" accessibilityRole="alert">Could not load your categories. Go back and try again.</AppText> : null}
      {ordered.length === 0 && !error ? (
        <Card padded>
          <AppText variant="bodyStrong">{`No ${kind} categories`}</AppText>
          <AppText variant="caption" tone="muted">Use the plus button to add one.</AppText>
        </Card>
      ) : (
        <Card>
          {ordered.map(({ cat, depth }, idx) => {
            const b = budgets.get(cat.id);
            return (
              <React.Fragment key={cat.id}>
                {idx > 0 ? <Divider /> : null}
                <View style={{ marginLeft: depth * 28 }}>
                  <Row
                    title={cat.name}
                    subtitle={b ? `Budget ${formatMinor(b.amountMinor, b.currency)}` : undefined}
                    leading={leading(cat)}
                    onPress={() => open(cat.id)}
                    accessibilityLabel={`${cat.name}${depth ? ', subcategory' : ''}${b ? `, budget ${formatMinor(b.amountMinor, b.currency)}` : ''}`}
                    accessibilityHint="Opens the category to edit it"
                  />
                </View>
              </React.Fragment>
            );
          })}
        </Card>
      )}
      <Pressable
        onPress={() => setShowArchived((v) => !v)}
        accessibilityRole="button"
        accessibilityLabel={`Archived categories, ${archived.length}`}
        accessibilityState={{ expanded: showArchived }}
        style={{ minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 8 }}
      >
        <AppText variant="label" tone="muted" style={{ flex: 1 }}>{`Archived (${archived.length})`}</AppText>
        <Icon name={showArchived ? 'down' : 'chevron'} size={20} />
      </Pressable>
      {showArchived && archived.length > 0 ? (
        <Card>
          {archived.map((c, idx) => (
            <React.Fragment key={c.id}>
              {idx > 0 ? <Divider /> : null}
              <Row title={c.name} subtitle="Archived" leading={leading(c)} />
            </React.Fragment>
          ))}
        </Card>
      ) : null}
    </Screen>
  );
}
