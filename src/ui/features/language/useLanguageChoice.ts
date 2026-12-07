import { useCallback, useState } from 'react';
import { useFocusEffect } from 'expo-router';
import { detectDeviceLocale } from '../../../i18n';
import { useLocale } from '../../../i18n/react';
import { useServices } from '../shared/deps';
import { UI_LANGUAGE_KEY, parseLanguageChoice, resolveLocale, type LanguageChoice } from './languageSetting';

/** Current choice plus a setter that applies the language immediately and then saves it. */
export function useLanguageChoice() {
  const services = useServices();
  const { setLocale } = useLocale();
  const [choice, setChoiceState] = useState<LanguageChoice>(() => parseLanguageChoice(services.settings.get<unknown>(UI_LANGUAGE_KEY)));
  const [saveFailed, setSaveFailed] = useState(false);

  // The choice may have been changed on another screen while this one stayed mounted (settings list).
  useFocusEffect(useCallback(() => {
    setChoiceState(parseLanguageChoice(services.settings.get<unknown>(UI_LANGUAGE_KEY)));
  }, [services]));

  const setChoice = useCallback((next: LanguageChoice) => {
    setChoiceState(next);
    setLocale(resolveLocale(next, detectDeviceLocale())); // applies now, whatever happens to the save
    try {
      services.settings.set(UI_LANGUAGE_KEY, next);
      setSaveFailed(false);
    } catch {
      setSaveFailed(true);
    }
  }, [services, setLocale]);

  return { choice, setChoice, saveFailed };
}
