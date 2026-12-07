import React, { useCallback, useState } from 'react';
import { Pressable, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { useT } from '../../../i18n/react';
import { AppText, Card, Divider, Icon, Row, Screen } from '../../components';
import { useServices } from '../../providers';
import { money as formatMinor } from '../shared/format';
import type { Category, FlowKind } from '../../../contracts/services';
import { useTheme } from '../../theme';
import { currentPeriodStart, isIconName } from './categoryMeta';

function Segmented({ value, onChange }: { value: FlowKind; onChange: (v: FlowKind) => void }) {
  const { colors } = useTheme();
  const t = useT();
  const opts: { v: FlowKind; label: string }[] = [{ v: 'expense', label: t('shared.kind.expense') }, { v: 'income', label: t('shared.kind.income') }];
  return (
    <View accessibilityRole="tablist" style={{ flexDirection: 'row', backgroundColor: colors.chipBg, borderRadius: 12, padding: 4 }}>
      {opts.map((o) => {
        const sel = o.v === value;
        return (
          <Pressable
            key={o.v}
            onPress={() => onChange(o.v)}
            accessibilityRole="tab"
            accessibilityState={{ selected: sel }}
            accessibilityLabel={o.label}
            style={{ flex: 1, minHeight: 44, borderRadius: 9, alignItems: 'center', justifyContent: 'center', backgroundColor: sel ? colors.surface : 'transparent', borderWidth: sel ? 1 : 0, borderColor: colors.divider }}
          >
            <AppText variant="label" tone={sel ? 'ink' : 'muted'} style={{ fontWeight: '600' }}>{o.label}</AppText>
          </Pressable>
        );
      })}
    </View>
  );
}

export function CategoriesScreen() {
  const { colors } = useTheme();
  const router = useRouter();
  const t = useT();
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
    <Screen title={t('categories.title')} onBack={() => router.back()} action={{ icon: 'plus', label: t('categories.new'), onPress: () => open() }} scroll>
      <Segmented value={kind} onChange={setKind} />
      {error ? <AppText tone="danger" accessibilityRole="alert">{t('categories.loadError')}</AppText> : null}
      {ordered.length === 0 && !error ? (
        <Card padded>
          <AppText variant="bodyStrong">{kind === 'income' ? t('categories.empty.income') : t('categories.empty.expense')}</AppText>
          <AppText variant="caption" tone="muted">{t('categories.empty.body')}</AppText>
        </Card>
      ) : (
        <Card>
          {ordered.map(({ cat, depth }, idx) => {
            const b = budgets.get(cat.id);
            return (
              <React.Fragment key={cat.id}>
                {idx > 0 ? <Divider /> : null}
                <View style={{ marginStart: depth * 28 }}>
                  <Row
                    title={cat.name}
                    subtitle={b ? t('categories.row.budget', { amount: formatMinor(b.amountMinor, b.currency) }) : undefined}
                    leading={leading(cat)}
                    onPress={() => open(cat.id)}
                    accessibilityLabel={t(
                      depth ? (b ? 'categories.row.a11ySubBudget' : 'categories.row.a11ySub') : (b ? 'categories.row.a11yBudget' : 'categories.row.a11y'),
                      { name: cat.name, amount: b ? formatMinor(b.amountMinor, b.currency) : '' },
                    )}
                    accessibilityHint={t('categories.row.hint')}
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
        accessibilityLabel={t('categories.archived.a11y', { count: archived.length })}
        accessibilityState={{ expanded: showArchived }}
        style={{ minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 8 }}
      >
        <AppText variant="label" tone="muted" style={{ flex: 1 }}>{t('categories.archived.toggle', { count: archived.length })}</AppText>
        <Icon name={showArchived ? 'down' : 'chevron'} size={20} />
      </Pressable>
      {showArchived && archived.length > 0 ? (
        <Card>
          {archived.map((c, idx) => (
            <React.Fragment key={c.id}>
              {idx > 0 ? <Divider /> : null}
              <Row title={c.name} subtitle={t('categories.archived.subtitle')} leading={leading(c)} />
            </React.Fragment>
          ))}
        </Card>
      ) : null}
    </Screen>
  );
}
