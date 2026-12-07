import React from 'react';
import { useRouter } from 'expo-router';
import { useT } from '../../../i18n/react';
import { Icon, Row } from '../../components';
import { LANGUAGE_NAMES } from './languageSetting';
import { useLanguageChoice } from './useLanguageChoice';
import { useTheme } from '../../theme';

/** Settings list entry. Place it inside a Settings <Card> section. */
export function LanguageSettingsRow() {
  const { colors } = useTheme();
  const router = useRouter();
  const t = useT();
  const { choice } = useLanguageChoice();
  const current = choice === 'device' ? t('language.device') : LANGUAGE_NAMES[choice];
  return (
    <Row
      leading={<Icon name="language" size={22} color={colors.icon} />}
      title={t('language.title')}
      value={current}
      onPress={() => router.push('/language')}
      accessibilityLabel={`${t('language.title')}, ${current}`}
    />
  );
}
