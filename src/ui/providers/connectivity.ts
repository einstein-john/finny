import NetInfo from '@react-native-community/netinfo';

export interface Connectivity {
  /** Unknown connectivity counts as online (same rule as OfflineBanner). */
  isOnline(): boolean;
  /** Fresh check: Wi-Fi or ethernet. Used by the Local AI download (Wi-Fi only by default). */
  isOnWifi(): Promise<boolean>;
  /** Called with the new online value whenever it changes. */
  subscribe(listener: (online: boolean) => void): () => void;
  dispose(): void;
}

export function createConnectivity(): Connectivity {
  let online = true;
  const listeners = new Set<(online: boolean) => void>();
  const unsubscribe = NetInfo.addEventListener((s) => {
    const next = s.isConnected !== false;
    if (next === online) return;
    online = next;
    listeners.forEach((l) => l(next));
  });
  return {
    isOnline: () => online,
    isOnWifi: async () => {
      const s = await NetInfo.fetch();
      return s.isConnected === true && (s.type === 'wifi' || s.type === 'ethernet');
    },
    subscribe(l) { listeners.add(l); return () => { listeners.delete(l); }; },
    dispose() { unsubscribe(); listeners.clear(); },
  };
}
