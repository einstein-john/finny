/**
 * Colour tokens (ADR-019). The ONLY place hex colour literals may live in src/ui and app/ (enforced by themeLiterals.test.ts).
 * Light values are the original design tokens (design/screens) and must not change. Dark values are WCAG-checked in contrast.test.ts.
 */

/** Brand areas (welcome hero, lock, camera, logo) are the same in both schemes; text on them uses these. */
export const brandColors = {
  /** Deep green hero backdrop (welcome / lock / loading). */
  deep: '#0F3D2E',
  /** Muted text on `deep`. */
  deepMuted: '#B7D3C5',
  /** Amber accent (accent button, welcome bubble). */
  accent: '#F5B93B',
  /** Chat bubble on `deep`. */
  bubble: '#1B5242',
  /** Text/icons on brand or category-colour fills; white in both schemes. */
  onDark: '#FFFFFF',
  /** Text/icons on `accent` fills; dark in both schemes. */
  onAccent: '#0F172A',
  /** Brand green for the logo tile and on-camera controls: not the scheme's `primary`, so white on it stays 5:1 in both. */
  brandGreen: '#15803D',
  /** Receipt camera overlay (always dark, over the live preview). */
  cameraBg: '#0B1410',
  cameraText: '#E2E8F0',
  cameraError: '#FCA5A5',
  cameraControl: 'rgba(0,0,0,0.55)',
} as const;

export interface ThemeColors {
  /** Screen background. */
  bg: string;
  /** Raised surfaces: inputs, sheets, tab bar, selected segment. */
  surface: string;
  /** Soft grouped surface (cards, bubbles). */
  cardBg: string;
  /** Tracks, pressed rows, segmented backdrop, quiet chips. */
  chipBg: string;
  /** Selected / info tint behind brand-coloured content. */
  tint: string;
  /** Slightly stronger tint (initial badge in transaction rows). */
  tintStrong: string;
  /** Primary text. */
  ink: string;
  /** Secondary text on bg/surface only (not on cardBg/chipBg; use textMuted there). */
  muted: string;
  /** Secondary text on any surface. */
  textMuted: string;
  /** Hairline separators (decorative, no contrast requirement). */
  border: string;
  divider: string;
  /** Boundary of inputs and controls (needs 3:1). */
  fieldBorder: string;
  /** Fills: buttons, FAB, bars, active tab. */
  primary: string;
  /** Green used for TEXT (links, income). */
  primaryDark: string;
  /** Text/icons on `primary` and `danger` fills. */
  onPrimary: string;
  danger: string;
  warning: string;
  /** Default icon colour (settings rows, checks). */
  icon: string;
  /** Snackbar surface, its text and its action. */
  snackbar: string;
  onSnackbar: string;
  snackbarAction: string;
  /** Modal scrims. */
  scrim: string;
  scrimBrand: string;
  deep: string;
  deepMuted: string;
  accent: string;
  bubble: string;
  onDark: string;
  onAccent: string;
  brandGreen: string;
  cameraBg: string;
  cameraText: string;
  cameraError: string;
  cameraControl: string;
  /** Ring around category colour swatches (the stored colours are fixed, so the ring keeps them visible). */
  swatchRing: string;
}

export const lightColors: ThemeColors = {
  bg: '#FFFFFF',
  surface: '#FFFFFF',
  cardBg: '#F7F9F7',
  chipBg: '#F1F4F1',
  tint: '#ECF5EF',
  tintStrong: '#E8F3EC',
  ink: '#0F172A',
  muted: '#64748B',
  textMuted: '#4A5A52',
  border: '#E2E8F0',
  divider: '#E4EAE5',
  fieldBorder: '#7F9087',
  primary: '#15803D',
  primaryDark: '#166534',
  onPrimary: '#FFFFFF',
  danger: '#B91C1C',
  warning: '#B45309',
  icon: '#0F3D2E',
  snackbar: '#0F172A',
  onSnackbar: '#FFFFFF',
  snackbarAction: '#86EFAC',
  scrim: 'rgba(15,23,42,0.4)',
  scrimBrand: 'rgba(15,61,46,0.45)',
  swatchRing: '#FFFFFF',
  ...brandColors,
};

/** Near-black green-tinted neutrals; greens lightened so text/icons stay readable. */
export const darkColors: ThemeColors = {
  bg: '#0B1210',
  surface: '#121A17',
  cardBg: '#17211D',
  chipBg: '#1F2B26',
  tint: '#16291F',
  tintStrong: '#1B3326',
  ink: '#E6EEE9',
  muted: '#9DB0A6',
  textMuted: '#A9BBB1',
  border: '#26332D',
  divider: '#2A3832',
  fieldBorder: '#78897F',
  primary: '#22C55E',
  primaryDark: '#4ADE80',
  onPrimary: '#04210F',
  danger: '#F87171',
  warning: '#FBBF24',
  icon: '#86D1A8',
  snackbar: '#26332D',
  onSnackbar: '#E6EEE9',
  snackbarAction: '#86EFAC',
  scrim: 'rgba(0,0,0,0.6)',
  scrimBrand: 'rgba(0,0,0,0.6)',
  swatchRing: '#78897F',
  ...brandColors,
};
