import React from 'react';
import { useRouter } from 'expo-router';
import { useT } from '../../../i18n/react';
import { Icon, Row, palette } from '../../components';
import { useServices } from '../shared/deps';
import { useFocusData } from '../shared/refresh';

/** Settings list entry for recurring transactions. Place it inside a Settings <Card> section. */
export function RecurringSettingsRow() {
  const router = useRouter();
  const t = useT();
  const services = useServices();
  const { data } = useFocusData(() => services.recurring.list().length, [services]);
  const subtitle = data === undefined || data === 0 ? t('recurring.row.none') : t('recurring.row.subtitle', { count: data });
  return (
    <Row
      leading={<Icon name="recurring" size={22} color={palette.deep} />}
      title={t('recurring.title')} subtitle={subtitle} onPress={() => router.push('/recurring')}
      accessibilityLabel={`${t('recurring.title')}, ${subtitle}`}
    />
  );
}
