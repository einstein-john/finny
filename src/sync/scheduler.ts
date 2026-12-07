import type { SyncReport } from '../contracts/sync';

export interface SchedulerPorts {
  now(): number;
  setTimer(fn: () => void, ms: number): unknown;
  clearTimer(handle: unknown): void;
  isOnline(): boolean;
  /** Signed in and sync enabled on this device. */
  isSyncActive(): boolean | Promise<boolean>;
  runSync(): Promise<SyncReport>;
  random?(): number;
}
export interface SchedulerConfig {
  debounceMs: number; intervalMs: number; backoffBaseMs: number; backoffMaxMs: number;
}
export const SCHEDULER_DEFAULTS: SchedulerConfig = { debounceMs: 5_000, intervalMs: 15 * 60_000, backoffBaseMs: 10_000, backoffMaxMs: 15 * 60_000 };

export type SyncTrigger = 'foreground' | 'local_write' | 'interval' | 'online' | 'manual';

/**
 * Pure sync policy: foreground sync, debounced sync after local writes, interval while foregrounded,
 * exponential backoff after failures, manual 'Sync now' (bypasses backoff), skip while offline/inactive.
 * An auth failure stops automatic syncing until resume() or a manual run.
 */
export class SyncScheduler {
  private foreground = false;
  private failures = 0;
  private backoffUntil = 0;
  private authBlocked = false;
  private debounceTimer: unknown = null;
  private intervalTimer: unknown = null;
  private retryTimer: unknown = null;
  private running: Promise<SyncReport | null> | null = null;
  readonly cfg: SchedulerConfig;

  constructor(private readonly p: SchedulerPorts, cfg: Partial<SchedulerConfig> = {}) { this.cfg = { ...SCHEDULER_DEFAULTS, ...cfg }; }

  onForeground(): void { this.foreground = true; this.armInterval(); void this.trigger('foreground'); }
  onBackground(): void { this.foreground = false; this.clear('debounceTimer'); this.clear('intervalTimer'); this.clear('retryTimer'); }
  onLocalWrite(): void {
    if (!this.foreground) return;
    this.clear('debounceTimer');
    this.debounceTimer = this.p.setTimer(() => { this.debounceTimer = null; void this.trigger('local_write'); }, this.cfg.debounceMs);
  }
  onOnline(): void { if (this.foreground) void this.trigger('online'); }
  /** After a fresh sign-in following an auth failure. */
  resume(): void { this.authBlocked = false; if (this.foreground) void this.trigger('manual'); }
  dispose(): void { this.onBackground(); }

  /** Manual 'Sync now'. Returns null when skipped (offline / inactive). */
  syncNow(): Promise<SyncReport | null> { return this.trigger('manual'); }

  status(): { failures: number; backoffUntil: number; authBlocked: boolean; foreground: boolean } {
    return { failures: this.failures, backoffUntil: this.backoffUntil, authBlocked: this.authBlocked, foreground: this.foreground };
  }

  private clear(k: 'debounceTimer' | 'intervalTimer' | 'retryTimer'): void {
    if (this[k] !== null) { this.p.clearTimer(this[k]); this[k] = null; }
  }
  private armInterval(): void {
    this.clear('intervalTimer');
    if (!this.foreground) return;
    this.intervalTimer = this.p.setTimer(() => { this.intervalTimer = null; void this.trigger('interval'); }, this.cfg.intervalMs);
  }

  private async trigger(why: SyncTrigger): Promise<SyncReport | null> {
    if (this.running) return this.running;
    const manual = why === 'manual';
    if (!manual && (this.authBlocked || !this.foreground)) return null;
    if (!this.p.isOnline() || !(await this.p.isSyncActive())) return null;
    const wait = this.backoffUntil - this.p.now();
    if (!manual && wait > 0) { this.armRetry(wait); return null; }
    this.running = this.execute();
    try { return await this.running; } finally { this.running = null; }
  }

  private async execute(): Promise<SyncReport | null> {
    let rep: SyncReport | null = null;
    try { rep = await this.p.runSync(); } catch { /* treated as failure */ }
    if (rep && rep.ok) { this.failures = 0; this.backoffUntil = 0; }
    else {
      if (rep?.errors.some((e) => e.code === 'auth')) this.authBlocked = true;
      this.failures++;
      const exp = Math.min(this.cfg.backoffMaxMs, this.cfg.backoffBaseMs * 2 ** (this.failures - 1));
      const jitter = 0.8 + 0.4 * (this.p.random ? this.p.random() : 0.5);
      this.backoffUntil = this.p.now() + Math.round(exp * jitter);
      if (!this.authBlocked) this.armRetry(this.backoffUntil - this.p.now());
    }
    this.armInterval();
    return rep;
  }

  private armRetry(ms: number): void {
    this.clear('retryTimer');
    if (!this.foreground) return;
    this.retryTimer = this.p.setTimer(() => { this.retryTimer = null; void this.trigger('interval'); }, Math.max(0, ms));
  }
}
