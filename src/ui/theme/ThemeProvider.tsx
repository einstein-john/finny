import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { Appearance, useColorScheme } from 'react-native';
import { darkColors, lightColors, type ThemeColors } from './tokens';
import { resolveScheme, type ColorScheme, type ThemePreference } from './scheme';

export interface ThemeValue {
  colors: ThemeColors;
  scheme: ColorScheme;
  preference: ThemePreference;
  /** Applies immediately, then persists through `onPreferenceChange`. */
  setPreference: (next: ThemePreference) => void;
  /** True when the last attempt to persist the preference failed (the change still applies for this session). */
  saveFailed: boolean;
}

const ThemeContext = createContext<ThemeValue | null>(null);

export function colorsFor(scheme: ColorScheme): ThemeColors {
  return scheme === 'dark' ? darkColors : lightColors;
}

export interface ThemeProviderProps {
  children: React.ReactNode;
  /** Stored preference, read before the first render so there is no light flash. */
  initialPreference?: ThemePreference;
  /** Persist the choice; may throw (reported through `saveFailed`). */
  onPreferenceChange?: (next: ThemePreference) => void;
}

export function ThemeProvider({ children, initialPreference = 'system', onPreferenceChange }: ThemeProviderProps) {
  const [preference, setPreferenceState] = useState<ThemePreference>(initialPreference);
  const [saveFailed, setSaveFailed] = useState(false);
  const system = useColorScheme();
  const scheme = resolveScheme(preference, system);

  // Native chrome (alerts, keyboard, pickers, status bar "auto") follows the app's choice, not only the OS setting.
  useEffect(() => {
    Appearance.setColorScheme(preference === 'system' ? 'auto' : preference);
  }, [preference]);

  const setPreference = useCallback((next: ThemePreference) => {
    setPreferenceState(next);
    try {
      onPreferenceChange?.(next);
      setSaveFailed(false);
    } catch {
      setSaveFailed(true);
    }
  }, [onPreferenceChange]);

  const value = useMemo<ThemeValue>(
    () => ({ colors: colorsFor(scheme), scheme, preference, setPreference, saveFailed }),
    [scheme, preference, setPreference, saveFailed],
  );
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme(): ThemeValue {
  const v = useContext(ThemeContext);
  if (!v) throw new Error('useTheme must be used inside <ThemeProvider>');
  return v;
}

/** Colours for screens that render before the provider exists (bootstrap error): follows the OS scheme only. */
export function useSystemColors(): ThemeColors {
  return colorsFor(resolveScheme('system', useColorScheme()));
}

/** Memoises a themed style factory (`(colors) => StyleSheet.create({...})`); it re-runs only when the scheme changes. */
export function useThemedStyles<T>(factory: (colors: ThemeColors) => T): T {
  const { colors } = useTheme();
  // eslint-disable-next-line react-hooks/exhaustive-deps -- factories are module-level; the theme is the only input
  return useMemo(() => factory(colors), [colors]);
}
