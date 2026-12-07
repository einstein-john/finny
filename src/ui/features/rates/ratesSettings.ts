import type { RatesMode } from '../../../contracts/rates';
import type { Services } from '../../../contracts/services';
import { enabledCurrencies, isSupportedCurrency } from '../../../domain/currency';

/** app_settings keys. `reporting_currency` is shared with the summary screens (see shared/rates.tsx). */
export const REPORTING_CURRENCY_SETTING = 'reporting_currency';
export const RATES_MODE_SETTING = 'rates_mode';

export const MAX_RATE_DECIMALS = 8;
/** Integer digits allowed in a manual rate. Matches the provider's plausibility ceiling (1e12). */
export const MAX_RATE_INTEGER_DIGITS = 12;

/** Anything stored that is not 'manual' means automatic (the ADR-012 default). */
export function parseRatesMode(stored: unknown): RatesMode {
  return stored === 'manual' ? 'manual' : 'auto';
}

export type ManualRateError = 'empty' | 'format' | 'positive' | 'decimals' | 'tooLarge';
export type ManualRateResult = { ok: true; rate: string } | { ok: false; error: ManualRateError };

/**
 * Manual rate text -> canonical decimal string (the form src/services stores). Pure string handling, no floats.
 * Accepts one decimal separator, '.' or ',' (a rate has no thousands grouping, so "1,5" means 1.5).
 */
export function parseManualRate(text: string): ManualRateResult {
  const trimmed = text.trim();
  if (trimmed === '') return { ok: false, error: 'empty' };
  if (trimmed.startsWith('-')) return { ok: false, error: 'positive' };
  if (trimmed.includes(',') && trimmed.includes('.')) return { ok: false, error: 'format' };
  const normalized = trimmed.replace(',', '.');
  const match = /^(\d+)(?:\.(\d+))?$/.exec(normalized);
  if (!match) return { ok: false, error: 'format' };
  const integer = (match[1] ?? '').replace(/^0+(?=\d)/, '');
  const fraction = match[2] ?? '';
  if (fraction.length > MAX_RATE_DECIMALS) return { ok: false, error: 'decimals' };
  if (integer.length > MAX_RATE_INTEGER_DIGITS) return { ok: false, error: 'tooLarge' };
  if (/^0*$/.test(integer + fraction)) return { ok: false, error: 'positive' };
  return { ok: true, rate: fraction === '' ? integer : `${integer}.${fraction}` };
}

/** Same rule as the money screens: the stored setting when supported, else the default account's currency, else USD. */
export function currentReportingCurrency(services: Pick<Services, 'settings' | 'accounts'>): string {
  const stored = services.settings.get<string>(REPORTING_CURRENCY_SETTING);
  if (typeof stored === 'string' && isSupportedCurrency(stored)) return stored;
  const accounts = services.accounts.list();
  const preferred = services.settings.get<string>('defaultAccountId');
  return (accounts.find((a) => a.id === preferred) ?? accounts[0])?.currency ?? 'USD';
}

/** Currencies the user can pick: the launch currencies plus any currency an account already uses. Sorted by code. */
export function currencyChoices(services: Pick<Services, 'accounts'>, extra: readonly string[] = []): string[] {
  const codes = new Set<string>(enabledCurrencies().map((c) => c.code));
  for (const a of services.accounts.list({ includeArchived: true })) codes.add(a.currency);
  for (const c of extra) if (isSupportedCurrency(c)) codes.add(c);
  return [...codes].sort();
}

/** Quote symbols to request for a refresh against `base`: every offered currency except the base itself. */
export function refreshSymbols(base: string, choices: readonly string[]): string[] {
  return [...new Set(choices)].filter((c) => c !== base && isSupportedCurrency(c)).sort();
}
