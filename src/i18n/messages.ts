import type { Dictionary, Locale, Message, MessageNamespace } from './types';
import enCommon from './locales/en/common';
import enRecurring from './locales/en/recurring';
import enRates from './locales/en/rates';
import enLanguage from './locales/en/language';
import trCommon from './locales/tr/common';
import trRecurring from './locales/tr/recurring';
import trRates from './locales/tr/rates';
import trLanguage from './locales/tr/language';
import deCommon from './locales/de/common';
import deRecurring from './locales/de/recurring';
import deRates from './locales/de/rates';
import deLanguage from './locales/de/language';
import esCommon from './locales/es/common';
import esRecurring from './locales/es/recurring';
import esRates from './locales/es/rates';
import esLanguage from './locales/es/language';
import frCommon from './locales/fr/common';
import frRecurring from './locales/fr/recurring';
import frRates from './locales/fr/rates';
import frLanguage from './locales/fr/language';

import enAccount from './locales/en/account';
import enBackup from './locales/en/backup';
import enLlm from './locales/en/llm';
import enSettings from './locales/en/settings';
import trAccount from './locales/tr/account';
import trBackup from './locales/tr/backup';
import trLlm from './locales/tr/llm';
import trSettings from './locales/tr/settings';
import deAccount from './locales/de/account';
import deBackup from './locales/de/backup';
import deLlm from './locales/de/llm';
import deSettings from './locales/de/settings';
import esAccount from './locales/es/account';
import esBackup from './locales/es/backup';
import esLlm from './locales/es/llm';
import esSettings from './locales/es/settings';
import frAccount from './locales/fr/account';
import frBackup from './locales/fr/backup';
import frLlm from './locales/fr/llm';
import frSettings from './locales/fr/settings';

/**
 * English namespace registry. Its keys define MessageKey, so a key missing from English is a compile error.
 * Each new namespace file is added here and to every locale in NAMESPACES below.
 */
const ENGLISH = { common: enCommon, recurring: enRecurring, rates: enRates, language: enLanguage, account: enAccount, backup: enBackup, llm: enLlm, settings: enSettings } as const;

const NAMESPACES: Readonly<Record<Locale, Readonly<Record<string, MessageNamespace>>>> = {
  en: ENGLISH,
  tr: { common: trCommon, recurring: trRecurring, rates: trRates, language: trLanguage, account: trAccount, backup: trBackup, llm: trLlm, settings: trSettings },
  de: { common: deCommon, recurring: deRecurring, rates: deRates, language: deLanguage, account: deAccount, backup: deBackup, llm: deLlm, settings: deSettings },
  es: { common: esCommon, recurring: esRecurring, rates: esRates, language: esLanguage, account: esAccount, backup: esBackup, llm: esLlm, settings: esSettings },
  fr: { common: frCommon, recurring: frRecurring, rates: frRates, language: frLanguage, account: frAccount, backup: frBackup, llm: frLlm, settings: frSettings },
};

type UnionToIntersection<U> = (U extends unknown ? (value: U) => void : never) extends (value: infer I) => void
  ? I
  : never;

/** Type-safe dot-path key: keyof the English messages merged across all namespaces. */
export type MessageKey = keyof UnionToIntersection<(typeof ENGLISH)[keyof typeof ENGLISH]>;

function flatten(locale: Locale, namespaces: Readonly<Record<string, MessageNamespace>>): Dictionary {
  const merged: Record<string, Message> = {};
  for (const [namespace, messages] of Object.entries(namespaces)) {
    for (const [key, message] of Object.entries(messages)) {
      if (Object.prototype.hasOwnProperty.call(merged, key)) {
        throw new Error(`Duplicate i18n key "${key}" (locale ${locale}, namespace ${namespace})`);
      }
      merged[key] = message;
    }
  }
  return merged;
}

export const MESSAGES: Readonly<Record<Locale, Dictionary>> = {
  en: flatten('en', NAMESPACES.en),
  tr: flatten('tr', NAMESPACES.tr),
  de: flatten('de', NAMESPACES.de),
  es: flatten('es', NAMESPACES.es),
  fr: flatten('fr', NAMESPACES.fr),
};

/** Keys present in `base` that `other` lacks. */
export function missingKeys(base: Dictionary, other: Dictionary): string[] {
  return Object.keys(base).filter((key) => !Object.prototype.hasOwnProperty.call(other, key));
}
