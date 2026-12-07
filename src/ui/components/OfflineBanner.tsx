import React, { useEffect, useState } from 'react';
import { View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import NetInfo from '@react-native-community/netinfo';
import { useT } from '../../i18n/react';
import { AppText } from './AppText';
import { palette } from './palette';

/** Shown only while the device is offline. Copy must not promise that sync is happening (sync is not built yet). */
export function OfflineBanner() {
  const insets = useSafeAreaInsets();
  const t = useT();
  const [offline, setOffline] = useState(false);
  useEffect(() => {
    const unsubscribe = NetInfo.addEventListener((s) => {
      // isConnected === false is a definite offline; null/undefined (unknown) is treated as online.
      setOffline(s.isConnected === false);
    });
    return unsubscribe;
  }, []);
  if (!offline) return null;
  return (
    <View
      accessibilityRole="alert"
      accessibilityLiveRegion="polite"
      style={{ backgroundColor: palette.chipBg, paddingHorizontal: 16, paddingTop: insets.top + 8, paddingBottom: 8, borderBottomWidth: 1, borderBottomColor: palette.divider }}
    >
      <AppText variant="caption" align="center">{t('components.offline.banner')}</AppText>
    </View>
  );
}
