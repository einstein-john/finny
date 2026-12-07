import { createExpoSecureStore } from '../security/expoSecureStore';
import type { TokenStore } from '../contracts/sync';
import { tokenStoreFrom } from './tokenStore';

/** expo-secure-store backed (Keychain/Keystore, this device only). Type-checked only; not imported by jest. */
export function createSecureTokenStore(): TokenStore {
  return tokenStoreFrom(createExpoSecureStore());
}
