import React, { useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import { useRouter } from 'expo-router';
import * as DocumentPicker from 'expo-document-picker';
import { File } from 'expo-file-system';
import { ActionRow, AppText, Button, Card, Divider, Row, Screen, Sheet, TextField } from '../../components';
import { useT } from '../../../i18n/react';
import type { MessageKey } from '../../../i18n';
import { BACKUP_TABLES, type BackupSnapshot, type ImportMode, type ImportPreview, type ImportResult, type ImportSummary, type TableImportCounts } from '../../../contracts/backup';
import { readPickedFile } from '../../../backup/expoFiles';
import { useBackup } from '../../providers';
import { notifyDataChanged } from '../shared/refresh';
import { formatDateTime } from '../account/dateTime';
import { backupErrorCode, backupErrorKey } from './backupErrors';
import { passphraseProblem } from './passphrase';
import { shareFile } from './shareFile';

type Step = 'pick' | 'passphrase' | 'preview' | 'result';
const TABLE_KEYS = {
  accounts: 'backup.table.accounts', categories: 'backup.table.categories', transactions: 'backup.table.transactions',
  transaction_items: 'backup.table.items', budgets: 'backup.table.budgets', recurring_rules: 'backup.table.rules',
  recurring_occurrences: 'backup.table.occurrences', app_settings: 'backup.table.settings',
} as const satisfies Record<string, MessageKey>;
const ALL_TABLES = [...BACKUP_TABLES, 'app_settings'] as const;

const total = (c: TableImportCounts) => c.insert + c.update + c.unchanged + c.skipped + c.softDelete;

function CountsCard({ summary }: { summary: ImportSummary }) {
  const t = useT();
  return (
    <Card>
      {ALL_TABLES.filter((k) => total(summary.counts[k]) > 0).map((k, i) => {
        const c = summary.counts[k];
        return (
          <View key={k}>
            {i > 0 ? <Divider /> : null}
            <Row title={t(TABLE_KEYS[k])} subtitle={t('backup.counts', { add: c.insert, update: c.update, same: c.unchanged, skip: c.skipped + c.softDelete })} />
          </View>
        );
      })}
    </Card>
  );
}

export function ImportBackupScreen() {
  const t = useT();
  const router = useRouter();
  const backup = useBackup();
  const bytesRef = useRef<Uint8Array | null>(null);
  const passRef = useRef<string | undefined>(undefined);
  const [step, setStep] = useState<Step>('pick');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<MessageKey | null>(null);
  const [passphrase, setPassphrase] = useState('');
  const [mode, setMode] = useState<ImportMode>('merge');
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [confirmReplace, setConfirmReplace] = useState(false);
  const [typed, setTyped] = useState('');
  const [result, setResult] = useState<ImportResult | null>(null);
  const [snapshot, setSnapshot] = useState<BackupSnapshot | null>(null);
  const [snapPass, setSnapPass] = useState('');
  const [snapMsg, setSnapMsg] = useState<{ key: MessageKey; error?: boolean } | null>(null);

  const wipeSecrets = () => { bytesRef.current = null; passRef.current = undefined; setPassphrase(''); setPreview(null); };
  useEffect(() => wipeSecrets, []);

  const loadPreview = async (m: ImportMode) => {
    const bytes = bytesRef.current;
    if (!bytes) return;
    setBusy(true); setError(null);
    try {
      const p = await backup.previewImport(bytes, passRef.current, m);
      setPreview(p); setMode(m); setStep('preview');
    } catch (e) {
      if (backupErrorCode(e) === 'passphrase_required' || (backupErrorCode(e) === 'decrypt_failed' && passRef.current !== undefined)) {
        passRef.current = undefined; setStep('passphrase');
        if (backupErrorCode(e) === 'decrypt_failed') setError('backup.error.decrypt');
      } else { setError(backupErrorKey(e)); setStep('pick'); bytesRef.current = null; }
    } finally { setBusy(false); setPassphrase(''); }
  };

  const pick = async () => {
    setError(null);
    let uri: string | null = null;
    try {
      const r = await DocumentPicker.getDocumentAsync({ type: '*/*', copyToCacheDirectory: true, multiple: false });
      if (r.canceled || !r.assets[0]) return;
      uri = r.assets[0].uri;
      setBusy(true);
      bytesRef.current = await readPickedFile(uri);
      passRef.current = undefined;
    } catch (e) { setError(backupErrorKey(e)); setBusy(false); return; }
    finally { try { if (uri) { const f = new File(uri); if (f.exists) f.delete(); } } catch { /* cache copy: best effort */ } }
    setBusy(false);
    await loadPreview('merge');
  };

  const submitPassphrase = async () => { passRef.current = passphrase; await loadPreview(mode); };

  const apply = () => {
    if (!preview) return;
    setBusy(true); setError(null);
    try {
      const r = backup.applyImport(preview.prepared, { mode, confirmReplace: mode === 'replace' });
      setResult(r); setSnapshot(r.snapshot ?? null); setStep('result');
      wipeSecrets(); setConfirmReplace(false); setTyped('');
      notifyDataChanged();
    } catch (e) { setError(backupErrorKey(e)); setConfirmReplace(false); } finally { setBusy(false); }
  };

  const saveSnapshot = async () => {
    if (!snapshot) return;
    setBusy(true); setSnapMsg(null);
    try {
      const file = await backup.exportSnapshot(snapshot, { passphrase: snapPass });
      const r = await shareFile(file);
      setSnapMsg(r === 'shared' ? { key: 'backup.snapshot.done' } : { key: 'backup.error.noShare', error: true });
      if (r === 'shared') setSnapshot(null);
    } catch (e) { setSnapMsg({ key: backupErrorKey(e), error: true }); } finally { setBusy(false); setSnapPass(''); }
  };

  const confirmWord = t('backup.replace.word');
  const blocked = (preview?.blocking.length ?? 0) > 0;

  return (
    <Screen navTitle={t('backup.import.title')} onBack={() => { wipeSecrets(); router.back(); }} scroll>
      {step === 'pick' ? (
        <>
          <AppText>{t('backup.import.intro')}</AppText>
          <AppText tone="muted">{t('backup.notIncluded')}</AppText>
          <Button label={t('backup.import.pick')} onPress={pick} loading={busy} />
        </>
      ) : null}

      {step === 'passphrase' ? (
        <>
          <AppText variant="heading" accessibilityRole="header">{t('backup.import.passphrase.title')}</AppText>
          <AppText tone="muted">{t('backup.import.passphrase.body')}</AppText>
          <TextField label={t('backup.passphrase')} value={passphrase} onChangeText={setPassphrase} secureTextEntry autoCapitalize="none" autoCorrect={false} />
          <ActionRow
            primary={{ label: t('backup.import.passphrase.cta'), onPress: submitPassphrase, loading: busy, disabled: passphraseProblem(passphrase, passphrase) !== null }}
            secondary={{ label: t('cancel'), variant: 'ghost', onPress: () => { wipeSecrets(); setStep('pick'); setError(null); } }}
          />
        </>
      ) : null}

      {step === 'preview' && preview ? (
        <>
          <AppText variant="heading" accessibilityRole="header">{t('backup.preview.title')}</AppText>
          <AppText tone="muted">{t('backup.preview.file', { date: formatDateTime(preview.fileCreatedAt), version: preview.fileAppVersion })}</AppText>
          <View accessibilityRole="radiogroup" style={{ gap: 8 }}>
            {(['merge', 'replace'] as const).map((m) => (
              <Row key={m} title={t(m === 'merge' ? 'backup.mode.merge' : 'backup.mode.replace')} subtitle={t(m === 'merge' ? 'backup.mode.merge.hint' : 'backup.mode.replace.hint')}
                onPress={() => { if (m !== mode) void loadPreview(m); }}
                accessibilityLabel={`${t(m === 'merge' ? 'backup.mode.merge' : 'backup.mode.replace')}${m === mode ? `, ${t('backup.selected')}` : ''}`}
                value={m === mode ? t('backup.selected') : undefined} />
            ))}
          </View>
          <CountsCard summary={preview} />
          {preview.blocking.length > 0 ? (
            <View accessibilityRole="alert" style={{ gap: 4 }}>
              <AppText variant="bodyStrong" tone="danger">{t('backup.preview.blocking')}</AppText>
              {preview.blocking.slice(0, 5).map((b, i) => <AppText key={i} tone="muted">{b.message}</AppText>)}
            </View>
          ) : null}
          {preview.warnings.length > 0 ? (
            <View style={{ gap: 4 }}>
              <AppText variant="bodyStrong">{t('backup.preview.warnings', { count: preview.warnings.length })}</AppText>
              {preview.warnings.slice(0, 5).map((w, i) => <AppText key={i} variant="caption" tone="muted">{w.message}</AppText>)}
            </View>
          ) : null}
          {preview.conflicts.length > 0 ? (
            <View style={{ gap: 4 }}>
              <AppText variant="bodyStrong">{t('backup.preview.conflicts', { count: preview.conflicts.length })}</AppText>
              <AppText variant="caption" tone="muted">{t('backup.preview.conflicts.hint')}</AppText>
            </View>
          ) : null}
          {/* Merge is the wanted action (wider). Replace is destructive, so there Cancel is the wider action. */}
          {mode === 'replace' ? (
            <ActionRow
              primary={{ label: t('cancel'), onPress: () => { wipeSecrets(); setStep('pick'); } }}
              secondary={{ label: t('backup.apply.replace'), variant: 'dangerQuiet', disabled: blocked, loading: busy, onPress: () => setConfirmReplace(true) }}
            />
          ) : (
            <ActionRow
              primary={{ label: t('backup.apply.merge'), disabled: blocked, loading: busy, onPress: () => apply() }}
              secondary={{ label: t('cancel'), variant: 'ghost', onPress: () => { wipeSecrets(); setStep('pick'); } }}
            />
          )}
        </>
      ) : null}

      {step === 'result' && result ? (
        <>
          <AppText variant="heading" accessibilityRole="header" accessibilityLiveRegion="polite">{t(result.mode === 'merge' ? 'backup.result.merge' : 'backup.result.replace')}</AppText>
          <CountsCard summary={result} />
          {result.outboxQueued > 0 ? <AppText tone="muted">{t('backup.result.queued', { count: result.outboxQueued })}</AppText> : null}
          {snapshot ? (
            <Card padded style={{ gap: 10 }}>
              <AppText variant="bodyStrong">{t('backup.snapshot.title')}</AppText>
              <AppText tone="muted">{t('backup.snapshot.body')}</AppText>
              <TextField label={t('backup.passphrase')} value={snapPass} onChangeText={setSnapPass} secureTextEntry autoCapitalize="none" autoCorrect={false} hint={t('backup.passphrase.hint')} />
              <Button label={t('backup.snapshot.cta')} variant="secondary" onPress={saveSnapshot} loading={busy} disabled={passphraseProblem(snapPass, snapPass) !== null} />
            </Card>
          ) : null}
          {snapMsg ? <AppText tone={snapMsg.error ? 'danger' : 'primary'} accessibilityLiveRegion="polite">{snapMsg.error ? t('backup.errorPrefix', { message: t(snapMsg.key) }) : t(snapMsg.key)}</AppText> : null}
          <Button label={t('backup.result.done')} onPress={() => router.back()} />
        </>
      ) : null}

      {error ? <AppText tone="danger" accessibilityRole="alert" accessibilityLiveRegion="polite">{t('backup.errorPrefix', { message: t(error) })}</AppText> : null}

      <Sheet visible={confirmReplace} title={t('backup.replace.title')} onClose={() => { setConfirmReplace(false); setTyped(''); }}>
        <View style={{ gap: 12, paddingBottom: 12 }}>
          <AppText variant="bodyStrong" tone="danger">{t('backup.replace.warning')}</AppText>
          <AppText>{t('backup.replace.body')}</AppText>
          <TextField label={t('backup.replace.type', { word: confirmWord })} value={typed} onChangeText={setTyped} autoCapitalize="characters" autoCorrect={false} />
          <ActionRow
            primary={{ label: t('cancel'), onPress: () => { setConfirmReplace(false); setTyped(''); } }}
            secondary={{ label: t('backup.apply.replace'), variant: 'dangerQuiet', onPress: apply, loading: busy, disabled: typed.trim().toLocaleUpperCase() !== confirmWord.toLocaleUpperCase() }}
          />
        </View>
      </Sheet>
    </Screen>
  );
}
