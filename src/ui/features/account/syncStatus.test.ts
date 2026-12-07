import { describe, expect, it } from '@jest/globals';
import type { SyncReport } from '../../../contracts/sync';
import type { SyncStatusSnapshot } from '../../providers/syncRuntime';
import { clockWarningOf, errorCodes, syncHeadline } from './syncStatus';

const report = (over: Partial<SyncReport> = {}): SyncReport => ({
  ok: true, startedAt: 0, finishedAt: 1, pushed: 0, conflictsWon: 0, conflictsLost: 0, rejected: 0, parked: 0, pulled: 0,
  pullSkipped: 0, pullPages: 1, notices: [], errors: [], clockWarning: 'none', clockOffsetMs: 0, ...over,
});
const snap = (over: Partial<SyncStatusSnapshot> = {}): SyncStatusSnapshot => ({
  configured: true, signedIn: true, enabled: true, online: true, running: false, lastSyncedAt: 1, pending: 0,
  clockOffsetMs: 0, lastReport: report(), authBlocked: false, ...over,
});

describe('syncHeadline', () => {
  it('covers signed-out states', () => {
    expect(syncHeadline(snap({ signedIn: false, configured: false }))).toBe('not_configured');
    expect(syncHeadline(snap({ signedIn: false }))).toBe('signed_out');
    expect(syncHeadline(snap({ enabled: false }))).toBe('not_enabled');
  });
  it('prefers syncing, then auth, offline, error, pending', () => {
    expect(syncHeadline(snap({ running: true, online: false }))).toBe('syncing');
    expect(syncHeadline(snap({ authBlocked: true }))).toBe('auth_error');
    expect(syncHeadline(snap({ online: false }))).toBe('offline');
    expect(syncHeadline(snap({ lastReport: report({ ok: false, errors: [{ stage: 'push', code: 'server', retryable: true }] }) }))).toBe('error');
    expect(syncHeadline(snap({ pending: 3 }))).toBe('pending');
    expect(syncHeadline(snap())).toBe('up_to_date');
  });
  it('exposes distinct error codes and the clock warning', () => {
    const e = { stage: 'push' as const, code: 'server', retryable: true };
    const s = snap({ lastReport: report({ ok: false, errors: [e, e], clockWarning: 'warn' }) });
    expect(errorCodes(s)).toEqual(['server']);
    expect(clockWarningOf(s)).toBe('warn');
    expect(clockWarningOf(snap({ lastReport: null }))).toBe('none');
  });
});
