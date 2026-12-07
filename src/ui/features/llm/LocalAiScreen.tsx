import React, { useCallback, useEffect, useState } from 'react';
import { Switch, View } from 'react-native';
import { useRouter } from 'expo-router';
import { ActionRow, AppText, Button, Card, Divider, Row, Screen } from '../../components';
import { colors } from '../../theme';
import { palette } from '../../components/palette';
import { useT } from '../../../i18n/react';
import type { MessageKey } from '../../../i18n';
import { ModelError } from '../../../llm/modelManager';
import type { ModelCatalogEntry } from '../../../llm/modelCatalog';
import type { LlmModelRow } from '../../../llm/modelsRepo';
import { useLlm } from '../../providers';
import { capabilityFor, hasReadyModel, modelErrorKey, progressPercent, type Capability } from './llmView';

const CAP_KEY: Record<Capability, MessageKey> = {
  ok: 'llm.capability.ok', insufficient_ram: 'llm.capability.ram', insufficient_storage: 'llm.capability.storage', ram_unknown: 'llm.capability.ramUnknown',
};
const mb = (bytes: number) => Math.round(bytes / (1024 * 1024));

function Toggle({ title, subtitle, value, onChange, disabled }: { title: string; subtitle?: string; value: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  return (
    <Row title={title} subtitle={subtitle} trailing={
      <Switch value={value} onValueChange={onChange} disabled={disabled} trackColor={{ true: colors.primary, false: palette.fieldBorder }}
        accessibilityLabel={title} accessibilityState={{ checked: value, disabled: !!disabled }} />
    } />
  );
}

export function LocalAiScreen() {
  const t = useT();
  const router = useRouter();
  const llm = useLlm();
  const [, setTick] = useState(0);
  const rerender = useCallback(() => setTick((n) => n + 1), []);
  const [rows, setRows] = useState<LlmModelRow[]>([]);
  const [progress, setProgress] = useState<Record<string, number>>({});
  const [error, setError] = useState<MessageKey | null>(null);

  const reload = useCallback(() => { setRows(llm.repo.list()); rerender(); }, [llm, rerender]);
  useEffect(() => { reload(); }, [reload]);

  const enabled = llm.isEnabled();
  const ready = hasReadyModel(rows);
  const info = llm.deviceInfo();

  const download = async (entry: ModelCatalogEntry) => {
    setError(null);
    try {
      llm.prepareDownload();
      const p = llm.manager.download(entry, { allowCellular: !llm.wifiOnly(), onProgress: (w, tot) => setProgress((s) => ({ ...s, [entry.id]: progressPercent(w, tot) })) });
      reload();
      await p;
    } catch (e) {
      if (!(e instanceof ModelError && e.code === 'cancelled')) setError(modelErrorKey(e));
    } finally { setProgress((s) => { const { [entry.id]: _drop, ...rest } = s; return rest; }); reload(); }
  };
  const cancel = (id: string) => { llm.manager.cancel(id); reload(); };
  const remove = async (id: string) => { await llm.deleteModel(id); reload(); };
  const use = async (id: string) => { llm.repo.setActive(id); await llm.sync(); reload(); };

  return (
    <Screen navTitle={t('llm.title')} onBack={() => router.back()} scroll>
      <Card padded style={{ gap: 6 }}>
        <AppText variant="bodyStrong" accessibilityRole="header">{t('llm.notice.title')}</AppText>
        <AppText tone="muted">{t('llm.notice.body')}</AppText>
        <AppText tone="muted">{t('llm.privacy')}</AppText>
      </Card>

      <Card>
        <Toggle title={t('llm.enable')} subtitle={t('llm.enable.hint')} value={enabled} onChange={async (v) => { await llm.setEnabled(v); reload(); }} />
        {enabled ? (
          <>
            <Divider />
            <Toggle title={t('llm.chat')} subtitle={ready ? t('llm.chat.hint') : t('llm.chat.disabled')} value={llm.useForChat()} disabled={!ready}
              onChange={async (v) => { await llm.setUseForChat(v); reload(); }} />
          </>
        ) : null}
      </Card>

      {enabled ? (
        <>
          <AppText variant="overline" tone="muted" accessibilityRole="header">{t('llm.models')}</AppText>
          <Card>
            <Toggle title={t('llm.wifiOnly')} subtitle={t('llm.wifiOnly.hint')} value={llm.wifiOnly()} onChange={(v) => { llm.setWifiOnly(v); rerender(); }} />
          </Card>
          {llm.catalog.length === 0 ? (
            <AppText tone="muted" accessibilityLiveRegion="polite">{t('llm.empty')}</AppText>
          ) : (
            llm.catalog.map((entry) => {
              const row = rows.find((r) => r.id === entry.id);
              const cap = capabilityFor(entry, info);
              const pct = progress[entry.id];
              const downloading = row?.status === 'downloading';
              return (
                <Card key={entry.id} padded style={{ gap: 8 }}>
                  <AppText variant="bodyStrong">{entry.name}</AppText>
                  <AppText variant="caption" tone="muted">{t('llm.model.meta', { size: mb(entry.sizeBytes), license: entry.license })}</AppText>
                  <AppText variant="caption" tone={cap === 'ok' || cap === 'ram_unknown' ? 'muted' : 'danger'}>{t(CAP_KEY[cap])}</AppText>
                  {downloading ? <AppText accessibilityLiveRegion="polite">{t('llm.downloading', { percent: pct ?? 0 })}</AppText> : null}
                  {row?.status === 'failed' ? <AppText tone="danger">{t('llm.status.failed')}</AppText> : null}
                  {row?.status === 'ready' ? <AppText tone="primary">{t(row.isActive ? 'llm.status.active' : 'llm.status.ready')}</AppText> : null}
                  {downloading ? <Button label={t('llm.cancel')} variant="secondary" onPress={() => cancel(entry.id)} /> : null}
                  {row?.status === 'ready' ? (
                    <>
                      {!row.isActive ? (
                        <ActionRow
                          primary={{ label: t('llm.use'), onPress: () => use(entry.id) }}
                          secondary={{ label: t('llm.delete'), variant: 'dangerQuiet', onPress: () => remove(entry.id) }}
                        />
                      ) : <Button label={t('llm.delete')} variant="secondary" onPress={() => remove(entry.id)} />}
                    </>
                  ) : null}
                  {!downloading && row?.status !== 'ready' ? (
                    <Button label={t('llm.download')} onPress={() => download(entry)} disabled={cap === 'insufficient_ram' || cap === 'insufficient_storage'} />
                  ) : null}
                </Card>
              );
            })
          )}
        </>
      ) : null}
      {error ? <AppText tone="danger" accessibilityRole="alert" accessibilityLiveRegion="polite">{t('llm.errorPrefix', { message: t(error) })}</AppText> : null}
    </Screen>
  );
}
