import { parseMinor } from '../../../domain/money';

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
