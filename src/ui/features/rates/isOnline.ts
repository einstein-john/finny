import NetInfo from '@react-native-community/netinfo';

/** Unknown connectivity counts as online (same rule as the offline banner); a failed fetch is reported separately. */
export async function isOnline(): Promise<boolean> {
  try {
    const state = await NetInfo.fetch();
    return state.isConnected !== false;
  } catch {
    return true;
  }
}
