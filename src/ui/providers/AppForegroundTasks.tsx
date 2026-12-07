import { useAutoRefreshRates } from '../features/rates/useAutoRefreshRates';
import { useMaterializeRecurring } from '../features/recurring/useMaterializeRecurring';
import { useLockGate } from './LockGateProvider';

/** Runs the foreground catch-up work (recurring occurrences, daily rates refresh) only while the app is unlocked. */
export function AppForegroundTasks() {
  const { gate } = useLockGate();
  const unlocked = gate === 'unlocked';
  useMaterializeRecurring(unlocked);
  useAutoRefreshRates(unlocked);
  return null;
}
