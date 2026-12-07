import React, { useState } from 'react';
import { Pressable, View } from 'react-native';
import { useRouter } from 'expo-router';
import type { RateRow, RatesMode } from '../../../contracts/rates';
import { getDeviceLocaleTag } from '../../../i18n';
import { formatDate } from '../../../i18n/format';
import { useT } from '../../../i18n/react';
import { getRatesStatus } from '../../../services/ratesService';
import { AppText, Button, Card, Divider, Screen, SelectField, Sheet, SheetOptions, TextField } from '../../components';
import { useTheme } from '../../theme';
import { useServices } from '../shared/deps';
import { notifyDataChanged, useFocusData } from '../shared/refresh';
import { Segmented } from '../shared/ui';
import { isOnline } from './isOnline';
import {
  RATES_MODE_SETTING, REPORTING_CURRENCY_SETTING, currencyChoices, currentReportingCurrency, parseManualRate,
  parseRatesMode, type ManualRateError,
} from './ratesSettings';
import { runRatesRefresh } from './refreshRatesNow';


function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <View style={{ gap: 8 }}>
      <AppText variant="overline" tone="muted" accessibilityRole="header">{title}</AppText>
      {children}
    </View>
  );
}

const fmtDate = (iso: string) => formatDate(iso, getDeviceLocaleTag());

export function RatesScreen() {
  const { colors } = useTheme();
  const router = useRouter();
  const t = useT();
  const services = useServices();

  const q = useFocusData(() => {
    const now = Date.now();
    const rows = services.rates.list();
    const reporting = currentReportingCurrency(services);
    const accountCurrencies = [...new Set(services.accounts.list({ includeArchived: true }).map((a) => a.currency))];
    const used = accountCurrencies.filter((c) => c !== reporting).map((c) => [c, reporting] as const);
    return {
      now, rows, reporting,
      mode: parseRatesMode(services.settings.get<unknown>(RATES_MODE_SETTING)),
      choices: currencyChoices(services, [reporting]),
      status: used.length > 0 ? getRatesStatus(rows, used, now) : null,
      lastFetchedAt: services.rates.lastFetchedAt(),
    };
  }, [services]);

  const [sheet, setSheet] = useState<'reporting' | 'base' | 'quote' | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [refreshMsg, setRefreshMsg] = useState<{ text: string; error: boolean } | null>(null);
  const [baseChoice, setBaseChoice] = useState<string | null>(null);
  const [quoteChoice, setQuoteChoice] = useState<string | null>(null);
  const [rateText, setRateText] = useState('');
  const [rateError, setRateError] = useState<string | undefined>();
  const [manualMsg, setManualMsg] = useState<{ text: string; error: boolean } | null>(null);

  const data = q.data;
  const back = () => router.back();
  if (q.error) {
    return (
      <Screen navTitle={t('rates.title')} onBack={back} scroll>
        <AppText variant="label" tone="danger" accessibilityRole="alert">{t('rates.loadError')}</AppText>
        <Button variant="secondary" label={t('retry')} onPress={q.reload} />
      </Screen>
    );
  }
  if (!data) {
    return <Screen navTitle={t('rates.title')} onBack={back}><AppText variant="body" tone="muted" accessibilityLiveRegion="polite">…</AppText></Screen>;
  }

  const { rows, reporting, mode, choices, status, lastFetchedAt } = data;
  const base = baseChoice ?? choices.find((c) => c !== reporting) ?? choices[0] ?? reporting;
  const quote = quoteChoice ?? reporting;

  const setMode = (next: RatesMode) => {
    services.settings.set(RATES_MODE_SETTING, next);
    setRefreshMsg(null);
    notifyDataChanged();
    q.reload();
  };
  const setReporting = (code: string) => {
    services.settings.set(REPORTING_CURRENCY_SETTING, code);
    setSheet(null);
    setQuoteChoice(null);
    notifyDataChanged();
    q.reload();
  };

  const refresh = async () => {
    setRefreshing(true);
    setRefreshMsg(null);
    const out = await runRatesRefresh({ services, online: isOnline }, { explicit: true });
    setRefreshing(false);
    if (out.kind === 'skipped') {
      setRefreshMsg(out.reason === 'offline' ? { text: t('rates.refresh.offline'), error: true } : out.reason === 'manual' ? { text: t('rates.refresh.manualOff'), error: false } : null);
    } else if (out.result.ok) {
      setRefreshMsg({ text: t('rates.refresh.ok', { count: out.result.count, date: fmtDate(out.result.rateDate) }), error: false });
      notifyDataChanged();
    } else {
      setRefreshMsg({ text: out.result.error === 'network' ? t('rates.refresh.network') : t('rates.refresh.invalid'), error: true });
    }
    q.reload();
  };

  const errorText = (e: ManualRateError) => t(`rates.manual.error.${e}`);
  const saveManual = () => {
    setManualMsg(null);
    if (base === quote) { setRateError(t('rates.manual.error.samePair')); return; }
    const parsed = parseManualRate(rateText);
    if (!parsed.ok) { setRateError(errorText(parsed.error)); return; }
    setRateError(undefined);
    try {
      services.rates.setManualRate(base, quote, parsed.rate);
      setManualMsg({ text: t('rates.manual.saved', { base, rate: parsed.rate, quote }), error: false });
      setRateText('');
      notifyDataChanged();
      q.reload();
    } catch {
      setManualMsg({ text: t('rates.manual.error.save'), error: true });
    }
  };
  const removeManual = (r: RateRow) => {
    try {
      services.rates.clearManualRate(r.base, r.quote);
      setManualMsg(null);
      notifyDataChanged();
      q.reload();
    } catch {
      setManualMsg({ text: t('rates.manual.error.remove'), error: true });
    }
  };

  const statusText = status
    ? status.status === 'last_known' || status.status === 'old'
      ? t(`rates.status.${status.status}`, { date: status.oldestRateDate ? fmtDate(status.oldestRateDate) : '' })
      : t(`rates.status.${status.status}`)
    : null;
  const warn = status?.status === 'old' || status?.status === 'none';

  return (
    <Screen navTitle={t('rates.title')} onBack={back} scroll>
      <Section title={t('rates.reporting.label')}>
        <SelectField label={t('rates.reporting.label')} value={reporting} onPress={() => setSheet('reporting')} />
        <AppText variant="caption" tone="muted">{t('rates.reporting.hint')}</AppText>
      </Section>

      <Section title={t('rates.mode.label')}>
        <Segmented
          label={t('rates.mode.label')} value={mode} onChange={setMode}
          options={[{ key: 'auto', label: t('rates.mode.auto') }, { key: 'manual', label: t('rates.mode.manual') }]}
        />
        <AppText variant="caption" tone="muted">{mode === 'auto' ? t('rates.mode.autoHint') : t('rates.mode.manualHint')}</AppText>
        <Card style={{ gap: 6 }}>
          <AppText variant="bodyStrong" accessibilityRole="header">{t('rates.privacy.title')}</AppText>
          <AppText variant="caption" tone="muted">{t('rates.privacy.body')}</AppText>
        </Card>
        <Button
          label={t('rates.refresh')} onPress={() => { void refresh(); }} disabled={mode === 'manual'} loading={refreshing}
          variant="secondary"
        />
        {mode === 'manual' ? <AppText variant="caption" tone="muted">{t('rates.refresh.manualOff')}</AppText> : null}
        {refreshMsg && mode === 'auto' ? (
          <AppText variant="caption" tone={refreshMsg.error ? 'danger' : 'muted'} accessibilityLiveRegion="polite">{refreshMsg.text}</AppText>
        ) : null}
        <AppText variant="caption" tone="muted">
          {lastFetchedAt === null ? t('rates.refresh.never') : t('rates.refresh.last', { date: fmtDate(new Date(lastFetchedAt).toISOString().slice(0, 10)) })}
        </AppText>
      </Section>

      <Section title={t('rates.list.title')}>
        {statusText ? (
          <AppText variant="label" accessibilityLiveRegion="polite" style={warn ? { color: colors.warning } : undefined}>{statusText}</AppText>
        ) : null}
        {status && status.missing.length > 0 ? (
          <AppText variant="caption" tone="muted">
            {t('rates.status.missing', { pairs: status.missing.map((m) => `${m.from}→${m.to}`).join(', ') })}
          </AppText>
        ) : null}
        {rows.length === 0 ? (
          <AppText variant="body" tone="muted">{t('rates.list.empty')}</AppText>
        ) : (
          <Card>
            {rows.map((r, i) => {
              const rowStatus = r.source === 'manual' ? null : getRatesStatus([r], [[r.base, r.quote]], data.now).status;
              const title = t('rates.list.item', { base: r.base, rate: r.rate, quote: r.quote });
              const meta = t('rates.list.meta', { source: t(`rates.source.${r.source}`), date: fmtDate(r.rateDate) });
              const state = rowStatus === 'fresh' || rowStatus === 'last_known' || rowStatus === 'old' ? t(`rates.item.${rowStatus}`) : null;
              return (
                <React.Fragment key={`${r.base}>${r.quote}>${r.source}`}>
                  {i > 0 ? <Divider /> : null}
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 56, paddingVertical: 6 }}>
                    <View style={{ flex: 1, minWidth: 0 }} accessible accessibilityLabel={`${title}, ${meta}${state ? `, ${state}` : ''}`}>
                      <AppText variant="bodyStrong">{title}</AppText>
                      <AppText variant="caption" tone="muted">{state ? `${meta} · ${state}` : meta}</AppText>
                    </View>
                    {r.source === 'manual' ? (
                      <Pressable
                        onPress={() => removeManual(r)} accessibilityRole="button"
                        accessibilityLabel={t('rates.item.remove.a11y', { base: r.base, quote: r.quote })}
                        style={{ minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' }}
                      >
                        <AppText variant="label" tone="danger">{t('delete')}</AppText>
                      </Pressable>
                    ) : null}
                  </View>
                </React.Fragment>
              );
            })}
          </Card>
        )}
      </Section>

      <Section title={t('rates.manual.title')}>
        <AppText variant="caption" tone="muted">{t('rates.manual.intro')}</AppText>
        <SelectField label={t('rates.manual.base')} value={base} onPress={() => setSheet('base')} />
        <SelectField label={t('rates.manual.quote')} value={quote} onPress={() => setSheet('quote')} />
        <TextField
          label={t('rates.manual.rate', { base, quote })} value={rateText} onChangeText={(v) => { setRateText(v); setRateError(undefined); }}
          keyboardType="decimal-pad" autoCapitalize="none" placeholder="0.00" error={rateError} hint={t('rates.manual.hint')}
        />
        <Button label={t('rates.manual.save')} onPress={saveManual} />
        {manualMsg ? <AppText variant="caption" tone={manualMsg.error ? 'danger' : 'muted'} accessibilityLiveRegion="polite">{manualMsg.text}</AppText> : null}
      </Section>

      <Sheet visible={sheet !== null} title={sheet === 'reporting' ? t('rates.reporting.label') : sheet === 'base' ? t('rates.manual.base') : t('rates.manual.quote')} onClose={() => setSheet(null)}>
        <SheetOptions
          options={choices.map((c) => ({ value: c, label: c }))}
          selected={sheet === 'reporting' ? reporting : sheet === 'base' ? base : quote}
          onSelect={(c) => {
            if (sheet === 'reporting') setReporting(c);
            else { if (sheet === 'base') setBaseChoice(c); else setQuoteChoice(c); setRateError(undefined); setSheet(null); }
          }}
        />
      </Sheet>
    </Screen>
  );
}
