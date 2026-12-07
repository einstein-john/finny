/** Theme preference and scheme resolution. Pure: no React Native imports, so it is unit-testable. */
export type ColorScheme = 'light' | 'dark';
export type ThemePreference = 'system' | 'light' | 'dark';

/** app_settings key holding the appearance choice (local to the device, like `ui_language`; ADR-019). */
export const THEME_PREFERENCE_KEY = 'ui_theme';

export const THEME_PREFERENCES: readonly ThemePreference[] = ['system', 'light', 'dark'];

/** Anything stored that is not a known preference (missing, corrupted, from a newer app version) means "system". */
export function parseThemePreference(stored: unknown): ThemePreference {
  return stored === 'light' || stored === 'dark' || stored === 'system' ? stored : 'system';
}

/** `system` is whatever the OS reports; null/undefined (unknown) is treated as light. */
export function resolveScheme(preference: ThemePreference, system: string | null | undefined): ColorScheme {
  if (preference === 'light' || preference === 'dark') return preference;
  return system === 'dark' ? 'dark' : 'light';
}
