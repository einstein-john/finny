import { SUPPORTED_LOCALES, isSupportedLocale, type Locale } from '../../../i18n/types';

/** app_settings key holding the UI language choice (src/i18n/README.md). */
export const UI_LANGUAGE_KEY = 'ui_language';

/** 'device' follows the device language; otherwise a fixed supported locale. */
export type LanguageChoice = 'device' | Locale;

/** Endonyms: each language is always listed in its own name, so it can be found whatever the current UI language. */
export const LANGUAGE_NAMES: Readonly<Record<Locale, string>> = {
  en: 'English',
  tr: 'Türkçe',
  de: 'Deutsch',
  es: 'Español',
  fr: 'Français',
};

export const LANGUAGE_CHOICES: readonly LanguageChoice[] = ['device', ...SUPPORTED_LOCALES];

/** Anything stored that is not a supported locale (missing, corrupted, from a newer app version) means "device". */
export function parseLanguageChoice(stored: unknown): LanguageChoice {
  return isSupportedLocale(stored) ? stored : 'device';
}

export function resolveLocale(choice: LanguageChoice, deviceLocale: Locale): Locale {
  return choice === 'device' ? deviceLocale : choice;
}
