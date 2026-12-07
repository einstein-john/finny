import React from 'react';
import { useWindowDimensions, View } from 'react-native';
import { Button, type ButtonProps } from './Button';
import { ACTION_GAP, actionFlex, actionRowLayout } from './actionRow';

export type ActionRowButton = Omit<ButtonProps, 'style'>;

export interface ActionRowProps {
  /** The action the app wants the user to take (for risky choices: the SAFE one). Slightly wider. */
  primary: ActionRowButton;
  /** The other action. Narrower and visually quieter (pass variant 'secondary', 'ghost' or 'dangerQuiet'). */
  secondary: ActionRowButton;
  /** Two peer actions where neither is preferred (e.g. 'Scan' / 'Type it in' under a full-width primary): equal widths. */
  balanced?: boolean;
}

/**
 * Two actions side by side. Secondary sits at the start edge and primary at the end edge; `row` flips under RTL.
 * Equal height (the row stretches), long labels wrap instead of overflowing, and at very large font scales the pair
 * stacks with the primary action first.
 */
export function ActionRow({ primary, secondary, balanced }: ActionRowProps) {
  const { fontScale } = useWindowDimensions();
  const layout = actionRowLayout(fontScale);
  const flex = actionFlex(layout, balanced);
  const stacked = layout === 'column';
  return (
    <View style={{ flexDirection: stacked ? 'column-reverse' : 'row', gap: ACTION_GAP, alignItems: 'stretch', alignSelf: 'stretch' }}>
      <Button {...secondary} variant={secondary.variant ?? 'secondary'} style={stacked ? undefined : { flex: flex.secondary, minHeight: 54, minWidth: 0 }} />
      <Button {...primary} variant={primary.variant ?? 'primary'} style={stacked ? undefined : { flex: flex.primary, minHeight: 54, minWidth: 0 }} />
    </View>
  );
}
