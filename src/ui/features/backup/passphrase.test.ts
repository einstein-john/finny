import { describe, expect, it } from '@jest/globals';
import { passphraseProblem, passphraseStrength } from './passphrase';

describe('passphraseStrength', () => {
  it('rates by length and variety', () => {
    expect(passphraseStrength('short')).toBe('too_short');
    expect(passphraseStrength('aaaaaaaaaaaa')).toBe('weak');
    expect(passphraseStrength('abcdefgh')).toBe('weak');
    expect(passphraseStrength('abcdefghijkl')).toBe('fair');
    expect(passphraseStrength('Correct-horse-battery-9')).toBe('strong');
  });
  it('counts code points, not UTF-16 units', () => {
    expect(passphraseStrength('😀😀😀😀😀😀😀')).toBe('too_short');
  });
});

describe('passphraseProblem', () => {
  it('requires 8 characters and a matching confirmation', () => {
    expect(passphraseProblem('short', 'short')).toBe('too_short');
    expect(passphraseProblem('long enough', 'different')).toBe('mismatch');
    expect(passphraseProblem('long enough', 'long enough')).toBeNull();
  });
});
