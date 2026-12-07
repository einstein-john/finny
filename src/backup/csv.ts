import { exponentOf } from '../domain/currency';

/** Free-text cells that a spreadsheet could interpret as a formula get a leading single quote (CSV injection). */
export function neutralizeFormula(s: string): string {
  return /^\s*[=+\-@]|^[\t\r]/.test(s) ? `'${s}` : s;
}

/** RFC 4180: quote when the field has comma, double quote, CR or LF; double embedded quotes. */
export function csvField(s: string): string {
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** Free text: injection-neutralised, then quoted as needed. null/undefined -> empty. */
export const textCell = (v: string | null | undefined): string => (v == null ? '' : csvField(neutralizeFormula(v)));

/** Exact decimal string for integer minor units (no floats). Numeric cell: never prefixed (a leading '-' is data). */
export function decimalString(minor: number, currency: string): string {
  const exp = exponentOf(currency);
  if (!Number.isSafeInteger(minor)) throw new Error('Amount must be a safe integer');
  const neg = minor < 0;
  const digits = String(Math.abs(minor)).padStart(exp + 1, '0');
  const body = exp === 0 ? digits : `${digits.slice(0, -exp)}.${digits.slice(-exp)}`;
  return neg ? `-${body}` : body;
}

export function csvDocument(header: readonly string[], rows: readonly (readonly string[])[], bom: boolean): Uint8Array {
  const text = [header.join(','), ...rows.map((r) => r.join(','))].join('\r\n') + '\r\n';
  const body = new TextEncoder().encode(text);
  if (!bom) return body;
  const out = new Uint8Array(body.length + 3);
  out.set([0xef, 0xbb, 0xbf], 0);
  out.set(body, 3);
  return out;
}
