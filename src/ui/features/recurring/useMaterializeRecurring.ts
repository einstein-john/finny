import { useEffect } from 'react';
import { AppState } from 'react-native';
import { useServices } from '../shared/deps';
import { todayISO } from '../shared/format';
import { notifyDataChanged } from '../shared/refresh';
import { setLastMaterialize } from './recurringStore';

/**
 * Call once from the app root while the app is unlocked. Generates the occurrences that became due (lazy catch-up, no
 * scheduler) on start and each time the app returns to the foreground. Safe to repeat: materializeDue is idempotent.
 */
export function useMaterializeRecurring(enabled: boolean = true): void {
  const services = useServices();
  useEffect(() => {
    if (!enabled) return undefined;
    const run = () => {
      try {
        const result = services.recurring.materializeDue(todayISO());
        setLastMaterialize(result);
        if (result.created > 0 || result.autoPosted > 0) notifyDataChanged();
      } catch {
        // Leave existing data alone; the next foreground tries again.
      }
    };
    run();
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') run();
    });
    return () => sub.remove();
  }, [services, enabled]);
}
