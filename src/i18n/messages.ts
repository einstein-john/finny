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
import enTransactionsNs from './locales/en/transactions';
import enAccountsNs from './locales/en/accounts';
import enCategoriesNs from './locales/en/categories';
import enBudgetsNs from './locales/en/budgets';
import enSharedNs from './locales/en/shared';
import enSummariesNs from './locales/en/summaries';
import enComponentsNs from './locales/en/components';
import trTransactionsNs from './locales/tr/transactions';
import trAccountsNs from './locales/tr/accounts';
import trCategoriesNs from './locales/tr/categories';
import trBudgetsNs from './locales/tr/budgets';
import trSharedNs from './locales/tr/shared';
import trSummariesNs from './locales/tr/summaries';
import trComponentsNs from './locales/tr/components';
import deTransactionsNs from './locales/de/transactions';
import deAccountsNs from './locales/de/accounts';
import deCategoriesNs from './locales/de/categories';
import deBudgetsNs from './locales/de/budgets';
import deSharedNs from './locales/de/shared';
import deSummariesNs from './locales/de/summaries';
import deComponentsNs from './locales/de/components';
import esTransactionsNs from './locales/es/transactions';
import esAccountsNs from './locales/es/accounts';
import esCategoriesNs from './locales/es/categories';
import esBudgetsNs from './locales/es/budgets';
import esSharedNs from './locales/es/shared';
import esSummariesNs from './locales/es/summaries';
import esComponentsNs from './locales/es/components';
import frTransactionsNs from './locales/fr/transactions';
import frAccountsNs from './locales/fr/accounts';
import frCategoriesNs from './locales/fr/categories';
import frBudgetsNs from './locales/fr/budgets';
import frSharedNs from './locales/fr/shared';
import frSummariesNs from './locales/fr/summaries';
import frComponentsNs from './locales/fr/components';

import enApp from './locales/en/app';
import enChat from './locales/en/chat';
import enHome from './locales/en/home';
import enReceipts from './locales/en/receipts';
import enOnboarding from './locales/en/onboarding';
import enSecurity from './locales/en/security';
import trApp from './locales/tr/app';
import trChat from './locales/tr/chat';
import trHome from './locales/tr/home';
import trReceipts from './locales/tr/receipts';
import trOnboarding from './locales/tr/onboarding';
import trSecurity from './locales/tr/security';
import deApp from './locales/de/app';
import deChat from './locales/de/chat';
import deHome from './locales/de/home';
import deReceipts from './locales/de/receipts';
import deOnboarding from './locales/de/onboarding';
import deSecurity from './locales/de/security';
import esApp from './locales/es/app';
import esChat from './locales/es/chat';
import esHome from './locales/es/home';
import esReceipts from './locales/es/receipts';
import esOnboarding from './locales/es/onboarding';
import esSecurity from './locales/es/security';
import frApp from './locales/fr/app';
import frChat from './locales/fr/chat';
import frHome from './locales/fr/home';
import frReceipts from './locales/fr/receipts';
import frOnboarding from './locales/fr/onboarding';
import frSecurity from './locales/fr/security';

/**
 * English namespace registry. Its keys define MessageKey, so a key missing from English is a compile error.
 * Each new namespace file is added here and to every locale in NAMESPACES below.
 */
const ENGLISH = { common: enCommon, recurring: enRecurring, rates: enRates, language: enLanguage, account: enAccount, backup: enBackup, llm: enLlm, settings: enSettings, transactions: enTransactionsNs, accounts: enAccountsNs, categories: enCategoriesNs, budgets: enBudgetsNs, shared: enSharedNs, summaries: enSummariesNs, components: enComponentsNs, app: enApp, chat: enChat, home: enHome, receipts: enReceipts, onboarding: enOnboarding, security: enSecurity } as const;

const NAMESPACES: Readonly<Record<Locale, Readonly<Record<string, MessageNamespace>>>> = {
  en: ENGLISH,
  tr: { common: trCommon, recurring: trRecurring, rates: trRates, language: trLanguage, account: trAccount, backup: trBackup, llm: trLlm, settings: trSettings, transactions: trTransactionsNs, accounts: trAccountsNs, categories: trCategoriesNs, budgets: trBudgetsNs, shared: trSharedNs, summaries: trSummariesNs, components: trComponentsNs, app: trApp, chat: trChat, home: trHome, receipts: trReceipts, onboarding: trOnboarding, security: trSecurity },
  de: { common: deCommon, recurring: deRecurring, rates: deRates, language: deLanguage, account: deAccount, backup: deBackup, llm: deLlm, settings: deSettings, transactions: deTransactionsNs, accounts: deAccountsNs, categories: deCategoriesNs, budgets: deBudgetsNs, shared: deSharedNs, summaries: deSummariesNs, components: deComponentsNs, app: deApp, chat: deChat, home: deHome, receipts: deReceipts, onboarding: deOnboarding, security: deSecurity },
  es: { common: esCommon, recurring: esRecurring, rates: esRates, language: esLanguage, account: esAccount, backup: esBackup, llm: esLlm, settings: esSettings, transactions: esTransactionsNs, accounts: esAccountsNs, categories: esCategoriesNs, budgets: esBudgetsNs, shared: esSharedNs, summaries: esSummariesNs, components: esComponentsNs, app: esApp, chat: esChat, home: esHome, receipts: esReceipts, onboarding: esOnboarding, security: esSecurity },
  fr: { common: frCommon, recurring: frRecurring, rates: frRates, language: frLanguage, account: frAccount, backup: frBackup, llm: frLlm, settings: frSettings, transactions: frTransactionsNs, accounts: frAccountsNs, categories: frCategoriesNs, budgets: frBudgetsNs, shared: frSharedNs, summaries: frSummariesNs, components: frComponentsNs, app: frApp, chat: frChat, home: frHome, receipts: frReceipts, onboarding: frOnboarding, security: frSecurity },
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
