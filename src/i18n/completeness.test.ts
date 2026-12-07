import { describe, it, expect } from '@jest/globals';
import { MESSAGES, missingKeys } from './messages';
import { SUPPORTED_LOCALES, type Dictionary, type Message } from './types';

const NON_ENGLISH = SUPPORTED_LOCALES.filter((locale) => locale !== 'en');
const english = MESSAGES.en;

describe('missingKeys helper', () => {
  const base: Dictionary = { a: 'A', b: 'B' };

  it('reports keys the other dictionary lacks', () => {
    expect(missingKeys(base, { a: 'A' })).toEqual(['b']);
  });

  it('reports nothing when the key sets match', () => {
    expect(missingKeys(base, { a: 'x', b: 'y' })).toEqual([]);
  });
});

describe('completeness against English', () => {
  it.each(NON_ENGLISH)('%s has every English key', (locale) => {
    expect(missingKeys(english, MESSAGES[locale])).toEqual([]);
  });

  it.each(NON_ENGLISH)('%s has no key that English lacks', (locale) => {
    expect(missingKeys(MESSAGES[locale], english)).toEqual([]);
  });

  it.each(SUPPORTED_LOCALES)('%s plural messages always define `other`', (locale) => {
    const offenders = Object.entries(MESSAGES[locale])
      .filter(([, message]: [string, Message]) => typeof message !== 'string' && typeof message.other !== 'string')
      .map(([key]) => key);
    expect(offenders).toEqual([]);
  });
});
