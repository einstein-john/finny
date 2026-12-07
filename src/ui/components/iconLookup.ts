import { ICON_DATA } from './iconData.generated';
import type { IconData } from './iconXml';

export type IconName = keyof typeof ICON_DATA;

/** Data for a name; unknown names (old stored codes) fall back to 'other'. */
export function resolveIconData(name: string): IconData {
  return (ICON_DATA as Record<string, IconData>)[name] ?? ICON_DATA.other;
}
