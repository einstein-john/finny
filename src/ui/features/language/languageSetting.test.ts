import { describe, it, expect } from '@jest/globals';
import { LANGUAGE_CHOICES, LANGUAGE_NAMES, parseLanguageChoice, resolveLocale } from './languageSetting';
import { SUPPORTED_LOCALES } from '../../../i18n/types';

describe('language setting', () => {
  it('treats missing or unknown stored values as device language', () => {
    expect(parseLanguageChoice(undefined)).toBe('device');
    expect(parseLanguageChoice('xx')).toBe('device');
    expect(parseLanguageChoice(42)).toBe('device');
  });

  it('keeps supported locales and the explicit device value', () => {
    expect(parseLanguageChoice('tr')).toBe('tr');
    expect(parseLanguageChoice('device')).toBe('device');
  });

  it('resolves device to the detected locale and a fixed choice to itself', () => {
    expect(resolveLocale('device', 'de')).toBe('de');
    expect(resolveLocale('fr', 'de')).toBe('fr');
  });

  it('names every supported locale and lists device first', () => {
    expect(Object.keys(LANGUAGE_NAMES).sort()).toEqual([...SUPPORTED_LOCALES].sort());
    expect(LANGUAGE_CHOICES[0]).toBe('device');
  });
});
