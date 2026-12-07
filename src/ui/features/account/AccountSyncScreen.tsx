import React, { useCallback, useState } from 'react';
import { View } from 'react-native';
import { useRouter } from 'expo-router';
import { ActionRow, AppText, Button, Card, Divider, Row, Screen, Sheet } from '../../components';
import { useT } from '../../../i18n/react';
import type { MessageKey } from '../../../i18n';
import { useRuntime } from '../../providers';
import { notifyDataChanged } from '../shared/refresh';
import { stubAuthClient, type AuthClient } from './authClient';
import { formatDateTime } from './dateTime';
import { clockWarningOf, errorCodes, syncHeadline, type SyncHeadline } from './syncStatus';
import { useSyncStatus } from './useSyncStatus';

type Dialog = null | 'choice' | 'replace_confirm' | 'restore' | 'sign_out';

const HEADLINE_KEY: Record<SyncHeadline, MessageKey> = {
  not_configured: 'account.headline.notConfigured', signed_out: 'account.headline.signedOut', not_enabled: 'account.headline.notEnabled',
  syncing: 'account.headline.syncing', offline: 'account.headline.offline', auth_error: 'account.headline.authError',
  error: 'account.headline.error', pending: 'account.headline.pending', up_to_date: 'account.headline.upToDate',
};

/** AuthClient is injectable so the screen can be wired to the real client once a sign-in method exists. */
export function AccountSyncScreen({ authClient = stubAuthClient }: { authClient?: AuthClient }) {
  const t = useT();
  const router = useRouter();
  const { sync, ensureDefaults } = useRuntime();
  const { status, refresh } = useSyncStatus();
  const [dialog, setDialog] = useState<Dialog>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<MessageKey | null>(null);
  const [error, setError] = useState<MessageKey | null>(null);

  const finish = useCallback(async () => {
    ensureDefaults(); // only now: merge would not de-duplicate defaults seeded before the decision
    await sync.afterAccountChange();
    notifyDataChanged();
    setDialog(null);
  }, [ensureDefaults, sync]);

  const guard = useCallback(async (fn: () => Promise<void>) => {
    setBusy(true); setError(null); setNote(null);
    try { await fn(); } catch { setError('account.error.unexpected'); } finally { setBusy(false); void refresh(); }
  }, [refresh]);

  const startEnable = () => guard(async () => {
    const r = await sync.manager.enableSyncOnThisDevice();
    if (r.outcome === 'synced') { await finish(); setNote(r.report.ok ? 'account.note.syncOn' : 'account.note.syncOnWithErrors'); }
    else if (r.outcome === 'restore_from_account') setDialog('restore');
    else if (r.outcome === 'needs_choice') setDialog('choice');
    else if (r.outcome === 'signed_out') setError('account.error.signedOut');
    else setError('account.error.enable');
  });

  const signIn = () => guard(async () => {
    const r = await authClient.signIn();
    if (r.status === 'signed_in') {
      await sync.manager.onSignedIn(r.token);
      await sync.afterAccountChange();
      await startEnable();
    } else if (r.status === 'not_available') setNote('account.note.notAvailable');
    else if (r.status === 'error') setError('account.error.signIn');
  });

  const restore = () => guard(async () => {
    const r = await sync.manager.restoreFromAccount();
    if (r.outcome === 'synced') { await finish(); setNote('account.note.restored'); } else setError('account.error.restore');
  });

  const apply = (choice: 'merge' | 'replace_local') => guard(async () => {
    const r = await sync.manager.applyChoice(choice, { confirmed: choice === 'replace_local' });
    if (r.outcome === 'synced') { await finish(); setNote('account.note.syncOn'); } else { setDialog(null); setError('account.error.enable'); }
  });

  const signOut = () => guard(async () => {
    await sync.manager.signOut();
    await finish(); // local data stays; defaults only if the device is empty
    setNote('account.note.signedOut');
  });

  const syncNow = () => guard(async () => {
    const rep = await sync.syncNow();
    if (rep === null) setNote('account.note.skipped');
  });

  const headline = status ? syncHeadline(status) : null;
  const codes = status ? errorCodes(status) : [];
  const clock = status ? clockWarningOf(status) : 'none';

  return (
    <Screen navTitle={t('account.title')} onBack={() => router.back()} scroll>
      {!status ? (
        <AppText tone="muted" accessibilityLiveRegion="polite">{t('account.loading')}</AppText>
      ) : (
        <>
          <Card padded style={{ gap: 6 }}>
            <AppText variant="heading" accessibilityRole="header">{t(HEADLINE_KEY[headline as SyncHeadline])}</AppText>
            {headline === 'not_configured' || headline === 'signed_out' ? (
              <AppText tone="muted">{t('account.unavailable.body')}</AppText>
            ) : null}
            {headline === 'not_enabled' ? <AppText tone="muted">{t('account.enable.body')}</AppText> : null}
          </Card>

          {!status.signedIn ? (
            <>
              <AppText variant="bodyStrong" accessibilityRole="alert">{t('account.unavailable.title')}</AppText>
              <AppText tone="muted">{t('account.localOnly')}</AppText>
              {authClient.isAvailable() ? <Button label={t('account.signIn')} onPress={signIn} loading={busy} /> : null}
            </>
          ) : null}

          {status.signedIn && !status.enabled ? (
            <Button label={t('account.enable.cta')} onPress={startEnable} loading={busy} accessibilityHint={t('account.enable.hint')} />
          ) : null}

          {status.signedIn && status.enabled ? (
            <>
              <Card>
                <Row title={t('account.lastSync')} value={status.lastSyncedAt ? formatDateTime(status.lastSyncedAt) : t('account.never')} />
                <Divider />
                <Row title={t('account.pending')} value={String(status.pending)} subtitle={t('account.pending.hint')} />
              </Card>
              {clock !== 'none' ? (
                <View accessibilityRole="alert" style={{ gap: 4 }}>
                  <AppText variant="bodyStrong" tone="danger">{t(clock === 'strong' ? 'account.clock.strong.title' : 'account.clock.warn.title')}</AppText>
                  <AppText tone="muted">{t('account.clock.body')}</AppText>
                </View>
              ) : null}
              {codes.length > 0 ? (
                <View accessibilityRole="alert" style={{ gap: 4 }}>
                  <AppText variant="bodyStrong" tone="danger">{t('account.errors.title')}</AppText>
                  <AppText tone="muted">{t('account.errors.codes', { codes: codes.join(', ') })}</AppText>
                  {status.lastReport && status.lastReport.parked > 0 ? <AppText tone="muted">{t('account.errors.parked', { count: status.lastReport.parked })}</AppText> : null}
                </View>
              ) : null}
              {status.lastReport && status.lastReport.conflictsLost > 0 ? (
                <AppText tone="muted">{t('account.conflicts', { count: status.lastReport.conflictsLost })}</AppText>
              ) : null}
              <Button label={t('account.syncNow')} onPress={syncNow} loading={busy || status.running} disabled={!status.online} variant="secondary" />
              {!status.online ? <AppText variant="caption" tone="muted">{t('account.syncNow.offline')}</AppText> : null}
            </>
          ) : null}

          {note ? <AppText tone="primary" accessibilityLiveRegion="polite">{t(note)}</AppText> : null}
          {error ? <AppText tone="danger" accessibilityRole="alert" accessibilityLiveRegion="polite">{t('account.errorPrefix', { message: t(error) })}</AppText> : null}

          {status.signedIn ? <Button label={t('account.signOut')} variant="ghost" onPress={() => setDialog('sign_out')} /> : null}
        </>
      )}

      <Sheet visible={dialog === 'restore'} title={t('account.restore.title')} onClose={() => setDialog(null)}>
        <View style={{ gap: 12, paddingBottom: 12 }}>
          <AppText>{t('account.restore.body')}</AppText>
          <Button label={t('account.restore.cta')} onPress={restore} loading={busy} />
        </View>
      </Sheet>

      <Sheet visible={dialog === 'choice'} title={t('account.choice.title')} onClose={() => setDialog(null)}>
        <View style={{ gap: 12, paddingBottom: 12 }}>
          <AppText>{t('account.choice.body')}</AppText>
          <AppText variant="bodyStrong">{t('account.choice.merge.title')}</AppText>
          <AppText tone="muted">{t('account.choice.merge.body')}</AppText>
          <AppText tone="muted">{t('account.choice.merge.caveat')}</AppText>
          <Button label={t('account.choice.merge.cta')} onPress={() => apply('merge')} loading={busy} />
          <AppText variant="bodyStrong">{t('account.choice.replace.title')}</AppText>
          <AppText tone="muted">{t('account.choice.replace.body')}</AppText>
          <Button label={t('account.choice.replace.cta')} variant="secondary" onPress={() => setDialog('replace_confirm')} />
        </View>
      </Sheet>

      <Sheet visible={dialog === 'replace_confirm'} title={t('account.replace.title')} onClose={() => setDialog('choice')}>
        <View style={{ gap: 12, paddingBottom: 12 }}>
          <AppText variant="bodyStrong" tone="danger">{t('account.replace.warning')}</AppText>
          <AppText>{t('account.replace.erases')}</AppText>
          <AppText tone="muted">{t('account.replace.kept')}</AppText>
          {/* Keep local data (Cancel) is the wider action; the erase is narrower, quieter, but clearly labelled in the danger colour. */}
          <ActionRow
            primary={{ label: t('cancel'), onPress: () => setDialog('choice') }}
            secondary={{ label: t('account.replace.confirm'), variant: 'dangerQuiet', onPress: () => apply('replace_local'), loading: busy }}
          />
        </View>
      </Sheet>

      <Sheet visible={dialog === 'sign_out'} title={t('account.signOut.title')} onClose={() => setDialog(null)}>
        <View style={{ gap: 12, paddingBottom: 12 }}>
          <AppText>{t('account.signOut.body')}</AppText>
          <ActionRow
            primary={{ label: t('cancel'), onPress: () => setDialog(null) }}
            secondary={{ label: t('account.signOut.confirm'), onPress: signOut, loading: busy }}
          />
        </View>
      </Sheet>
    </Screen>
  );
}
