import { describe, it, expect } from '@jest/globals';
import { contrastRatio } from './contrast';
import { darkColors, lightColors, type ThemeColors } from './tokens';

type Key = keyof ThemeColors;
/** [foreground, background] pairs that the UI actually draws. Add a pair here when a new combination is introduced. */
const TEXT_PAIRS: ReadonlyArray<readonly [Key, Key]> = [
  // Body text on every surface
  ['ink', 'bg'], ['ink', 'surface'], ['ink', 'cardBg'], ['ink', 'chipBg'], ['ink', 'tint'], ['ink', 'tintStrong'],
  ['textMuted', 'bg'], ['textMuted', 'surface'], ['textMuted', 'cardBg'], ['textMuted', 'chipBg'], ['textMuted', 'tint'],
  ['muted', 'bg'], ['muted', 'surface'],
  // Green text (links, income amounts, ghost buttons) and status text
  ['primaryDark', 'bg'], ['primaryDark', 'surface'], ['primaryDark', 'cardBg'], ['primaryDark', 'tint'], ['primaryDark', 'tintStrong'],
  ['danger', 'bg'], ['danger', 'surface'], ['danger', 'cardBg'], ['danger', 'tint'],
  ['warning', 'bg'], ['warning', 'surface'], ['warning', 'cardBg'],
  // Filled controls
  ['onPrimary', 'primary'], ['onPrimary', 'danger'],
  ['surface', 'ink'], // selected chip: surface-coloured label on an ink fill
  ['onSnackbar', 'snackbar'], ['snackbarAction', 'snackbar'],
  // Fixed brand / camera areas (identical in both schemes)
  ['onDark', 'deep'], ['deepMuted', 'deep'], ['onDark', 'bubble'],
  ['cameraText', 'cameraBg'], ['cameraError', 'cameraBg'], ['onDark', 'cameraBg'], ['onDark', 'brandGreen'],
];

/** Non-text UI: control boundaries, icons, fills and chart marks (WCAG 1.4.11, 3:1). */
const UI_PAIRS: ReadonlyArray<readonly [Key, Key]> = [
  ['fieldBorder', 'bg'], ['fieldBorder', 'surface'], ['fieldBorder', 'cardBg'], ['fieldBorder', 'chipBg'],
  ['primary', 'bg'], ['primary', 'surface'], ['primary', 'cardBg'], ['primary', 'chipBg'], ['primary', 'tint'],
  ['danger', 'chipBg'], ['danger', 'bg'],
  ['icon', 'bg'], ['icon', 'surface'], ['icon', 'cardBg'], ['icon', 'tint'],
  ['ink', 'bg'],
  ['onDark', 'brandGreen'],
  ['accent', 'deep'],
];

const SCHEMES = [['light', lightColors], ['dark', darkColors]] as const;

describe.each(SCHEMES)('%s theme contrast (WCAG AA)', (_name, colors) => {
  it.each(TEXT_PAIRS.map((p) => [...p]))('text %s on %s is at least 4.5:1', (fg, bg) => {
    expect(contrastRatio(colors[fg as Key], colors[bg as Key])).toBeGreaterThanOrEqual(4.5);
  });
  it.each(UI_PAIRS.map((p) => [...p]))('UI %s on %s is at least 3:1', (fg, bg) => {
    expect(contrastRatio(colors[fg as Key], colors[bg as Key])).toBeGreaterThanOrEqual(3);
  });
});

describe('theme shape', () => {
  it('light and dark define exactly the same tokens', () => {
    expect(Object.keys(darkColors).sort()).toEqual(Object.keys(lightColors).sort());
  });
  it('light values keep the original design tokens', () => {
    expect(lightColors).toMatchObject({
      primary: '#15803D', primaryDark: '#166534', surface: '#FFFFFF', onPrimary: '#FFFFFF', ink: '#0F172A', muted: '#64748B',
      border: '#E2E8F0', danger: '#B91C1C', warning: '#B45309', textMuted: '#4A5A52', fieldBorder: '#7F9087', cardBg: '#F7F9F7',
      chipBg: '#F1F4F1', divider: '#E4EAE5', tint: '#ECF5EF', tintStrong: '#E8F3EC', deep: '#0F3D2E', deepMuted: '#B7D3C5',
      accent: '#F5B93B', bubble: '#1B5242',
    });
  });
});
