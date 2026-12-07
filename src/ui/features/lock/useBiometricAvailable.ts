import { useEffect, useState } from 'react';
import { useSecurity } from '../../providers';

/** null while checking. */
export function useBiometricAvailable(): boolean | null {
  const { biometric } = useSecurity();
  const [available, setAvailable] = useState<boolean | null>(null);
  useEffect(() => {
    let cancelled = false;
    biometric.isAvailable().then((v) => { if (!cancelled) setAvailable(v); }, () => { if (!cancelled) setAvailable(false); });
    return () => { cancelled = true; };
  }, [biometric]);
  return available;
}
