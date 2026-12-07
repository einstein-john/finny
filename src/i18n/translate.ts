import type { Dictionary, Locale, Message, PluralCategory, TranslationParams } from './types';

/** Pure translation core: no global state, so fallback and plural rules are testable with any tables. */
export type MessageTables = Readonly<Record<Locale, Dictionary>>;

export function hasOwn(target: object, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(target, key);
}

const pluralRulesByLocale = new Map<Locale, Intl.PluralRules>();

function pluralCategory(locale: Locale, count: number): PluralCategory {
  let rules = pluralRulesByLocale.get(locale);
  if (rules === undefined) {
    rules = new Intl.PluralRules(locale);
    pluralRulesByLocale.set(locale, rules);
  }
  return rules.select(count) as PluralCategory;
}

/** Plural forms are picked with the rules of the locale whose message is used (English when it falls back). */
function selectTemplate(message: Message, locale: Locale, count: unknown): string {
  if (typeof message === 'string') return message;
  const category = typeof count === 'number' ? pluralCategory(locale, count) : 'other';
  return message[category] ?? message.other;
}

/** Replaces `{name}` with params.name; unknown placeholders stay visible so missing params are noticed. */
export function interpolate(template: string, params?: TranslationParams): string {
  if (params === undefined) return template;
  return template.replace(/\{(\w+)\}/g, (placeholder: string, name: string) =>
    hasOwn(params, name) ? String(params[name]) : placeholder,
  );
}

/**
 * Returns the translated text, falling back to English per key. Returns null only when the key
 * is missing in English too, so the caller can report it.
 */
export function translateWith(
  tables: MessageTables,
  locale: Locale,
  key: string,
  params?: TranslationParams,
): string | null {
  const localeMessages = tables[locale];
  if (hasOwn(localeMessages, key)) {
    return interpolate(selectTemplate(localeMessages[key], locale, params?.count), params);
  }
  const englishMessages = tables.en;
  if (hasOwn(englishMessages, key)) {
    return interpolate(selectTemplate(englishMessages[key], 'en', params?.count), params);
  }
  return null;
}
