/** Non-colour design tokens. Stable exports (extracted from design/screens). */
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
