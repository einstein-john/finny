import { parseAmountForLocale, parseMinor } from '../../../domain/money';

/** Plain decimal text -> minor units, or an error message. Never goes through floats. */
export function parseAmountInput(text: string, currency: string): { minor: number } | { error: string } {
  const t = text.trim();
  if (!t) return { error: 'Enter an amount' };
  try {
    const minor = parseMinor(t, currency);
    if (minor <= 0) return { error: 'Amount must be more than zero' };
    return { minor };
  } catch (e) {
    const msg = e instanceof Error ? e.message : '';
    if (msg.startsWith('Too many decimal')) return { error: `Too many decimal places for ${currency}` };
    if (msg.includes('too large')) return { error: 'That amount is too large' };
    return { error: 'Use digits and a decimal point, like 12.50' };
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
    if (res.minor <= 0) return { kind: 'error', message: 'Amount must be more than zero' }; // i18n-pending
    return { kind: 'ok', minor: res.minor };
  }
  if (res.reason === 'ambiguous') {
    const candidates = res.candidates ?? [];
    if (confirmed && confirmed.text === text && candidates.some((c) => c.minor === confirmed.minor) && confirmed.minor > 0) {
      return { kind: 'ok', minor: confirmed.minor };
    }
    if (candidates.length > 0) return { kind: 'ambiguous', candidates };
  }
  return { kind: 'error', message: res.message };
}
