import { describe, it, expect } from '@jest/globals';
import { SyncScheduler } from './scheduler';
import type { SyncReport } from '../contracts/sync';

const rep = (ok: boolean, code = 'network'): SyncReport => ({
  ok, startedAt: 0, finishedAt: 0, pushed: 0, conflictsWon: 0, conflictsLost: 0, rejected: 0, parked: 0, pulled: 0, pullSkipped: 0,
  pullPages: 0, notices: [], errors: ok ? [] : [{ stage: 'push', code, retryable: true }], clockWarning: 'none', clockOffsetMs: 0,
});

function rig(results: SyncReport[] = []) {
  let now = 0; let seq = 0; let online = true; let active = true; let runs = 0;
  const timers = new Map<number, { at: number; fn: () => void }>();
  const s = new SyncScheduler({
    now: () => now, setTimer: (fn, ms) => { timers.set(++seq, { at: now + ms, fn }); return seq; },
    clearTimer: (h) => { timers.delete(h as number); }, isOnline: () => online, isSyncActive: () => active,
    runSync: async () => { runs++; return results.shift() ?? rep(true); }, random: () => 0.5,
  });
  const advance = async (ms: number) => {
    const end = now + ms;
    for (;;) {
      const next = [...timers.entries()].filter(([, t]) => t.at <= end).sort((x, y) => x[1].at - y[1].at)[0];
      if (!next) break;
      timers.delete(next[0]); now = Math.max(now, next[1].at); next[1].fn();
      await Promise.resolve(); await Promise.resolve(); await Promise.resolve();
    }
    now = end;
  };
  return { s, advance, runs: () => runs, set: (o: { online?: boolean; active?: boolean }) => { online = o.online ?? online; active = o.active ?? active; }, timers };
}
const flush = () => new Promise((r) => setImmediate(r));

describe('SyncScheduler', () => {
  it('syncs on foreground', async () => {
    const r = rig(); r.s.onForeground(); await flush();
    expect(r.runs()).toBe(1);
  });
  it('debounces local writes by 5s', async () => {
    const r = rig(); r.s.onForeground(); await flush();
    r.s.onLocalWrite(); await r.advance(3000); r.s.onLocalWrite(); await r.advance(4000);
    expect(r.runs()).toBe(1);
    await r.advance(1500); await flush();
    expect(r.runs()).toBe(2);
  });
  it('runs every 15 min while foregrounded, stops in background', async () => {
    const r = rig(); r.s.onForeground(); await flush();
    await r.advance(15 * 60_000); await flush();
    expect(r.runs()).toBe(2);
    r.s.onBackground(); await r.advance(60 * 60_000); await flush();
    expect(r.runs()).toBe(2);
  });
  it('exponential backoff after failures; manual bypasses it; success resets', async () => {
    const r = rig([rep(false), rep(false), rep(true)]); r.s.onForeground(); await flush();
    expect(r.s.status().failures).toBe(1);
    await r.advance(9_000); await flush(); expect(r.runs()).toBe(1);   // base 10s
    await r.advance(2_000); await flush(); expect(r.runs()).toBe(2);
    expect(r.s.status().failures).toBe(2);
    await r.advance(15_000); await flush(); expect(r.runs()).toBe(2);  // now 20s
    await r.advance(6_000); await flush(); expect(r.runs()).toBe(3);
    expect(r.s.status().failures).toBe(0);
    const m = rig([rep(false)]); m.s.onForeground(); await flush();
    await m.s.syncNow(); expect(m.runs()).toBe(2);
  });
  it('skips while offline or inactive; online event resumes', async () => {
    const r = rig(); r.set({ online: false }); r.s.onForeground(); await flush();
    expect(r.runs()).toBe(0);
    expect(await r.s.syncNow()).toBeNull();
    r.set({ online: true }); r.s.onOnline(); await flush();
    expect(r.runs()).toBe(1);
    r.set({ active: false }); expect(await r.s.syncNow()).toBeNull();
  });
  it('auth failure stops automatic syncing until resume', async () => {
    const r = rig([rep(false, 'auth')]); r.s.onForeground(); await flush();
    await r.advance(60 * 60_000); await flush();
    expect(r.runs()).toBe(1);
    r.s.resume(); await flush();
    expect(r.runs()).toBe(2);
  });
});
