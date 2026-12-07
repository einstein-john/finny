import { describe, it, expect, afterEach } from '@jest/globals';
import { t, setLocale, type Locale } from './index';
import { translateWith, type MessageTables } from './translate';

afterEach(() => {
  setLocale('en');
});

function countIn(locale: Locale, count: number): string {
  setLocale(locale);
  return t('items.count', { count });
}

describe('plurals via Intl.PluralRules', () => {
  it.each<[number, string]>([
    [0, '0 items'],
    [1, '1 item'],
    [2, '2 items'],
  ])('en: %i -> %s', (count, expected) => {
    expect(countIn('en', count)).toBe(expected);
  });

  it.each<[number, string]>([
    [1, '1 Eintrag'],
    [5, '5 Einträge'],
  ])('de: %i -> %s', (count, expected) => {
    expect(countIn('de', count)).toBe(expected);
  });

  it.each<[number, string]>([
    [1, '1 elemento'],
    [3, '3 elementos'],
  ])('es: %i -> %s', (count, expected) => {
    expect(countIn('es', count)).toBe(expected);
  });

  // French CLDR rules put 0 and 1 in `one`.
  it.each<[number, string]>([
    [0, '0 élément'],
    [1, '1 élément'],
    [2, '2 éléments'],
  ])('fr: %i -> %s', (count, expected) => {
    expect(countIn('fr', count)).toBe(expected);
  });

  // Turkish has no singular form; every count uses `other`.
  it.each<[number, string]>([
    [1, '1 öğe'],
    [5, '5 öğe'],
  ])('tr: %i -> %s', (count, expected) => {
    expect(countIn('tr', count)).toBe(expected);
  });

  it('uses the other form when no count is passed', () => {
    setLocale('en');
    expect(t('items.count')).toBe('{count} items');
  });

  it('selects the plural rules of the locale whose message is used when falling back', () => {
    const tables: MessageTables = {
      en: { 'files.count': { one: '{count} file', other: '{count} files' } },
      tr: {},
      de: {},
      es: {},
      fr: {},
    };
    expect(translateWith(tables, 'tr', 'files.count', { count: 1 })).toBe('1 file');
    expect(translateWith(tables, 'tr', 'files.count', { count: 4 })).toBe('4 files');
  });
});
