import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { AppState } from 'react-native';
import { track } from '../../core/analytics';
import { restoreAnalyticsConsent } from '../features/settings/analyticsConsent';
import { useSecurity } from './SecurityProvider';
import { useServices } from './ServicesProvider';

/**
 * 'onboarding' = first launch (no completed onboarding); 'locked' = lock screen; 'unlocked' = app content.
 * The Lock gate is a single source of truth read by app/_layout.tsx to guard routes.
 */
export type GateState = 'onboarding' | 'locked' | 'unlocked';

export type LockType = 'pin' | 'biometric_pin';

export const SETTING_KEYS = {
  onboardingCompleted: 'onboarding_completed',
  usageMode: 'usage_mode',
  lockType: 'lock_type',
  biometricEnabled: 'biometric_enabled',
} as const;

interface LockGateValue {
  gate: GateState;
  /** Marks onboarding done (settings already written by the caller) and enters the app unlocked. */
  completeOnboarding: () => void;
  /** Call after a successful PIN / biometric check. */
  unlock: () => void;
  /** Call after local data was erased: back to onboarding. */
  restartOnboarding: () => void;
  lockNow: () => void;
}

const LockGateContext = createContext<LockGateValue | null>(null);

export function LockGateProvider({ children }: { children: React.ReactNode }) {
  const services = useServices();
  const { lock, pin } = useSecurity();
  const [gate, setGate] = useState<GateState>(() => {
    const done = services.settings.get<boolean>(SETTING_KEYS.onboardingCompleted) === true;
    return done ? 'locked' : 'onboarding';
  });

  // Consent is off unless the user turned it on in Settings; restore it before anything can be tracked.
  useEffect(() => { restoreAnalyticsConsent(services); }, [services]);

  const unlock = useCallback(() => {
    lock.unlock();
    setGate('unlocked');
  }, [lock]);

  const completeOnboarding = useCallback(() => {
    services.settings.set(SETTING_KEYS.onboardingCompleted, true);
    track('lock_type_chosen', { kind: services.settings.get<string>(SETTING_KEYS.lockType) === 'biometric_pin' ? 'biometric' : 'pin' });
    track('onboarding_completed');
    lock.unlock();
    setGate('unlocked');
  }, [lock, services]);

  const restartOnboarding = useCallback(() => setGate('onboarding'), []);
  const lockNow = useCallback(() => setGate((g) => (g === 'unlocked' ? 'locked' : g)), []);

  // Safety net: if onboarding was marked complete but no PIN exists (interrupted setup), fall back to onboarding.
  useEffect(() => {
    if (gate !== 'locked') return;
    let cancelled = false;
    pin.isPinSet().then((set) => {
      if (!cancelled && !set) setGate('onboarding');
    }).catch(() => undefined);
    return () => { cancelled = true; };
  }, [gate, pin]);

  // Re-lock on background -> active via the LockController (it decides based on the grace period).
  useEffect(() => {
    const sub = AppState.addEventListener('change', (next) => {
      const now = Date.now();
      if (next === 'background' || next === 'inactive') {
        lock.onBackground(now);
      } else if (next === 'active') {
        lock.onForeground(now);
        if (lock.state() === 'locked') {
          setGate((g) => (g === 'unlocked' ? 'locked' : g));
        }
      }
    });
    return () => sub.remove();
  }, [lock]);

  const value = useMemo(() => ({ gate, completeOnboarding, unlock, restartOnboarding, lockNow }), [gate, completeOnboarding, unlock, restartOnboarding, lockNow]);
  return <LockGateContext.Provider value={value}>{children}</LockGateContext.Provider>;
}

export function useLockGate(): LockGateValue {
  const v = useContext(LockGateContext);
  if (!v) throw new Error('useLockGate must be used inside <LockGateProvider>');
  return v;
}
