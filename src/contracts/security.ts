/**
 * Security contracts (ADR-001, build-plan D8). Everything here is SECURITY-SENSITIVE.
 * Never persist the PIN. Never log secrets. Never send any of this to analytics.
 */
export interface SecureKeyValueStore {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
  deleteItem(key: string): Promise<void>;
}

export type PinVerifyResult =
  | { ok: true }
  | { ok: false; reason: 'wrong_pin'; attemptsUntilDelay: number }
  | { ok: false; reason: 'locked_out'; retryAfterMs: number }
  | { ok: false; reason: 'no_pin_set' };

export interface PinService {
  isPinSet(): Promise<boolean>;
  setPin(pin: string): Promise<void>;
  verifyPin(pin: string): Promise<PinVerifyResult>;
  /** Used by "forgot PIN" after a biometric success. */
  resetPinAfterBiometric(newPin: string): Promise<void>;
}

export interface DbKeyService {
  /** Returns the 256-bit SQLCipher key as 64 hex chars; creates and stores it on first call. */
  getOrCreateKey(): Promise<string>;
  /** Install marker for iOS stale-keychain detection (build-plan D9). */
  hasKey(): Promise<boolean>;
  wipe(): Promise<void>;
}

export type LockState = 'locked' | 'unlocked';
export interface LockController {
  state(): LockState;
  /** Called by the app when it goes to background; locks if the grace period has elapsed. */
  onBackground(now: number): void;
  onForeground(now: number): void;
  unlock(): void;
}
