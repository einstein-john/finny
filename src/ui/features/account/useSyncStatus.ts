import { useCallback, useEffect, useState } from 'react';
import { useSync } from '../../providers';
import type { SyncStatusSnapshot } from '../../providers/syncRuntime';

/** Live snapshot of the sync state; refreshes on every sync event and on demand. */
export function useSyncStatus(): { status: SyncStatusSnapshot | null; refresh: () => Promise<void> } {
  const sync = useSync();
  const [status, setStatus] = useState<SyncStatusSnapshot | null>(null);
  const refresh = useCallback(async () => { setStatus(await sync.getStatus()); }, [sync]);
  useEffect(() => {
    let alive = true;
    const load = () => { void sync.getStatus().then((s) => { if (alive) setStatus(s); }); };
    load();
    const off = sync.subscribe(load);
    return () => { alive = false; off(); };
  }, [sync]);
  return { status, refresh };
}
