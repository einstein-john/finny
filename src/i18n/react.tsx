import { createContext, useContext, useMemo, useState, useSyncExternalStore, type ReactNode } from 'react';
import { getLocale, setLocale, subscribeLocale, t, type Locale, type TranslateFn } from './index';

export interface LocaleContextValue {
  readonly locale: Locale;
  readonly setLocale: (locale: Locale) => void;
  readonly t: TranslateFn;
}

const LocaleContext = createContext<LocaleContextValue | null>(null);

interface LocaleProviderProps {
  /** The stored `ui_language` value, if any. Mount the provider after reading it so the first render is already localized. */
  readonly initialLocale?: Locale;
  readonly children: ReactNode;
}

/** Holds no persistence: callers store the choice in app_settings `ui_language`. */
export function LocaleProvider({ initialLocale, children }: LocaleProviderProps) {
  // Applied once, during the first render. setLocale is idempotent, so Strict Mode double renders are harmless.
  useState(() => {
    if (initialLocale !== undefined) setLocale(initialLocale);
  });
  const locale = useSyncExternalStore(subscribeLocale, getLocale, getLocale);
  const value = useMemo<LocaleContextValue>(() => ({ locale, setLocale, t }), [locale]);
  return <LocaleContext.Provider value={value}>{children}</LocaleContext.Provider>;
}

export function useLocale(): LocaleContextValue {
  const context = useContext(LocaleContext);
  if (context === null) {
    throw new Error('useLocale must be used inside <LocaleProvider>');
  }
  return context;
}

/** Returns the translate function; components re-render when the locale changes. */
export function useT(): TranslateFn {
  return useLocale().t;
}
