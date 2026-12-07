import React from 'react';
import { useRouter } from 'expo-router';
import { useT } from '../../../i18n/react';
import { Icon, Row } from '../../components';
import { useServices } from '../shared/deps';
import { useFocusData } from '../shared/refresh';
import { RATES_MODE_SETTING, currentReportingCurrency, parseRatesMode } from './ratesSettings';
import { useTheme } from '../../theme';

/** Settings list entry for reporting currency and exchange rates. Place it inside a Settings <Card> section. */
export function RatesSettingsRow() {
  const { colors } = useTheme();
  const router = useRouter();
  const t = useT();
  const services = useServices();
  const { data } = useFocusData(() => ({
    currency: currentReportingCurrency(services),
    mode: parseRatesMode(services.settings.get<unknown>(RATES_MODE_SETTING)),
  }), [services]);
  const subtitle = data ? t(data.mode === 'manual' ? 'rates.row.manual' : 'rates.row.auto', { currency: data.currency }) : undefined;
  return (
    <Row
      leading={<Icon name="rates" size={22} color={colors.icon} />}
      title={t('rates.title')} subtitle={subtitle} onPress={() => router.push('/rates')}
      accessibilityLabel={subtitle ? `${t('rates.title')}, ${subtitle}` : t('rates.title')}
    />
  );
}
