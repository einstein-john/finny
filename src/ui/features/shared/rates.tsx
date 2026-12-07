import React from 'react';
import { View } from 'react-native';
import type { RatesStatus } from '../../../contracts/rates';
import type { Services, UnconvertedBucket } from '../../../contracts/services';
import { isSupportedCurrency } from '../../../domain/currency';
import { useT } from '../../../i18n/react';
import { useTheme } from '../../theme';
import { ratesLabel } from './format';
import { T } from './ui';

export const REPORTING_CURRENCY_KEY = 'reporting_currency';

/** Reporting currency: the stored setting when it is a supported currency, else the default account's currency. */
export function readReportingCurrency(services: Services, fallback: string): string {
  const stored = services.settings.get<string>(REPORTING_CURRENCY_KEY);
  return stored && isSupportedCurrency(stored) ? stored : fallback;
}

export interface RatesSummary {
  ratesStatus: RatesStatus;
  oldestRateDate: string | null;
  unconverted: UnconvertedBucket;
}

const SEVERITY: Record<RatesStatus, number> = { fresh: 0, last_known: 1, old: 2, manual: 3, none: 4 };

/** Merges several service results into one label: the worst status, the oldest date, the union of unconverted currencies. */
export function mergeRates(parts: readonly RatesSummary[]): RatesSummary {
  let status: RatesStatus = 'fresh';
  let oldest: string | null = null;
  let count = 0;
  const currencies = new Set<string>();
  for (const p of parts) {
    if (SEVERITY[p.ratesStatus] > SEVERITY[status]) status = p.ratesStatus;
    if (p.oldestRateDate !== null && (oldest === null || p.oldestRateDate < oldest)) oldest = p.oldestRateDate;
    count += p.unconverted.count;
    p.unconverted.currencies.forEach((c) => currencies.add(c));
  }
  return { ratesStatus: status, oldestRateDate: oldest, unconverted: { count, currencies: [...currencies].sort() } };
}

/**
 * Compact rates-status label (fresh / last known <date> / old / manual / none). Hidden when nothing was converted
 * and nothing is missing, so single-currency users never see it.
 */
export function RatesStatusLabel({ rates, reportingCurrency }: { rates: RatesSummary; reportingCurrency?: string }) {
  const { colors } = useTheme();
  const t = useT();
  if (rates.ratesStatus === 'fresh' && rates.oldestRateDate === null && rates.unconverted.count === 0) return null;
  const label = ratesLabel(rates.ratesStatus, rates.oldestRateDate);
  const text = reportingCurrency ? t('shared.rates.withCurrency', { label, currency: reportingCurrency }) : label;
  const warn = rates.ratesStatus === 'old' || rates.ratesStatus === 'none';
  return (
    <T
      v="small" accessibilityLabel={t('shared.rates.a11y', { text })}
      style={warn ? { color: colors.warning } : undefined}
    >
      {`${warn ? '⚠ ' : ''}${text}`}
    </T>
  );
}

/** Lists currencies that have no rate. These amounts are left out of the totals, never counted as zero. */
export function UnconvertedNote({ unconverted }: { unconverted: UnconvertedBucket }) {
  const { colors } = useTheme();
  const t = useT();
  if (unconverted.count === 0) return null;
  const text = t('shared.unconverted', { count: unconverted.count, currencies: unconverted.currencies.join(', ') });
  return (
    <View accessibilityRole="alert" accessibilityLabel={text}>
      <T v="small" style={{ color: colors.warning }}>{`⚠ ${text}`}</T>
    </View>
  );
}
