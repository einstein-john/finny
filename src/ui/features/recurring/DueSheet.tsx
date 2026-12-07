import React, { useState } from 'react';
import { View } from 'react-native';
import type { PendingOccurrence } from '../../../contracts/services';
import { getDeviceLocaleTag } from '../../../i18n';
import { formatDate } from '../../../i18n/format';
import { useT } from '../../../i18n/react';
import { AppText, Button, Divider, Sheet } from '../../components';
import { useBaseData } from '../shared/base';
import { useServices } from '../shared/deps';
import { money } from '../shared/format';
import { notifyDataChanged } from '../shared/refresh';
import { ruleTitle } from './recurringDisplay';
import { useAutoPostPaused } from './recurringStore';
import { namesFrom } from './useRecurringNames';

/** Review sheet for pending occurrences: Post creates the transaction, Skip leaves it out. */
export function DueSheet({
  visible, items, onClose,
}: { visible: boolean; items: readonly PendingOccurrence[]; onClose: () => void }) {
  const t = useT();
  const services = useServices();
  const base = useBaseData().data;
  const paused = useAutoPostPaused();
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState(false);

  const act = (o: PendingOccurrence, action: 'post' | 'skip') => {
    if (busyId) return;
    setBusyId(o.id);
    setError(false);
    try {
      const res = action === 'post' ? services.recurring.postOccurrence(o.id) : services.recurring.skipOccurrence(o.id);
      if (!res.ok && res.reason !== 'not_pending') setError(true);
    } catch {
      setError(true);
    } finally {
      setBusyId(null);
      notifyDataChanged(); // callers reload on the data-version bump, so the list shrinks
    }
  };

  const names = base ? namesFrom(base) : null;
  return (
    <Sheet visible={visible} title={t('recurring.due.title')} onClose={onClose}>
      <View style={{ paddingHorizontal: 20, paddingBottom: 12, gap: 10 }}>
        <AppText variant="caption" tone="muted">{t('recurring.due.intro')}</AppText>
        {paused ? <AppText variant="caption" tone="danger" accessibilityRole="alert">{t('recurring.due.paused')}</AppText> : null}
        {error ? <AppText variant="label" tone="danger" accessibilityRole="alert" accessibilityLiveRegion="polite">{t('recurring.due.error')}</AppText> : null}
        {items.length === 0 ? <AppText variant="body" tone="muted">{t('recurring.due.empty')}</AppText> : null}
        {items.map((o, i) => {
          const name = names ? ruleTitle(o.rule, names, t) : '';
          const amount = money(o.rule.amountMinor, o.rule.currency);
          const charged = o.rule.accountAmountMinor !== null && base
            ? t('recurring.charged', { amount: money(o.rule.accountAmountMinor, base.accountCurrency(o.rule.accountId) ?? o.rule.currency) })
            : null;
          const due = t('recurring.due.dueOn', { date: formatDate(o.dueOn, getDeviceLocaleTag()) });
          return (
            <React.Fragment key={o.id}>
              {i > 0 ? <Divider /> : null}
              <View style={{ gap: 8 }}>
                <View accessible accessibilityLabel={`${name}, ${amount}${charged ? `, ${charged}` : ''}, ${due}`}>
                  <AppText variant="bodyStrong">{name}</AppText>
                  <AppText variant="caption" tone="muted">{due}</AppText>
                  <AppText variant="bodyStrong">{amount}</AppText>
                  {charged ? <AppText variant="caption" tone="muted">{charged}</AppText> : null}
                </View>
                <View style={{ flexDirection: 'row', gap: 10 }}>
                  <Button
                    style={{ flex: 1 }} label={t('recurring.due.post')} disabled={busyId !== null}
                    accessibilityLabel={t('recurring.due.post.a11y', { name, amount })} onPress={() => act(o, 'post')}
                  />
                  <Button
                    style={{ flex: 1 }} variant="secondary" label={t('recurring.due.skip')} disabled={busyId !== null}
                    accessibilityLabel={t('recurring.due.skip.a11y', { name, amount })} onPress={() => act(o, 'skip')}
                  />
                </View>
              </View>
            </React.Fragment>
          );
        })}
        <Button variant="ghost" label={t('recurring.close')} onPress={onClose} />
      </View>
    </Sheet>
  );
}
