import React from 'react';
import { Switch, View } from 'react-native';
import { useRouter } from 'expo-router';
import type { RecurringRule } from '../../../contracts/services';
import { dueDatesBetween } from '../../../domain/recurrence';
import { getDeviceLocaleTag } from '../../../i18n';
import { formatDate } from '../../../i18n/format';
import { useT } from '../../../i18n/react';
import { AppText, Button, Card, Divider, Row, Screen } from '../../components';
import { useTheme } from '../../theme';
import { useBaseData } from '../shared/base';
import { useServices } from '../shared/deps';
import { money, shiftDays, todayISO } from '../shared/format';
import { notifyDataChanged, useFocusData } from '../shared/refresh';
import { PendingRecurringBanner } from './PendingRecurringBanner';
import { ruleTitle, scheduleLabel } from './recurringDisplay';
import { namesFrom } from './useRecurringNames';

const fmt = (iso: string) => formatDate(iso, getDeviceLocaleTag());

export function RecurringScreen() {
  const { colors } = useTheme();
  const router = useRouter();
  const t = useT();
  const services = useServices();
  const baseQ = useBaseData();
  const today = todayISO();

  const q = useFocusData(() => {
    const rules = services.recurring.list({ includeInactive: true });
    const upcoming = services.recurring.upcoming(rules.filter((r) => r.isActive), today, shiftDays(today, 30));
    return { rules, upcoming };
  }, [services, today]);

  const [toggleError, setToggleError] = React.useState(false);
  const back = () => router.back();
  const addButton = <Button label={t('recurring.add')} onPress={() => router.push('/recurring/form')} />;

  if (q.error || baseQ.error) {
    return (
      <Screen navTitle={t('recurring.title')} onBack={back} scroll>
        <AppText variant="label" tone="danger" accessibilityRole="alert">{t('recurring.loadError')}</AppText>
        <Button variant="secondary" label={t('retry')} onPress={() => { q.reload(); baseQ.reload(); }} />
      </Screen>
    );
  }
  if (!q.data || !baseQ.data) {
    return <Screen navTitle={t('recurring.title')} onBack={back}><AppText variant="body" tone="muted" accessibilityLiveRegion="polite">…</AppText></Screen>;
  }
  const { rules, upcoming } = q.data;
  const base = baseQ.data;
  const names = namesFrom(base);

  const nextDue = (r: RecurringRule): string | null => {
    if (!r.isActive) return null;
    return dueDatesBetween(r, today, '9999-12-31', 1)[0] ?? null;
  };
  const toggle = (r: RecurringRule, isActive: boolean) => {
    setToggleError(false);
    try {
      const res = services.recurring.update(r.id, { isActive });
      if (!res.ok) setToggleError(true);
    } catch {
      setToggleError(true);
    }
    notifyDataChanged();
    q.reload();
  };

  if (rules.length === 0) {
    return (
      <Screen navTitle={t('recurring.title')} onBack={back} footer={addButton}>
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 10, paddingHorizontal: 12 }}>
          <AppText variant="heading" accessibilityRole="header" align="center">{t('recurring.empty.title')}</AppText>
          <AppText variant="body" tone="muted" align="center">{t('recurring.empty.body')}</AppText>
        </View>
      </Screen>
    );
  }

  return (
    <Screen navTitle={t('recurring.title')} onBack={back} scroll footer={addButton}>
      <PendingRecurringBanner />
      {toggleError ? <AppText variant="label" tone="danger" accessibilityRole="alert" accessibilityLiveRegion="polite">{t('recurring.rule.toggleError')}</AppText> : null}

      <View style={{ gap: 8 }}>
        <AppText variant="overline" tone="muted" accessibilityRole="header">{t('recurring.section.rules')}</AppText>
        <Card>
          {rules.map((r, i) => {
            const title = ruleTitle(r, names, t);
            const next = nextDue(r);
            const ended = r.endOn !== null && r.endOn < today;
            const state = !r.isActive ? t('recurring.rule.paused') : ended ? t('recurring.rule.ended') : next ? t('recurring.rule.next', { date: fmt(next) }) : undefined;
            const amount = money(r.amountMinor, r.currency);
            const subtitle = [base.accountName(r.accountId), scheduleLabel(r, t), r.autoPost ? t('recurring.rule.auto') : null].filter(Boolean).join(' · ');
            return (
              <React.Fragment key={r.id}>
                {i > 0 ? <Divider /> : null}
                <Row
                  title={title} subtitle={subtitle} value={amount} valueSecondary={state}
                  onPress={() => router.push({ pathname: '/recurring/form', params: { id: r.id } })}
                  accessibilityLabel={[title, amount, subtitle, state].filter(Boolean).join(', ')}
                  trailing={
                    <Switch
                      value={r.isActive} onValueChange={(v) => toggle(r, v)}
                      trackColor={{ true: colors.primary, false: colors.fieldBorder }}
                      accessibilityLabel={t('recurring.rule.toggle', { name: title })}
                      accessibilityState={{ checked: r.isActive }}
                    />
                  }
                />
              </React.Fragment>
            );
          })}
        </Card>
      </View>

      <View style={{ gap: 8 }}>
        <AppText variant="overline" tone="muted" accessibilityRole="header">{t('recurring.section.upcoming')}</AppText>
        {upcoming.length === 0 ? (
          <AppText variant="body" tone="muted">{t('recurring.upcoming.empty')}</AppText>
        ) : (
          <Card>
            {upcoming.map((u, i) => (
              <React.Fragment key={`${u.ruleId}:${u.dueOn}`}>
                {i > 0 ? <Divider /> : null}
                <Row title={ruleTitle(u.rule, names, t)} subtitle={fmt(u.dueOn)} value={money(u.rule.amountMinor, u.rule.currency)} />
              </React.Fragment>
            ))}
          </Card>
        )}
      </View>
    </Screen>
  );
}
