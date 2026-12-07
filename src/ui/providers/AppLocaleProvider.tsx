import React from 'react';
import { detectDeviceLocale } from '../../i18n';
import { LocaleProvider } from '../../i18n/react';
import { UI_LANGUAGE_KEY, parseLanguageChoice, resolveLocale } from '../features/language/languageSetting';
import { useServices } from './ServicesProvider';

/**
 * Mounts <LocaleProvider> with the language stored in app_settings `ui_language` ('device' or a locale code).
 * Without a stored value the device language is used (English when the device language is not supported).
 * Must sit inside <ServicesProvider>, so the first render is already localized.
 */
export function AppLocaleProvider({ children }: { children: React.ReactNode }) {
  const services = useServices();
  const [initialLocale] = React.useState(() => {
    let stored: unknown;
    try {
      stored = services.settings.get<unknown>(UI_LANGUAGE_KEY);
    } catch {
      stored = undefined; // an unreadable setting must not block the app: fall back to the device language
    }
    return resolveLocale(parseLanguageChoice(stored), detectDeviceLocale());
  });
  return <LocaleProvider initialLocale={initialLocale}>{children}</LocaleProvider>;
}
