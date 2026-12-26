import { parseAmountForLocale, parseMinor } from '../../../domain/money';
import { t } from '../../../i18n';

/** Plain decimal text -> minor units, or an error message (in the current UI language). Never goes through floats. */
export function parseAmountInput(text: string, currency: string): { minor: number } | { error: string } {
  // Many Android decimal keyboards type a comma. Only an unambiguous one (1-2 digits after it) is read as the
  // decimal point; "1,234" stays invalid rather than being silently read as 1.234 or 1234.
  const trimmed = text.trim().replace(/^(\d+),(\d{1,2})$/, '$1.$2');
  if (!trimmed) return { error: t('transactions.amount.required') };
  try {
    const minor = parseMinor(trimmed, currency);
    if (minor <= 0) return { error: t('transactions.amount.positive') };
    return { minor };
  } catch (e) {
    const msg = e instanceof Error ? e.message : '';
    if (msg.startsWith('Too many decimal')) return { error: t('transactions.amount.decimals', { currency }) };
    if (msg.includes('too large')) return { error: t('transactions.amount.tooLarge') };
    return { error: t('transactions.amount.invalid') };
  }
}

export interface AmountCandidateView { minor: number; interpretedDisplay: string }

export type MoneyFieldResult =
  | { kind: 'ok'; minor: number }
  | { kind: 'error'; message: string }
  /** The text could mean different amounts: the UI MUST ask the user which one (never auto-pick). */
  | { kind: 'ambiguous'; candidates: AmountCandidateView[] };

/**
 * Locale-aware amount entry (ADR-017). `confirmed` is the minor value the user explicitly picked for exactly this
 * text in the confirm step; it is only honoured when it matches one of the parser's candidates.
 */
export function parseMoneyField(
  text: string, currency: string, locale: string, confirmed?: { text: string; minor: number } | null,
): MoneyFieldResult {
  const res = parseAmountForLocale(text, locale, currency);
  if (res.ok) {
    if (res.minor <= 0) return { kind: 'error', message: t('transactions.amount.positive') };
    return { kind: 'ok', minor: res.minor };
  }
  if (res.reason === 'ambiguous') {
    const candidates = res.candidates ?? [];
    if (confirmed && confirmed.text === text && candidates.some((c) => c.minor === confirmed.minor) && confirmed.minor > 0) {
      return { kind: 'ok', minor: confirmed.minor };
    }
    if (candidates.length > 0) return { kind: 'ambiguous', candidates };
  }
  // The domain parser's messages are English; map its reason codes to translated text.
  if (res.reason === 'too_many_decimals') return { kind: 'error', message: t('transactions.amount.decimals', { currency }) };
  if (res.reason === 'too_large') return { kind: 'error', message: t('transactions.amount.tooLarge') };
  return { kind: 'error', message: text.trim() === '' ? t('transactions.amount.required') : t('transactions.amount.invalid') };
}
