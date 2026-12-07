import { scryptAsync } from '@noble/hashes/scrypt.js';
import type { PinService, PinVerifyResult, SecureKeyValueStore } from '../contracts/security';
import type { Clock, RandomBytes } from './types';

export const PIN_LENGTH = 6;
export const PIN_RECORD_KEY = 'finny.pin.record';
export const PIN_ATTEMPTS_KEY = 'finny.pin.attempts';

/** Consecutive failures allowed before the first delay. */
export const FREE_ATTEMPTS = 5;
/** PROPOSED policy: delay after the 5th, 6th, 7th, 8th+ consecutive wrong PIN. */
export const LOCKOUT_DELAYS_MS = [30_000, 60_000, 300_000, 900_000] as const;
const MAX_DELAY_MS = LOCKOUT_DELAYS_MS[LOCKOUT_DELAYS_MS.length - 1];

/**
 * scrypt N=2^14 (16 MiB), r=8, p=1, 32-byte output. ~50ms on a desktop in Node; pure JS on a
 * mid phone is expected around 0.3-0.8s (needs on-device measurement). Params are stored with the hash.
 */
export const SCRYPT_PARAMS = { N: 16384, r: 8, p: 1, dkLen: 32 } as const;
const SALT_BYTES = 16;

const bytesToHex = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
const hexToBytes = (h: string) => Uint8Array.from(h.match(/../g) ?? [], (x) => parseInt(x, 16));

export type PinErrorCode = 'invalid_length' | 'not_digits' | 'too_weak';
export class PinValidationError extends Error {
  constructor(readonly code: PinErrorCode, message: string) {
    super(message);
    this.name = 'PinValidationError';
  }
}

export function validatePinFormat(pin: unknown): PinErrorCode | null {
  if (typeof pin !== 'string' || pin.length !== PIN_LENGTH) return 'invalid_length';
  if (!/^[0-9]+$/.test(pin)) return 'not_digits';
  if (/^(\d)\1+$/.test(pin)) return 'too_weak';
  const d = [...pin].map(Number);
  const step = d[1] - d[0];
  if ((step === 1 || step === -1) && d.every((v, i) => i === 0 || v - d[i - 1] === step)) return 'too_weak';
  return null;
}

const MESSAGES: Record<PinErrorCode, string> = {
  invalid_length: `PIN must be exactly ${PIN_LENGTH} digits.`,
  not_digits: 'PIN must contain digits only.',
  too_weak: 'PIN is too easy to guess (repeated or sequential digits).',
};

interface PinRecord { v: 1; alg: 'scrypt'; N: number; r: number; p: number; salt: string; hash: string }
interface AttemptsRecord { failed: number; lockedUntil: number }

const isNonNegInt = (x: unknown): x is number => typeof x === 'number' && Number.isInteger(x) && x >= 0;
const HEX = /^[0-9a-f]+$/;

function parsePinRecord(raw: string): PinRecord | null {
  try {
    const o = JSON.parse(raw) as Partial<PinRecord>;
    if (!o || o.v !== 1 || o.alg !== 'scrypt') return null;
    if (!isNonNegInt(o.N) || !isNonNegInt(o.r) || !isNonNegInt(o.p) || o.N < 2 || (o.N & (o.N - 1)) !== 0) return null;
    if (o.N > 1 << 20 || o.r > 32 || o.p > 16) return null; // refuse absurd (DoS) params from tampered storage
    if (typeof o.salt !== 'string' || o.salt.length !== SALT_BYTES * 2 || !HEX.test(o.salt)) return null;
    if (typeof o.hash !== 'string' || o.hash.length !== SCRYPT_PARAMS.dkLen * 2 || !HEX.test(o.hash)) return null;
    return o as PinRecord;
  } catch {
    return null;
  }
}

function parseAttempts(raw: string | null): AttemptsRecord | null {
  if (raw === null) return null;
  try {
    const o = JSON.parse(raw) as Partial<AttemptsRecord>;
    if (!o || !isNonNegInt(o.failed) || !isNonNegInt(o.lockedUntil)) return null;
    return { failed: o.failed, lockedUntil: o.lockedUntil };
  } catch {
    return null;
  }
}

function delayFor(failed: number): number {
  if (failed < FREE_ATTEMPTS) return 0;
  return LOCKOUT_DELAYS_MS[Math.min(failed - FREE_ATTEMPTS, LOCKOUT_DELAYS_MS.length - 1)];
}

function constantTimeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

export interface PinServiceDeps {
  store: SecureKeyValueStore;
  now: Clock;
  randomBytes: RandomBytes;
}

export function createPinService({ store, now, randomBytes }: PinServiceDeps): PinService {
  const derive = (pin: string, salt: Uint8Array, p: { N: number; r: number; p: number }) =>
    scryptAsync(new TextEncoder().encode(pin), salt, { N: p.N, r: p.r, p: p.p, dkLen: SCRYPT_PARAMS.dkLen });

  async function writePin(pin: string): Promise<void> {
    const code = validatePinFormat(pin);
    if (code) throw new PinValidationError(code, MESSAGES[code]);
    const salt = randomBytes(SALT_BYTES);
    const hash = await derive(pin, salt, SCRYPT_PARAMS);
    const rec: PinRecord = { v: 1, alg: 'scrypt', N: SCRYPT_PARAMS.N, r: SCRYPT_PARAMS.r, p: SCRYPT_PARAMS.p, salt: bytesToHex(salt), hash: bytesToHex(hash) };
    // Counter first: a pin record without a counter is treated as tampering (fail closed).
    await store.setItem(PIN_ATTEMPTS_KEY, JSON.stringify({ failed: 0, lockedUntil: 0 } satisfies AttemptsRecord));
    await store.setItem(PIN_RECORD_KEY, JSON.stringify(rec));
  }

  // Serialise verifications so concurrent calls cannot read the same counter and undercount.
  let chain: Promise<unknown> = Promise.resolve();
  const serial = <T>(fn: () => Promise<T>): Promise<T> => {
    const run = chain.then(fn, fn);
    chain = run.catch(() => undefined);
    return run;
  };

  async function verify(pin: string): Promise<PinVerifyResult> {
    const rawRecord = await store.getItem(PIN_RECORD_KEY);
    if (rawRecord === null) return { ok: false, reason: 'no_pin_set' };
    const t = now();

    const rec = parsePinRecord(rawRecord);
    // A record exists but is unusable: never succeed, never offer "set a new PIN" (that would bypass).
    if (!rec) return { ok: false, reason: 'locked_out', retryAfterMs: MAX_DELAY_MS };

    let att = parseAttempts(await store.getItem(PIN_ATTEMPTS_KEY));
    if (!att) {
      // Missing/corrupt counter while a PIN exists: assume worst case and persist it.
      att = { failed: FREE_ATTEMPTS + LOCKOUT_DELAYS_MS.length, lockedUntil: t + MAX_DELAY_MS };
      await store.setItem(PIN_ATTEMPTS_KEY, JSON.stringify(att));
    }

    if (att.lockedUntil > t) {
      // Cap so a rolled-back clock cannot brick the app for years; never below the stored value otherwise.
      return { ok: false, reason: 'locked_out', retryAfterMs: Math.min(att.lockedUntil - t, MAX_DELAY_MS) };
    }

    if (validatePinFormat(pin) === 'invalid_length' || typeof pin !== 'string') {
      // Malformed input still counts as an attempt (cheap to produce, must not allow free probing).
      return recordFailure(att, t);
    }

    // Count the attempt BEFORE evaluating so killing the app mid-verify cannot refund it.
    const pending: AttemptsRecord = { failed: att.failed + 1, lockedUntil: att.lockedUntil };
    await store.setItem(PIN_ATTEMPTS_KEY, JSON.stringify(pending));

    const candidate = await derive(pin, hexToBytes(rec.salt), rec);
    if (constantTimeEqual(candidate, hexToBytes(rec.hash))) {
      await store.setItem(PIN_ATTEMPTS_KEY, JSON.stringify({ failed: 0, lockedUntil: 0 } satisfies AttemptsRecord));
      return { ok: true };
    }
    return finishFailure(pending, t);
  }

  async function recordFailure(att: AttemptsRecord, t: number): Promise<PinVerifyResult> {
    return finishFailure({ failed: att.failed + 1, lockedUntil: att.lockedUntil }, t);
  }

  async function finishFailure(att: AttemptsRecord, t: number): Promise<PinVerifyResult> {
    const delay = delayFor(att.failed);
    const lockedUntil = delay > 0 ? Math.max(att.lockedUntil, t + delay) : att.lockedUntil;
    await store.setItem(PIN_ATTEMPTS_KEY, JSON.stringify({ failed: att.failed, lockedUntil } satisfies AttemptsRecord));
    return { ok: false, reason: 'wrong_pin', attemptsUntilDelay: Math.max(0, FREE_ATTEMPTS - att.failed) };
  }

  return {
    async isPinSet() {
      return (await store.getItem(PIN_RECORD_KEY)) !== null;
    },
    setPin: (pin) => serial(() => writePin(pin)),
    verifyPin: (pin) => serial(() => verify(pin)),
    resetPinAfterBiometric: (newPin) => serial(() => writePin(newPin)),
  };
}
