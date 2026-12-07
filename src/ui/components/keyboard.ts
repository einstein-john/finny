/**
 * Pure helpers for keyboard handling (no React Native imports, so they are unit-testable under jest/node).
 *
 * Android in Expo SDK 58 is edge-to-edge: the window is no longer resized by the keyboard (`adjustResize` is a no-op),
 * so every platform must avoid the keyboard in JS. RN 0.88's KeyboardAvoidingView does that on both platforms from
 * keyboard events, hence one behaviour for both.
 */
export const KEYBOARD_AVOID_BEHAVIOR = 'padding' as const;

/** Breathing room kept between a revealed input and the edge of the scroll viewport. */
export const REVEAL_MARGIN = 24;
/** Extra room kept BELOW a revealed input so the action button that follows it is not left under the keyboard. */
export const REVEAL_BOTTOM_EXTRA = 72;

/**
 * KeyboardAvoidingView measures its frame relative to its PARENT, but compares it with the keyboard's SCREEN
 * coordinates. `keyboardVerticalOffset` must therefore be the window-space top of the container (header above,
 * offline banner above, ...). Never negative, never fractional.
 */
export function keyboardVerticalOffset(windowY: number, extra = 0): number {
  if (!Number.isFinite(windowY)) return Math.max(0, Math.round(extra));
  return Math.max(0, Math.round(windowY + extra));
}

/**
 * Bottom padding for a pinned footer / sheet. With the keyboard open the keyboard (not the gesture bar) is the
 * bottom edge, so the safe-area inset must be dropped or it shows as an empty band above the keyboard.
 */
export function footerBottomPadding(opts: { insetBottom: number; keyboardVisible: boolean; noBottomInset?: boolean; base?: number }): number {
  const base = opts.base ?? 8;
  if (opts.noBottomInset) return base;
  if (opts.keyboardVisible) return base + 8;
  return Math.max(opts.insetBottom, 16) + base;
}

/** Bottom padding of a bottom sheet panel (same rule: no safe-area band above an open keyboard). */
export function sheetBottomPadding(insetBottom: number, keyboardVisible: boolean, base: number): number {
  return keyboardVisible ? base : insetBottom + base;
}

/**
 * Where to scroll so a focused input (given in scroll-content coordinates) is fully inside the viewport.
 * Returns the new scrollY, or null when it is already visible. An input taller than the viewport is aligned to the top.
 */
export function scrollTargetToReveal(a: { contentY: number; height: number; scrollY: number; viewHeight: number; margin?: number; bottomExtra?: number }): number | null {
  const margin = a.margin ?? REVEAL_MARGIN;
  if (!(a.viewHeight > 0)) return null;
  const top = a.contentY - margin;
  const bottom = a.contentY + a.height + margin + (a.bottomExtra ?? REVEAL_BOTTOM_EXTRA);
  if (top < a.scrollY) return Math.max(0, top);
  if (bottom > a.scrollY + a.viewHeight) {
    const target = bottom - a.viewHeight;
    return target > top ? Math.max(0, top) : Math.max(0, target);
  }
  return null;
}
