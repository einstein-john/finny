/** Design tokens extracted from design/screens (Finny design canvas). Source of truth for UI colours. */
export const colors = {
  primary: '#15803D',
  primaryDark: '#166534',
  surface: '#FFFFFF',
  onPrimary: '#FFFFFF',
  // `ink` is the design's text token ({{ink}}); the canvas resolves it at runtime. Verify against design/screens/canvas.json.
  ink: '#0F172A',
  muted: '#64748B',
  border: '#E2E8F0',
  danger: '#B91C1C',
  warning: '#B45309',
} as const;

export const fonts = {
  body: 'Inter_400Regular',
  bodyMedium: 'Inter_500Medium',
  bodySemi: 'Inter_600SemiBold',
  display: 'SpaceGrotesk_600SemiBold',
} as const;

export const spacing = { xs: 4, sm: 8, md: 12, lg: 20, xl: 28 } as const;
export const radius = { sm: 8, md: 12, lg: 16, pill: 999 } as const;
/** Design: min touch target 44. */
export const hit = 44;
