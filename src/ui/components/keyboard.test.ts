import { describe, it, expect } from '@jest/globals';
import {
  KEYBOARD_AVOID_BEHAVIOR, REVEAL_BOTTOM_EXTRA, REVEAL_MARGIN, footerBottomPadding, keyboardVerticalOffset, scrollTargetToReveal, sheetBottomPadding,
} from './keyboard';

describe('keyboard avoidance helpers', () => {
  it('uses padding behaviour on every platform (Android is edge-to-edge in SDK 58)', () => {
    expect(KEYBOARD_AVOID_BEHAVIOR).toBe('padding');
  });

  it('keyboardVerticalOffset is the rounded window top, never negative or NaN', () => {
    expect(keyboardVerticalOffset(0)).toBe(0);
    expect(keyboardVerticalOffset(56.4)).toBe(56);
    expect(keyboardVerticalOffset(30, 10)).toBe(40);
    expect(keyboardVerticalOffset(-12)).toBe(0);
    expect(keyboardVerticalOffset(Number.NaN)).toBe(0);
    expect(keyboardVerticalOffset(Number.NaN, 8)).toBe(8);
  });

  it('footer drops the safe-area inset while the keyboard is open', () => {
    expect(footerBottomPadding({ insetBottom: 34, keyboardVisible: false })).toBe(42);
    expect(footerBottomPadding({ insetBottom: 0, keyboardVisible: false })).toBe(24);
    expect(footerBottomPadding({ insetBottom: 34, keyboardVisible: true })).toBe(16);
    expect(footerBottomPadding({ insetBottom: 34, keyboardVisible: false, noBottomInset: true })).toBe(8);
    expect(footerBottomPadding({ insetBottom: 34, keyboardVisible: true, noBottomInset: true })).toBe(8);
  });

  it('sheet panel drops the safe-area inset while the keyboard is open', () => {
    expect(sheetBottomPadding(34, false, 12)).toBe(46);
    expect(sheetBottomPadding(34, true, 12)).toBe(12);
  });
});

describe('scrollTargetToReveal', () => {
  const base = { height: 52, viewHeight: 400, margin: 24, bottomExtra: 72 };
  it('returns null when the input (plus its follow-up button room) is already visible', () => {
    expect(scrollTargetToReveal({ ...base, contentY: 100, scrollY: 0 })).toBeNull();
  });
  it('scrolls down so the input and the room below it fit', () => {
    // bottom = 500 + 52 + 24 + 72 = 648 ; viewport ends at 400 -> scroll to 248
    expect(scrollTargetToReveal({ ...base, contentY: 500, scrollY: 0 })).toBe(248);
  });
  it('scrolls up when the input is above the viewport', () => {
    expect(scrollTargetToReveal({ ...base, contentY: 300, scrollY: 600 })).toBe(276);
  });
  it('never scrolls above the content start', () => {
    expect(scrollTargetToReveal({ ...base, contentY: 10, scrollY: 50 })).toBe(0);
  });
  it('aligns the top when the viewport is too small for input + margins', () => {
    expect(scrollTargetToReveal({ contentY: 500, height: 52, scrollY: 0, viewHeight: 120, margin: 24, bottomExtra: 72 })).toBe(476);
  });
  it('ignores an unmeasured viewport', () => {
    expect(scrollTargetToReveal({ ...base, contentY: 500, scrollY: 0, viewHeight: 0 })).toBeNull();
  });
  it('has sensible defaults', () => {
    expect(REVEAL_MARGIN).toBeGreaterThan(0);
    expect(REVEAL_BOTTOM_EXTRA).toBeGreaterThan(REVEAL_MARGIN);
    expect(scrollTargetToReveal({ contentY: 100, height: 52, scrollY: 0, viewHeight: 400 })).toBeNull();
  });
});
