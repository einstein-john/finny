import React, { useCallback, useState } from 'react';
import { Pressable, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { useT } from '../../../i18n/react';
import { AppText, Card, Divider, Icon, Row, Screen } from '../../components';
import { useServices } from '../../providers';
import { money as formatMinor } from '../shared/format';
import type { Account } from '../../../contracts/services';
import { accountTypeMeta } from './accountMeta';

interface Item { account: Account; balanceMinor: number }

export function AccountsScreen() {
  const router = useRouter();
  const t = useT();
  const services = useServices();
  const [active, setActive] = useState<Item[]>([]);
  const [archived, setArchived] = useState<Account[]>([]);
  const [showArchived, setShowArchived] = useState(false);
  const [error, setError] = useState(false);

  useFocusEffect(useCallback(() => {
    try {
      const all = services.accounts.list({ includeArchived: true });
      setActive(all.filter((a) => !a.isArchived).map((account) => ({ account, balanceMinor: services.accounts.balanceMinor(account.id) })));
      setArchived(all.filter((a) => a.isArchived));
      setError(false);
    } catch {
      setError(true);
    }
  }, [services]));

  // One total per currency: amounts in different currencies are never added together.
  const totals = new Map<string, number>();
  for (const i of active) totals.set(i.account.currency, (totals.get(i.account.currency) ?? 0) + i.balanceMinor);

  return (
    <Screen
      title={t('accounts.title')}
      onBack={() => router.back()}
      action={{ icon: 'plus', label: t('accounts.new'), onPress: () => router.push('/accounts/form') }}
      scroll
    >
      {error ? <AppText tone="danger" accessibilityRole="alert">{t('accounts.loadError')}</AppText> : null}
      {active.length > 0 ? (
        <Card padded style={{ gap: 6 }}>
          {[...totals.entries()].map(([cur, minor]) => (
            <View key={cur} accessible accessibilityLabel={t('accounts.totalA11y', { currency: cur, amount: formatMinor(minor, cur) })} style={{ gap: 4 }}>
              <AppText variant="label" tone="muted">{t('accounts.total', { currency: cur })}</AppText>
              <AppText style={{ fontSize: 32, lineHeight: 38, fontWeight: '700', letterSpacing: -0.6 }}>{formatMinor(minor, cur)}</AppText>
            </View>
          ))}
          {totals.size > 1 ? <AppText variant="caption" tone="muted">{t('accounts.mixed')}</AppText> : null}
        </Card>
      ) : null}

      {active.length === 0 && !error ? (
        <Card padded>
          <AppText variant="bodyStrong">{t('accounts.empty.title')}</AppText>
          <AppText variant="caption" tone="muted">{t('accounts.empty.body')}</AppText>
        </Card>
      ) : (
        <Card>
          {active.map(({ account, balanceMinor }, idx) => {
            const meta = accountTypeMeta(account.type);
            return (
              <React.Fragment key={account.id}>
                {idx > 0 ? <Divider /> : null}
                <Row
                  title={account.name}
                  subtitle={t('accounts.row.subtitle', { type: t(meta.labelKey), currency: account.currency })}
                  leading={<Icon name={meta.icon} size={20} />}
                  value={formatMinor(balanceMinor, account.currency)}
                  onPress={() => router.push({ pathname: '/accounts/form', params: { id: account.id } })}
                  accessibilityLabel={t('accounts.row.a11y', { name: account.name, type: t(meta.labelKey), balance: formatMinor(balanceMinor, account.currency) })}
                  accessibilityHint={t('accounts.row.hint')}
                />
              </React.Fragment>
            );
          })}
        </Card>
      )}

      <Pressable
        onPress={() => setShowArchived((v) => !v)}
        accessibilityRole="button"
        accessibilityLabel={t('accounts.archived.a11y', { count: archived.length })}
        accessibilityState={{ expanded: showArchived }}
        style={{ minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 8 }}
      >
        <AppText variant="label" tone="muted" style={{ flex: 1 }}>{t('accounts.archived.toggle', { count: archived.length })}</AppText>
        <Icon name={showArchived ? 'down' : 'chevron'} size={20} />
      </Pressable>
      {showArchived && archived.length > 0 ? (
        <Card>
          {archived.map((a, idx) => (
            <React.Fragment key={a.id}>
              {idx > 0 ? <Divider /> : null}
              <Row title={a.name} subtitle={t('accounts.archived.subtitle', { type: t(accountTypeMeta(a.type).labelKey), currency: a.currency })} leading={<Icon name={accountTypeMeta(a.type).icon} size={20} />} />
            </React.Fragment>
          ))}
        </Card>
      ) : null}
    </Screen>
  );
}
