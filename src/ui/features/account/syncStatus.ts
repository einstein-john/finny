import type { SyncStatusSnapshot } from '../../providers/syncRuntime';

export type SyncHeadline = 'not_configured' | 'signed_out' | 'not_enabled' | 'syncing' | 'offline' | 'auth_error' | 'error' | 'pending' | 'up_to_date';

/** Single place that decides what the status card says. Pure, so it is unit tested. */
export function syncHeadline(s: SyncStatusSnapshot): SyncHeadline {
  if (!s.signedIn) return s.configured ? 'signed_out' : 'not_configured';
  if (!s.enabled) return 'not_enabled';
  if (s.running) return 'syncing';
  if (s.authBlocked || s.lastReport?.errors.some((e) => e.code === 'auth')) return 'auth_error';
  if (!s.online) return 'offline';
  if (s.lastReport && !s.lastReport.ok) return 'error';
  if (s.pending > 0) return 'pending';
  return 'up_to_date';
}

/** Distinct short error codes of the last run (never contain tokens or URLs). */
export function errorCodes(s: SyncStatusSnapshot): string[] {
  return [...new Set((s.lastReport?.errors ?? []).map((e) => e.code))];
}

export function clockWarningOf(s: SyncStatusSnapshot): 'none' | 'warn' | 'strong' {
  return s.lastReport?.clockWarning ?? 'none';
}
