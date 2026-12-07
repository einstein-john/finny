import { useEffect } from 'react';
import { AppState } from 'react-native';
import { useServices } from '../shared/deps';
import { notifyDataChanged } from '../shared/refresh';
import { isOnline } from './isOnline';
import { runRatesRefresh } from './refreshRatesNow';

/** After a failed automatic attempt, wait this long before trying again, so a bad connection is not retried on every foreground. */
export const AUTO_RETRY_AFTER_MS = 15 * 60 * 1000;

/**
 * Call once from the app root while the app is unlocked. In automatic mode it refreshes rates when the last fetch is
 * over 24 hours old, on start and each time the app returns to the foreground. Manual mode never fetches.
 * Failures are silent: saved rates stay in use and the rates status label tells the user how old they are.
 */
export function useAutoRefreshRates(enabled: boolean = true): void {
  const services = useServices();
  useEffect(() => {
    if (!enabled) return undefined;
    let lastFailedAt: number | null = null;
    const attempt = async () => {
      const now = Date.now();
      if (lastFailedAt !== null && now >= lastFailedAt && now - lastFailedAt < AUTO_RETRY_AFTER_MS) return;
      const outcome = await runRatesRefresh({ services, online: isOnline }, { explicit: false });
      if (outcome.kind !== 'done') return;
      if (outcome.result.ok) {
        lastFailedAt = null;
        notifyDataChanged();
      } else {
        lastFailedAt = Date.now();
      }
    };
    void attempt();
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') void attempt();
    });
    return () => sub.remove();
  }, [services, enabled]);
}
