import React, { useState } from 'react';
import { useT } from '../../../i18n/react';
import type { MessageKey } from '../../../i18n';
import { AppText, Icon, Row, Sheet, SheetOptions } from '../../components';
import { THEME_PREFERENCES, useTheme, type ThemePreference } from '../../theme';

const LABEL_KEYS: Record<ThemePreference, MessageKey> = {
  system: 'settings.appearance.system',
  light: 'settings.appearance.light',
  dark: 'settings.appearance.dark',
};

/** Settings list entry for the appearance choice (System / Light / Dark). Place it inside a Settings <Card> section. */
export function AppearanceSettingsRow() {
  const t = useT();
  const { colors, preference, setPreference, saveFailed } = useTheme();
  const [open, setOpen] = useState(false);
  const current = t(LABEL_KEYS[preference]);
  return (
    <>
      <Row
        leading={<Icon name="appearance" size={22} color={colors.icon} />}
        title={t('settings.appearance.title')}
        subtitle={t('settings.appearance.hint')}
        value={current}
        onPress={() => setOpen(true)}
        accessibilityLabel={`${t('settings.appearance.title')}, ${current}`}
      />
      {saveFailed ? <AppText variant="caption" tone="danger" accessibilityLiveRegion="polite" style={{ paddingBottom: 8 }}>{t('settings.appearance.error')}</AppText> : null}
      <Sheet visible={open} title={t('settings.appearance.title')} onClose={() => setOpen(false)}>
        <SheetOptions
          options={THEME_PREFERENCES.map((p) => ({ value: p, label: t(LABEL_KEYS[p]) }))}
          selected={preference}
          onSelect={(p) => { setPreference(p); setOpen(false); }}
        />
      </Sheet>
    </>
  );
}
