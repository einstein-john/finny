import type { LockController, LockState } from '../contracts/security';

export const DEFAULT_GRACE_MS = 30_000;

export function createLockController(opts: { graceMs?: number } = {}): LockController {
  const graceMs = opts.graceMs ?? DEFAULT_GRACE_MS;
  let state: LockState = 'locked'; // always start locked
  let backgroundedAt: number | null = null;

  return {
    state: () => state,
    onBackground(now) {
      backgroundedAt = now;
    },
    onForeground(now) {
      // Unknown background time, or a clock that went backwards, fails closed.
      if (state === 'unlocked' && (backgroundedAt === null || now < backgroundedAt || now - backgroundedAt >= graceMs)) {
        state = 'locked';
      }
      backgroundedAt = null;
    },
    unlock() {
      state = 'unlocked';
      backgroundedAt = null;
    },
  };
}
