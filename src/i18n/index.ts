import { DEFAULT_LOCALE, isSupportedLocale, type Locale, type TranslationParams } from './types';
import { MESSAGES, type MessageKey } from './messages';
import { translateWith } from './translate';

export * from './types';
export type { MessageKey } from './messages';
export { missingKeys, MESSAGES } from './messages';
export { pseudoLocalize } from './pseudo';

export type TranslateFn = (key: MessageKey, params?: TranslationParams) => string;

/** Raw device locale tag (e.g. "tr-TR"), used for number and date formatting regardless of UI language. */
export function getDeviceLocaleTag(): string {
  return new Intl.DateTimeFormat().resolvedOptions().locale;
}

/** Device language when the app supports it, otherwise English. */
export function detectDeviceLocale(): Locale {
  const language = (getDeviceLocaleTag().split(/[-_]/)[0] ?? '').toLowerCase();
  return isSupportedLocale(language) ? language : DEFAULT_LOCALE;
}

let currentLocale: Locale = detectDeviceLocale();
const listeners = new Set<() => void>();

export function getLocale(): Locale {
  return currentLocale;
}

/** Throws on unsupported input. Callers persist the choice themselves (app_settings key `ui_language`). */
export function setLocale(locale: Locale): void {
  if (!isSupportedLocale(locale)) {
    throw new RangeError(`Unsupported locale: ${String(locale)}`);
  }
  if (locale === currentLocale) return;
  currentLocale = locale;
  listeners.forEach((listener) => listener());
}

export function subscribeLocale(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

const keysWarnedInDev = new Set<string>();

function isDevBuild(): boolean {
  return (globalThis as { __DEV__?: unknown }).__DEV__ === true;
}

function warnKeyMissingFromEnglish(key: string): void {
  if (!isDevBuild() || keysWarnedInDev.has(key)) return;
  keysWarnedInDev.add(key);
  console.warn(`[i18n] key "${key}" is missing from en; showing the key instead.`);
}

/** Translates a key in the current UI locale. Plurals use the `count` param; `{name}` placeholders use params. */
export function t(key: MessageKey, params?: TranslationParams): string {
  const text = translateWith(MESSAGES, currentLocale, key, params);
  if (text !== null) return text;
  warnKeyMissingFromEnglish(key);
  return key;
}
