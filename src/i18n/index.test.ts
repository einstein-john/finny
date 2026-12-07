import { describe, it, expect, jest, afterEach } from '@jest/globals';
import { t, setLocale, getLocale, detectDeviceLocale, getDeviceLocaleTag, type MessageKey } from './index';
import { translateWith, interpolate, type MessageTables } from './translate';

const globalWithDev = globalThis as { __DEV__?: boolean };

function mockDeviceLocale(tag: string): void {
  jest.spyOn(Intl, 'DateTimeFormat').mockImplementation(
    () => ({ resolvedOptions: () => ({ locale: tag }) }) as unknown as Intl.DateTimeFormat,
  );
}

afterEach(() => {
  jest.restoreAllMocks();
  setLocale('en');
  delete globalWithDev.__DEV__;
});

describe('interpolation', () => {
  it('replaces named placeholders', () => {
    expect(t('saved.as', { name: 'Groceries' })).toBe('Saved as Groceries');
  });

  it('leaves placeholders without a matching param visible', () => {
    expect(interpolate('Hello {name} {other}', { name: 'Ada' })).toBe('Hello Ada {other}');
  });

  it('does not interpolate prototype keys', () => {
    expect(interpolate('x {constructor}', {})).toBe('x {constructor}');
  });
});

describe('fallback', () => {
  const tables: MessageTables = {
    en: { shared: 'Shared EN', onlyEnglish: 'English only' },
    tr: { shared: 'Paylaşılan TR' },
    de: {},
    es: {},
    fr: {},
  };

  it('uses the locale message when present', () => {
    expect(translateWith(tables, 'tr', 'shared')).toBe('Paylaşılan TR');
  });

  it('falls back to English for a key missing in the locale', () => {
    expect(translateWith(tables, 'tr', 'onlyEnglish')).toBe('English only');
  });

  it('returns null when the key is missing in English too', () => {
    expect(translateWith(tables, 'de', 'nowhere')).toBeNull();
  });

  it('translates through the real tables after setLocale', () => {
    setLocale('de');
    expect(t('common.ok' as MessageKey)).toBe('common.ok');
    expect(t('ok')).toBe('OK');
    expect(t('cancel')).toBe('Abbrechen');
  });
});

describe('dev marker for keys missing in English', () => {
  it('warns once per key in dev and returns the key', () => {
    globalWithDev.__DEV__ = true;
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    const key = 'devmarker.unique.key' as MessageKey;

    expect(t(key)).toBe(key);
    expect(t(key)).toBe(key);

    expect(warn).toHaveBeenCalledTimes(1);
  });

  it('stays silent outside dev', () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    t('silent.unique.key' as MessageKey);
    expect(warn).not.toHaveBeenCalled();
  });
});

describe('locale detection', () => {
  it('reads the raw device tag from Intl', () => {
    mockDeviceLocale('tr-TR');
    expect(getDeviceLocaleTag()).toBe('tr-TR');
  });

  it('maps a supported device language', () => {
    mockDeviceLocale('tr-TR');
    expect(detectDeviceLocale()).toBe('tr');
  });

  it('maps a regional tag to its language', () => {
    mockDeviceLocale('de-AT');
    expect(detectDeviceLocale()).toBe('de');
  });

  it('accepts underscore separators', () => {
    mockDeviceLocale('fr_CA');
    expect(detectDeviceLocale()).toBe('fr');
  });

  it('falls back to English for an unsupported device language', () => {
    mockDeviceLocale('ja-JP');
    expect(detectDeviceLocale()).toBe('en');
  });

  it('rejects unsupported locales in setLocale', () => {
    expect(() => setLocale('ja' as 'en')).toThrow(RangeError);
    expect(getLocale()).toBe('en');
  });
});
