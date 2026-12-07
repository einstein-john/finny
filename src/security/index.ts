import type { DbKeyService, LockController, PinService } from '../contracts/security';
import { createBiometric } from './biometric';
import { createDbKeyService } from './dbKeyService';
import { createExpoSecureStore } from './expoSecureStore';
import { createLockController } from './lockController';
import { createPinService } from './pinService';
import { secureRandomBytes } from './randomBytes';

export { createBiometric } from './biometric';
export { PinValidationError, validatePinFormat, PIN_LENGTH } from './pinService';

export function createSecurity(): { pin: PinService; dbKey: DbKeyService; lock: LockController; biometric: ReturnType<typeof createBiometric> } {
  const store = createExpoSecureStore();
  return {
    pin: createPinService({ store, now: Date.now, randomBytes: secureRandomBytes }),
    dbKey: createDbKeyService({ store, randomBytes: secureRandomBytes }),
    lock: createLockController(),
    biometric: createBiometric(),
  };
}
