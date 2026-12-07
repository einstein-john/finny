/** Pure layout rules for ActionRow (no React Native imports). */

/** The action we want the user to take is only slightly wider than the other: 1.4 : 1, not dramatic. */
export const ACTION_FLEX = { primary: 1.4, secondary: 1 } as const;
export const ACTION_GAP = 12;
/** At or above this system font scale two labels no longer fit side by side; the row stacks (primary first). */
export const STACK_FONT_SCALE = 1.6;

export type ActionRowLayout = 'row' | 'column';

export function actionRowLayout(fontScale: number): ActionRowLayout {
  return fontScale >= STACK_FONT_SCALE ? 'column' : 'row';
}

/** Flex weights per role (`balanced` = two peer actions with no preferred one: equal widths). In a stacked layout every button is full width, so weights are dropped. */
export function actionFlex(layout: ActionRowLayout, balanced = false): { primary: number | undefined; secondary: number | undefined } {
  if (layout !== 'row') return { primary: undefined, secondary: undefined };
  return balanced ? { primary: 1, secondary: 1 } : { primary: ACTION_FLEX.primary, secondary: ACTION_FLEX.secondary };
}
