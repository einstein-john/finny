import * as LocalAuthentication from 'expo-local-authentication';

export function createBiometric(): { isAvailable(): Promise<boolean>; authenticate(reason: string): Promise<boolean> } {
  const isAvailable = async (): Promise<boolean> => {
    try {
      return (await LocalAuthentication.hasHardwareAsync()) && (await LocalAuthentication.isEnrolledAsync());
    } catch {
      return false;
    }
  };
  return {
    isAvailable,
    async authenticate(reason) {
      try {
        if (!(await isAvailable())) return false;
        const res = await LocalAuthentication.authenticateAsync({ promptMessage: reason, disableDeviceFallback: true });
        return res.success === true;
      } catch {
        return false; // errors are never success
      }
    },
  };
}
