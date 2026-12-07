/** Mirrors MIN_PASSPHRASE_LENGTH in src/backup/crypto.ts (the service enforces it too). */
export const MIN_PASSPHRASE_LENGTH = 8;

export type PassphraseStrength = 'too_short' | 'weak' | 'fair' | 'strong';

/** A hint, not a guarantee: length and variety only. Never logged or stored. */
export function passphraseStrength(passphrase: string): PassphraseStrength {
  const chars = [...passphrase];
  if (chars.length < MIN_PASSPHRASE_LENGTH) return 'too_short';
  if (new Set(chars).size <= 2) return 'weak';
  const classes = [/[a-z]/, /[A-Z]/, /[0-9]/, /[^A-Za-z0-9]/].filter((r) => r.test(passphrase)).length;
  const score = (chars.length >= 12 ? 1 : 0) + (chars.length >= 16 ? 1 : 0) + (classes >= 3 ? 1 : 0);
  return score === 0 ? 'weak' : score === 1 ? 'fair' : 'strong';
}

export type PassphraseProblem = 'too_short' | 'mismatch' | null;

export function passphraseProblem(passphrase: string, confirmation: string): PassphraseProblem {
  if ([...passphrase].length < MIN_PASSPHRASE_LENGTH) return 'too_short';
  return passphrase === confirmation ? null : 'mismatch';
}
