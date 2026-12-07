/**
 * Amount tokens. Money never goes through float math: a token becomes a string of integer
 * minor units ("1.234,56" -> "123456"). Callers convert to number after a safe-integer check.
 */

/** Regex source for one amount: "1,234.56", "1.234,56", "1 234,56", "12.5", "1234". */
export const AMOUNT_SOURCE = "\\d{1,3}(?:[ \\u00A0\\u202F'.,]\\d{3})+(?:[.,]\\d{1,2})?|\\d+(?:[.,]\\d{1,2})?";

const AMOUNT_TOKEN_RE = new RegExp(`(?<![\\w.,])(?:${AMOUNT_SOURCE})(?!\\w)`, 'g');

/** Tokens that contain a digit and only look like digits otherwise (O for 0, l or I or | for 1). */
const OCR_DIGIT_TOKEN_RE = /(?<![A-Za-z])(?=[0-9OoIl|.,]*\d)[0-9OoIl|]+(?:[.,][0-9OoIl|]+)*(?![A-Za-z])/g;

/** A token with a one- or two-digit fraction. Used to tell money from unit prices such as 1.659 per litre. */
const MONEY_RE = /[.,]\d{1,2}$/;

export function isMoney(token: string): boolean {
  return MONEY_RE.test(token);
}

export function extractAmountTokens(text: string): string[] {
  return Array.from(text.matchAll(AMOUNT_TOKEN_RE), (match) => match[0]);
}

/** Corrects common OCR confusions inside numeric tokens only. Words are left alone. */
export function fixOcrDigits(text: string): string {
  return text.replace(OCR_DIGIT_TOKEN_RE, (token) => token.replace(/[Oo]/g, '0').replace(/[Il|]/g, '1'));
}

/** Digits split by any separator, grouped as thousands (first group 1-3 digits, the rest exactly 3). */
function groupedDigits(text: string): string | null {
  const groups = text.split(/[^\d]+/).filter((group) => group.length > 0);
  if (groups.length === 0) return null;
  if (groups.length === 1) return groups[0];
  if (groups[0].length > 3 || groups.slice(1).some((group) => group.length !== 3)) return null;
  return groups.join('');
}

function stripLeadingZeros(digits: string): string {
  return digits.replace(/^0+(?=\d)/, '');
}

/**
 * Converts an amount token to integer minor units as a digit string.
 * The last '.' or ',' is a decimal mark when it occurs once and is followed by 1-2 digits;
 * otherwise every separator is grouping. Returns null when the token is not a valid amount.
 */
export function toMinorUnits(token: string, exponent: number): string | null {
  const lastPunct = Math.max(token.lastIndexOf('.'), token.lastIndexOf(','));
  if (lastPunct >= 0) {
    const tail = token.slice(lastPunct + 1);
    const isDecimal = token.split(token[lastPunct]).length === 2 && /^\d{1,2}$/.test(tail);
    if (isDecimal) {
      const whole = groupedDigits(token.slice(0, lastPunct));
      if (whole === null) return null;
      let fraction = tail;
      if (fraction.length > exponent) {
        if (!/^0*$/.test(fraction.slice(exponent))) return null;
        fraction = fraction.slice(0, exponent);
      }
      return stripLeadingZeros(whole + fraction.padEnd(exponent, '0'));
    }
  }
  const whole = groupedDigits(token);
  return whole === null ? null : stripLeadingZeros(whole + '0'.repeat(exponent));
}
