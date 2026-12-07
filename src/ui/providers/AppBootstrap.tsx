import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { AppText, Button } from '../components';
import { ThemeProvider, brandColors, useTheme } from '../theme';
import { t } from '../../i18n';
import { bootstrapApp, type BootstrapResult } from './bootstrap';
import { AppForegroundTasks } from './AppForegroundTasks';
import { AppLocaleProvider } from './AppLocaleProvider';
import { AppThemeProvider } from './AppThemeProvider';
import { RuntimeProvider } from './RuntimeProvider';
import { LockGateProvider } from './LockGateProvider';
import { SecurityProvider } from './SecurityProvider';
import { ServicesProvider } from './ServicesProvider';

interface AppReset {
  /** Erases all local data (db, key, PIN) and restarts the bootstrap, which lands in onboarding. Throws if erasing failed. */
  eraseLocalDataAndRestart: () => Promise<void>;
}
const AppResetContext = createContext<AppReset | null>(null);

export function useAppReset(): AppReset {
  const v = useContext(AppResetContext);
  if (!v) throw new Error('useAppReset must be used inside <AppBootstrap>');
  return v;
}

type State = { status: 'loading' } | { status: 'error'; detail?: string } | { status: 'ready'; value: BootstrapResult };

/** Development builds only: a redacted one-line cause so a failed start can be diagnosed. Never used in release builds. */
function devDetail(e: unknown): string | undefined {
  if (!__DEV__) return undefined;
  const raw = e instanceof Error ? `${e.name}: ${e.message}` : String(e);
  return raw.replace(/[0-9a-fA-F]{32,}/g, '[redacted]').slice(0, 400);
}

function BootError({ detail, onRetry }: { detail?: string; onRetry: () => void }) {
  const { colors } = useTheme();
  return (
    <View style={{ flex: 1, justifyContent: 'center', padding: 24, gap: 16, backgroundColor: colors.bg }} accessibilityRole="alert">
      <AppText variant="title">{t('app.boot.error.title')}</AppText>
      <AppText variant="body" tone="muted">
        {t('app.boot.error.body')}
      </AppText>
      {detail ? <AppText variant="caption" tone="muted" selectable>{detail}</AppText> : null}
      <Button label={t('app.boot.retry')} onPress={onRetry} />
    </View>
  );
}

/**
 * Runs the bootstrap sequence and mounts the providers. Errors are shown generically (no internals, no key material).
 * The loading and error screens render before <LocaleProvider>, so they call the global t(), which uses the detected device language.
 */
export function AppBootstrap({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<State>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setState({ status: 'loading' });
    bootstrapApp().then(
      (value) => { if (!cancelled) setState({ status: 'ready', value }); },
      (e: unknown) => {
        // Release builds deliberately drop the error: it may reference storage details. Dev builds log a redacted line.
        const detail = devDetail(e);
        if (detail) console.warn(`[bootstrap] ${detail}`); // i18n-ignore: developer diagnostics
        if (!cancelled) setState({ status: 'error', detail });
      },
    );
    return () => { cancelled = true; };
  }, [attempt]);

  const retry = useCallback(() => setAttempt((n) => n + 1), []);
  const eraseFn = state.status === 'ready' ? state.value.eraseLocalData : null;
  const reset = useMemo<AppReset>(
    () => ({
      eraseLocalDataAndRestart: async () => {
        if (!eraseFn) throw new Error('Not ready');
        await eraseFn();
        setAttempt((n) => n + 1);
      },
    }),
    [eraseFn],
  );

  // Boot screens render before the services exist, so they follow the OS scheme only (no stored preference yet).
  if (state.status === 'loading') {
    return (
      <ThemeProvider>
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: brandColors.deep, gap: 16 }} accessible accessibilityLabel={t('app.boot.opening')} accessibilityLiveRegion="polite">
          <ActivityIndicator size="large" color={brandColors.onDark} />
          <AppText variant="body" tone="onDarkMuted">{t('app.boot.opening')}</AppText>
        </View>
      </ThemeProvider>
    );
  }
  if (state.status === 'error') {
    return (
      <ThemeProvider>
        <BootError detail={state.detail} onRetry={retry} />
      </ThemeProvider>
    );
  }
  return (
    <AppResetContext.Provider value={reset}>
      <SecurityProvider security={state.value.security}>
        <ServicesProvider services={state.value.services}>
          <RuntimeProvider runtime={state.value.runtime}>
            <AppThemeProvider>
              <AppLocaleProvider>
                <LockGateProvider>
                  <AppForegroundTasks />
                  {children}
                </LockGateProvider>
              </AppLocaleProvider>
            </AppThemeProvider>
          </RuntimeProvider>
        </ServicesProvider>
      </SecurityProvider>
    </AppResetContext.Provider>
  );
}
