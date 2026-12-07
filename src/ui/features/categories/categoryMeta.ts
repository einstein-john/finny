import type { MessageKey } from '../../../i18n';
import type { IconName } from '../../components';

export const CATEGORY_ICONS: IconName[] = ['food', 'bus', 'home2', 'bolt', 'ticket', 'tag'];
/** Translation keys for the icon and colour names; resolve with t() where shown. */
export const CATEGORY_ICON_LABELS: Record<string, MessageKey> = {
  food: 'categories.icon.food', bus: 'categories.icon.bus', home2: 'categories.icon.home2',
  bolt: 'categories.icon.bolt', ticket: 'categories.icon.ticket', tag: 'categories.icon.tag',
};
export const CATEGORY_COLORS = ['#15803D', '#F5B93B', '#0F766E', '#1D4ED8', '#7C3AED', '#B42318'];
export const COLOR_NAMES: Record<string, MessageKey> = {
  '#15803D': 'categories.color.green', '#F5B93B': 'categories.color.amber', '#0F766E': 'categories.color.teal',
  '#1D4ED8': 'categories.color.blue', '#7C3AED': 'categories.color.purple', '#B42318': 'categories.color.red',
};

export const isIconName = (v: string | null): v is IconName => v !== null && (CATEGORY_ICONS as string[]).includes(v);

/** First day of the current month in the device calendar, YYYY-MM-01. */
export function currentPeriodStart(now: Date = new Date()): string {
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-01`;
}
