import React from 'react';
import { Pressable, View } from 'react-native';
import { useRouter } from 'expo-router';
import { detectDeviceLocale } from '../../../i18n';
import { useT } from '../../../i18n/react';
import { AppText, Card, Divider, Icon, Screen } from '../../components';
import { LANGUAGE_CHOICES, LANGUAGE_NAMES, type LanguageChoice } from './languageSetting';
import { useLanguageChoice } from './useLanguageChoice';
import { useTheme } from '../../theme';

function ChoiceRow({ title, subtitle, selected, onPress }: { title: string; subtitle?: string; selected: boolean; onPress: () => void }) {
  const { colors } = useTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="radio"
      accessibilityState={{ selected, checked: selected }}
      accessibilityLabel={subtitle ? `${title}, ${subtitle}` : title}
      style={({ pressed }) => ({ minHeight: 56, flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 6, opacity: pressed ? 0.7 : 1 })}
    >
      <View style={{ flex: 1, minWidth: 0 }}>
        <AppText variant="bodyStrong" style={selected ? { fontWeight: '700' } : undefined}>{title}</AppText>
        {subtitle ? <AppText variant="caption" tone="muted">{subtitle}</AppText> : null}
      </View>
      {selected ? <Icon name="check" size={22} color={colors.icon} /> : null}
    </Pressable>
  );
}

/** Language picker. Changing the choice re-renders every useT() consumer immediately. */
export function LanguageScreen() {
  const router = useRouter();
  const t = useT();
  const { choice, setChoice, saveFailed } = useLanguageChoice();
  const deviceName = LANGUAGE_NAMES[detectDeviceLocale()];

  const labelOf = (c: LanguageChoice) => (c === 'device' ? t('language.device') : LANGUAGE_NAMES[c]);

  return (
    <Screen navTitle={t('language.title')} onBack={() => router.back()} scroll>
      <Card>
        <View accessibilityRole="radiogroup" accessibilityLabel={t('language.title')}>
          {LANGUAGE_CHOICES.map((c, i) => (
            <React.Fragment key={c}>
              {i > 0 ? <Divider /> : null}
              <ChoiceRow
                title={labelOf(c)}
                subtitle={c === 'device' ? t('language.device.current', { name: deviceName }) : undefined}
                selected={choice === c}
                onPress={() => setChoice(c)}
              />
            </React.Fragment>
          ))}
        </View>
      </Card>
      <AppText variant="caption" tone="muted">{t('language.note')}</AppText>
      {saveFailed ? <AppText variant="label" tone="danger" accessibilityRole="alert" accessibilityLiveRegion="polite">{t('language.error')}</AppText> : null}
    </Screen>
  );
}
