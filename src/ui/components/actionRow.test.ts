import { describe, it, expect } from '@jest/globals';
import { ACTION_FLEX, ACTION_GAP, STACK_FONT_SCALE, actionFlex, actionRowLayout } from './actionRow';

describe('ActionRow layout rules', () => {
  it('primary is slightly wider than secondary, not dramatically', () => {
    expect(ACTION_FLEX.primary).toBeGreaterThan(ACTION_FLEX.secondary);
    expect(ACTION_FLEX.primary / ACTION_FLEX.secondary).toBeLessThanOrEqual(1.5);
    expect(ACTION_GAP).toBe(12);
  });
  it('stays a row at normal and moderately large font scales', () => {
    expect(actionRowLayout(1)).toBe('row');
    expect(actionRowLayout(1.3)).toBe('row');
  });
  it('stacks at very large font scales', () => {
    expect(actionRowLayout(STACK_FONT_SCALE)).toBe('column');
    expect(actionRowLayout(2)).toBe('column');
  });
  it('weights: role-based in a row, equal when balanced, none when stacked', () => {
    expect(actionFlex('row')).toEqual({ primary: 1.4, secondary: 1 });
    expect(actionFlex('row', true)).toEqual({ primary: 1, secondary: 1 });
    expect(actionFlex('column')).toEqual({ primary: undefined, secondary: undefined });
    expect(actionFlex('column', true)).toEqual({ primary: undefined, secondary: undefined });
  });
});
