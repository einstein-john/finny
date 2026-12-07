import type { IconName } from '../../components';

export const CATEGORY_ICONS: IconName[] = ['food', 'bus', 'home2', 'bolt', 'ticket', 'tag'];
export const CATEGORY_ICON_LABELS: Record<string, string> = { food: 'Food', bus: 'Transport', home2: 'Home', bolt: 'Utilities', ticket: 'Fun', tag: 'Tag' };
export const CATEGORY_COLORS = ['#15803D', '#F5B93B', '#0F766E', '#1D4ED8', '#7C3AED', '#B42318'];
export const COLOR_NAMES: Record<string, string> = {
  '#15803D': 'Green', '#F5B93B': 'Amber', '#0F766E': 'Teal', '#1D4ED8': 'Blue', '#7C3AED': 'Purple', '#B42318': 'Red',
};

export const isIconName = (v: string | null): v is IconName => v !== null && (CATEGORY_ICONS as string[]).includes(v);

/** First day of the current month in the device calendar, YYYY-MM-01. */
export function currentPeriodStart(now: Date = new Date()): string {
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-01`;
}
