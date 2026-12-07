import { getDeviceLocaleTag } from '../../../i18n';

/** Date and time in the device locale (ADR-017: formatting follows the device, not the UI language). */
export function formatDateTime(epochMs: number): string {
  return new Intl.DateTimeFormat(getDeviceLocaleTag(), { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(epochMs));
}
