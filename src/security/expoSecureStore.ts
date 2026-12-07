import * as SecureStore from 'expo-secure-store';
import type { SecureKeyValueStore } from '../contracts/security';

// Not backed up or migrated to other devices.
const OPTIONS: SecureStore.SecureStoreOptions = { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY };

export function createExpoSecureStore(): SecureKeyValueStore {
  return {
    getItem: (key) => SecureStore.getItemAsync(key, OPTIONS),
    setItem: (key, value) => SecureStore.setItemAsync(key, value, OPTIONS),
    deleteItem: (key) => SecureStore.deleteItemAsync(key, OPTIONS),
  };
}
