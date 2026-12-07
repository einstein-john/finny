import React, { useState } from 'react';
import { Pressable, View } from 'react-native';
import { useT } from '../../../i18n/react';
import { AppText } from '../../components';
import { useServices } from '../shared/deps';
import { todayISO } from '../shared/format';
import { useFocusData } from '../shared/refresh';
import { DueSheet } from './DueSheet';
import { useTheme } from '../../theme';

/**
 * Home banner: "N recurring items are due", opens the review sheet. Renders nothing when nothing is due (or on a read
 * error, so a failure here never blocks Home). Place it near the top of the Home screen's scroll content.
 */
export function PendingRecurringBanner() {
  const { colors } = useTheme();
  const t = useT();
  const services = useServices();
  const [open, setOpen] = useState(false);
  const { data } = useFocusData(() => services.recurring.listPendingOccurrences({ upTo: todayISO() }), [services]);
  const items = data ?? [];
  if (items.length === 0 && !open) return null;
  const text = t('recurring.due.banner', { count: items.length });
  return (
    <View>
      <Pressable
        onPress={() => setOpen(true)} accessibilityRole="button" accessibilityLabel={`${text}. ${t('recurring.due.banner.action')}`}
        style={({ pressed }) => ({
          minHeight: 56, borderRadius: 12, backgroundColor: colors.tint, paddingHorizontal: 16, paddingVertical: 10,
          flexDirection: 'row', alignItems: 'center', gap: 12, opacity: pressed ? 0.8 : 1,
        })}
      >
        <AppText variant="bodyStrong" style={{ flex: 1 }}>{text}</AppText>
        <AppText variant="label" tone="primary">{t('recurring.due.banner.action')}</AppText>
      </Pressable>
      <DueSheet visible={open} items={items} onClose={() => setOpen(false)} />
    </View>
  );
}
