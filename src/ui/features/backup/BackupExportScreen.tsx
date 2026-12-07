import React, { useState } from 'react';
import { Switch, View } from 'react-native';
import { useRouter } from 'expo-router';
import { ActionRow, AppText, Button, Card, Divider, Row, Screen, Sheet, TextField } from '../../components';
import { colors } from '../../theme';
import { palette } from '../../components/palette';
import { useT } from '../../../i18n/react';
import type { MessageKey } from '../../../i18n';
import { useBackup } from '../../providers';
import { backupErrorKey } from './backupErrors';
import { passphraseProblem, passphraseStrength, type PassphraseStrength } from './passphrase';
import { shareFile } from './shareFile';

const STRENGTH_KEY: Record<PassphraseStrength, MessageKey> = {
  too_short: 'backup.strength.tooShort', weak: 'backup.strength.weak', fair: 'backup.strength.fair', strong: 'backup.strength.strong',
};

type Pending = null | 'json_plain' | 'csv_transactions' | 'csv_accounts';

export function BackupExportScreen() {
  const t = useT();
  const router = useRouter();
  const backup = useBackup();
  const [passphrase, setPassphrase] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [plain, setPlain] = useState(false);
  const [pending, setPending] = useState<Pending>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ key: MessageKey; params?: Record<string, number> ; error?: boolean } | null>(null);

  const problem = passphraseProblem(passphrase, confirmation);
  const showProblem = passphrase.length > 0 || confirmation.length > 0;

  const run = async (job: () => Promise<{ bytes: Uint8Array; fileName: string; mimeType: string }>, done: MessageKey) => {
    setBusy(true); setMessage(null);
    try {
      const file = await job();
      const r = await shareFile(file);
      setMessage(r === 'shared' ? { key: done } : { key: 'backup.error.noShare', error: true });
    } catch (e) {
      setMessage({ key: backupErrorKey(e), error: true });
    } finally {
      setBusy(false);
      setPassphrase(''); setConfirmation(''); // never keep the passphrase after use
    }
  };

  const exportEncrypted = () => run(() => backup.exportBackup({ passphrase }), 'backup.done.encrypted');
  const exportPlain = () => { setPending(null); return run(() => backup.exportBackup({ acknowledgeUnencrypted: true }), 'backup.done.plain'); };
  const exportCsv = (kind: 'csv_transactions' | 'csv_accounts') => {
    setPending(null);
    return run(async () => (kind === 'csv_transactions'
      ? backup.exportTransactionsCsv({ acknowledgeUnencrypted: true, bom: true })
      : backup.exportAccountsCsv({ acknowledgeUnencrypted: true, bom: true })), 'backup.done.csv');
  };

  return (
    <Screen navTitle={t('backup.title')} onBack={() => router.back()} scroll>
      <AppText variant="overline" tone="muted" accessibilityRole="header">{t('backup.json.section')}</AppText>
      <Card padded style={{ gap: 12 }}>
        <AppText tone="muted">{t('backup.json.body')}</AppText>
        {!plain ? (
          <>
            <TextField label={t('backup.passphrase')} value={passphrase} onChangeText={setPassphrase} secureTextEntry autoCapitalize="none" autoCorrect={false}
              textContentType="newPassword" error={showProblem && problem === 'too_short' ? t('backup.problem.short', { min: 8 }) : undefined} hint={t('backup.passphrase.hint')} />
            {passphrase.length > 0 ? (
              <AppText variant="caption" tone="muted" accessibilityLiveRegion="polite">{t(STRENGTH_KEY[passphraseStrength(passphrase)])}</AppText>
            ) : null}
            <TextField label={t('backup.passphrase.confirm')} value={confirmation} onChangeText={setConfirmation} secureTextEntry autoCapitalize="none" autoCorrect={false}
              error={showProblem && problem === 'mismatch' ? t('backup.problem.mismatch') : undefined} />
            <AppText variant="caption" tone="muted">{t('backup.passphrase.lost')}</AppText>
            <Button label={t('backup.export.encrypted')} onPress={exportEncrypted} loading={busy} disabled={problem !== null} />
          </>
        ) : (
          <Button label={t('backup.export.plain')} variant="danger" onPress={() => setPending('json_plain')} loading={busy} />
        )}
        <Row
          title={t('backup.plain.toggle')}
          subtitle={t('backup.plain.toggle.hint')}
          trailing={<Switch value={plain} onValueChange={setPlain} trackColor={{ true: colors.danger, false: palette.fieldBorder }}
            accessibilityLabel={t('backup.plain.toggle')} accessibilityState={{ checked: plain }} />}
        />
      </Card>

      <AppText variant="overline" tone="muted" accessibilityRole="header">{t('backup.csv.section')}</AppText>
      <Card>
        <Row title={t('backup.csv.transactions')} subtitle={t('backup.csv.hint')} onPress={() => setPending('csv_transactions')} disabled={busy} />
        <Divider />
        <Row title={t('backup.csv.accounts')} onPress={() => setPending('csv_accounts')} disabled={busy} />
      </Card>

      <AppText variant="overline" tone="muted" accessibilityRole="header">{t('backup.import.section')}</AppText>
      <Card>
        <Row title={t('backup.import.row')} subtitle={t('backup.import.row.hint')} onPress={() => router.push('/backup/import')} />
      </Card>

      <AppText variant="caption" tone="muted">{t('backup.notIncluded')}</AppText>
      {message ? (
        <AppText tone={message.error ? 'danger' : 'primary'} accessibilityRole={message.error ? 'alert' : undefined} accessibilityLiveRegion="polite">
          {message.error ? t('backup.errorPrefix', { message: t(message.key) }) : t(message.key)}
        </AppText>
      ) : null}

      <Sheet visible={pending !== null} title={t('backup.warn.title')} onClose={() => setPending(null)}>
        <View style={{ gap: 12, paddingBottom: 12 }}>
          <AppText>{t('backup.warn.body')}</AppText>
          <ActionRow
            primary={{ label: t('cancel'), onPress: () => setPending(null) }}
            secondary={{
              label: t(pending === 'json_plain' ? 'backup.warn.confirmJson' : 'backup.warn.confirmCsv'),
              variant: 'dangerQuiet',
              onPress: () => (pending === 'json_plain' ? exportPlain() : pending ? exportCsv(pending) : undefined),
            }}
          />
        </View>
      </Sheet>
    </Screen>
  );
}
