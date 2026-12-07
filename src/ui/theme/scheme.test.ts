import { describe, it, expect } from '@jest/globals';
import { THEME_PREFERENCES, parseThemePreference, resolveScheme } from './scheme';

describe('resolveScheme', () => {
  it('an explicit preference wins over the system scheme', () => {
    expect(resolveScheme('light', 'dark')).toBe('light');
    expect(resolveScheme('dark', 'light')).toBe('dark');
    expect(resolveScheme('dark', null)).toBe('dark');
  });
  it('system follows the OS scheme', () => {
    expect(resolveScheme('system', 'dark')).toBe('dark');
    expect(resolveScheme('system', 'light')).toBe('light');
  });
  it('system with an unknown OS scheme is light', () => {
    expect(resolveScheme('system', null)).toBe('light');
    expect(resolveScheme('system', undefined)).toBe('light');
    expect(resolveScheme('system', 'unspecified')).toBe('light');
  });
});

describe('parseThemePreference', () => {
  it('accepts the known values', () => {
    for (const p of THEME_PREFERENCES) expect(parseThemePreference(p)).toBe(p);
  });
  it('treats anything else as system', () => {
    for (const bad of [undefined, null, '', 'DARK', 'auto', 1, {}, true]) expect(parseThemePreference(bad)).toBe('system');
  });
});
