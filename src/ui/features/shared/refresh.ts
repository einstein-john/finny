import { useCallback, useState, useSyncExternalStore } from 'react';
import { useFocusEffect } from 'expo-router';
import { t } from '../../../i18n';

/**
 * Tiny change bus so budget/summary/list numbers refresh right after a write (ADR-004).
 * Writers call notifyDataChanged(); readers use useFocusData(), which also reloads on screen focus.
 */
let version = 0;
const listeners = new Set<() => void>();

export function notifyDataChanged(): void {
  version += 1;
  listeners.forEach((l) => l());
}

function subscribe(l: () => void): () => void {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
}

export function useDataVersion(): number {
  return useSyncExternalStore(subscribe, () => version, () => version);
}

export interface FocusData<T> {
  data: T | undefined;
  error: string | null;
  loading: boolean;
  reload: () => void;
}

/** Runs the (synchronous) service read on focus, on data change and when deps change. */
export function useFocusData<T>(load: () => T, deps: readonly unknown[]): FocusData<T> {
  const dataVersion = useDataVersion();
  const [state, setState] = useState<{ data: T | undefined; error: string | null; loading: boolean }>({
    data: undefined, error: null, loading: true,
  });
  const [tick, setTick] = useState(0);

  const run = useCallback(() => {
    try {
      setState({ data: load(), error: null, loading: false });
    } catch (e) {
      setState({ data: undefined, error: e instanceof Error ? e.message : t('shared.error.generic'), loading: false });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, dataVersion, tick]);

  useFocusEffect(run);

  return { ...state, reload: () => setTick((n) => n + 1) };
}

/**
 * Pending "Undo delete" handle, shared so a delete done on the detail screen can offer Undo
 * on the screen we navigate back to. Session-only (services' undo handles are session-valid).
 */
export interface PendingUndo { id: string; message: string }
let pendingUndo: PendingUndo | null = null;
const undoListeners = new Set<() => void>();

export function setPendingUndo(u: PendingUndo | null): void {
  pendingUndo = u;
  undoListeners.forEach((l) => l());
}

export function usePendingUndo(): PendingUndo | null {
  return useSyncExternalStore(
    (l) => { undoListeners.add(l); return () => { undoListeners.delete(l); }; },
    () => pendingUndo,
    () => pendingUndo,
  );
}
