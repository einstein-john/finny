/** Supported UI locales (ADR-017). English is the fallback for every other locale. */
export const SUPPORTED_LOCALES = ['en', 'tr', 'de', 'es', 'fr'] as const;
export type Locale = (typeof SUPPORTED_LOCALES)[number];
export const DEFAULT_LOCALE: Locale = 'en';

export function isSupportedLocale(value: unknown): value is Locale {
  return typeof value === 'string' && (SUPPORTED_LOCALES as readonly string[]).includes(value);
}

/** Plural categories from CLDR; a locale only fills the ones its rules use (tr: `other` only). */
export type PluralCategory = 'zero' | 'one' | 'two' | 'few' | 'many' | 'other';
export type PluralMessage = { readonly [C in PluralCategory]?: string } & { readonly other: string };
export type Message = string | PluralMessage;

/** One namespace file (locales/<locale>/<namespace>.ts) default export. */
export type MessageNamespace = Readonly<Record<string, Message>>;
/** All messages for one locale, flattened to dot-path keys. */
export type Dictionary = Readonly<Record<string, Message>>;

export type TranslationParams = Readonly<Record<string, string | number>>;
