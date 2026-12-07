import React, { useCallback, useState } from 'react';
import { Pressable, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { AppText, Card, Divider, Icon, Row, Screen } from '../../components';
import { useServices } from '../../providers';
import { money as formatMinor } from '../shared/format';
import type { Account } from '../../../contracts/services';
import { accountTypeMeta } from './accountMeta';

interface Item { account: Account; balanceMinor: number }

export function AccountsScreen() {
  const router = useRouter();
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
      title="Accounts"
      onBack={() => router.back()}
      action={{ icon: 'plus', label: 'New account', onPress: () => router.push('/accounts/form') }}
      scroll
    >
      {error ? <AppText tone="danger" accessibilityRole="alert">Could not load your accounts. Go back and try again.</AppText> : null}
      {active.length > 0 ? (
        <Card padded style={{ gap: 6 }}>
          {[...totals.entries()].map(([cur, minor]) => (
            <View key={cur} accessible accessibilityLabel={`Total in ${cur}, ${formatMinor(minor, cur)}`} style={{ gap: 4 }}>
              <AppText variant="label" tone="muted">{`Total in ${cur}`}</AppText>
              <AppText style={{ fontSize: 32, lineHeight: 38, fontWeight: '700', letterSpacing: -0.6 }}>{formatMinor(minor, cur)}</AppText>
            </View>
          ))}
          {totals.size > 1 ? <AppText variant="caption" tone="muted">Accounts in different currencies are shown separately.</AppText> : null}
        </Card>
      ) : null}

      {active.length === 0 && !error ? (
        <Card padded>
          <AppText variant="bodyStrong">No accounts yet</AppText>
          <AppText variant="caption" tone="muted">Add an account to start tracking balances.</AppText>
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
                  subtitle={`${meta.label} · ${account.currency}`}
                  leading={<Icon name={meta.icon} size={20} />}
                  value={formatMinor(balanceMinor, account.currency)}
                  onPress={() => router.push({ pathname: '/accounts/form', params: { id: account.id } })}
                  accessibilityLabel={`${account.name}, ${meta.label}, balance ${formatMinor(balanceMinor, account.currency)}`}
                  accessibilityHint="Opens the account to edit it"
                />
              </React.Fragment>
            );
          })}
        </Card>
      )}

      <Pressable
        onPress={() => setShowArchived((v) => !v)}
        accessibilityRole="button"
        accessibilityLabel={`Archived accounts, ${archived.length}`}
        accessibilityState={{ expanded: showArchived }}
        style={{ minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 8 }}
      >
        <AppText variant="label" tone="muted" style={{ flex: 1 }}>{`Archived (${archived.length})`}</AppText>
        <Icon name={showArchived ? 'down' : 'chevron'} size={20} />
      </Pressable>
      {showArchived && archived.length > 0 ? (
        <Card>
          {archived.map((a, idx) => (
            <React.Fragment key={a.id}>
              {idx > 0 ? <Divider /> : null}
              <Row title={a.name} subtitle={`${accountTypeMeta(a.type).label} · ${a.currency} · Archived`} leading={<Icon name={accountTypeMeta(a.type).icon} size={20} />} />
            </React.Fragment>
          ))}
        </Card>
      ) : null}
    </Screen>
  );
}
