import { useSyncExternalStore } from 'react';
import type { MaterializeResult } from '../../../contracts/services';

/** Last materializeDue outcome of this session, shared with the banner (it shows the "auto-post paused" notice). */
let last: MaterializeResult | null = null;
const listeners = new Set<() => void>();

export function setLastMaterialize(result: MaterializeResult): void {
  last = result;
  listeners.forEach((l) => l());
}

export function useAutoPostPaused(): boolean {
  return useSyncExternalStore(
    (l) => { listeners.add(l); return () => { listeners.delete(l); }; },
    () => last?.autoPostPaused === true,
    () => false,
  );
}
