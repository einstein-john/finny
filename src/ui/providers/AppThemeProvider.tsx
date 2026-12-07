import React, { useCallback, useState } from 'react';
import { THEME_PREFERENCE_KEY, ThemeProvider, parseThemePreference } from '../theme';
import { useServices } from './ServicesProvider';

/**
 * Mounts <ThemeProvider> with the appearance stored in app_settings `ui_theme` ('system' | 'light' | 'dark').
 * Must sit inside <ServicesProvider>; read synchronously so the first frame already has the right scheme.
 */
export function AppThemeProvider({ children }: { children: React.ReactNode }) {
  const services = useServices();
  const [initial] = useState(() => {
    try {
      return parseThemePreference(services.settings.get<unknown>(THEME_PREFERENCE_KEY));
    } catch {
      return parseThemePreference(undefined); // an unreadable setting must not block the app: follow the system
    }
  });
  const persist = useCallback((next: string) => services.settings.set(THEME_PREFERENCE_KEY, next), [services]);
  return <ThemeProvider initialPreference={initial} onPreferenceChange={persist}>{children}</ThemeProvider>;
}
