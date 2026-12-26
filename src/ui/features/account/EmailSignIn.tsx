import React, { useState } from 'react';
import { View } from 'react-native';
import { AppText, Button, TextField } from '../../components';
import { useT } from '../../../i18n/react';
import type { MessageKey } from '../../../i18n';
import { CODE_LENGTH, looksLikeEmail, type AuthClient, type AuthError } from './authClient';

const ERROR_KEY: Record<AuthError, MessageKey> = {
  network: 'account.signIn.error.network',
  invalid_email: 'account.signIn.error.email',
  wrong_code: 'account.signIn.error.wrongCode',
  code_expired: 'account.signIn.error.expired',
  too_many_attempts: 'account.signIn.error.attempts',
  rate_limited: 'account.signIn.error.rateLimited',
  unexpected: 'account.error.signIn',
};

/** Two steps: the email address, then the code sent to it. A first sign-in creates the account. */
export function EmailSignIn({ authClient, onSignedIn }: { authClient: AuthClient; onSignedIn: (token: string) => Promise<void> }) {
  const t = useT();
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [step, setStep] = useState<'email' | 'code'>('email');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<MessageKey | null>(null);
  const [resent, setResent] = useState(false);

  const run = async (fn: () => Promise<void>) => {
    if (busy) return;
    setBusy(true); setError(null); setResent(false);
    try { await fn(); } catch { setError('account.error.unexpected'); } finally { setBusy(false); }
  };

  const send = (again: boolean) => run(async () => {
    if (!looksLikeEmail(email)) { setError('account.signIn.error.email'); return; }
    const r = await authClient.requestCode(email);
    if (r.status === 'error') { setError(ERROR_KEY[r.code]); return; }
    setCode(''); setStep('code'); setResent(again);
  });

  const verify = () => run(async () => {
    if (code.trim().length !== CODE_LENGTH) { setError('account.signIn.error.codeLength'); return; }
    const r = await authClient.verifyCode(email, code);
    if (r.status === 'error') { setError(ERROR_KEY[r.code]); return; }
    await onSignedIn(r.token);
  });

  const message = error ? t(error) : undefined;

  if (step === 'email') {
    return (
      <View style={{ gap: 12 }}>
        <TextField
          label={t('account.signIn.email')} value={email} onChangeText={setEmail} error={message}
          hint={t('account.signIn.email.hint')} keyboardType="email-address" autoComplete="email" textContentType="emailAddress"
          autoCapitalize="none" autoCorrect={false} returnKeyType="send" onSubmitEditing={() => { void send(false); }}
        />
        <Button label={t('account.signIn.send')} onPress={() => { void send(false); }} loading={busy} />
      </View>
    );
  }

  return (
    <View style={{ gap: 12 }}>
      <AppText accessibilityLiveRegion="polite">{t('account.signIn.sent', { email: email.trim() })}</AppText>
      <TextField
        label={t('account.signIn.code')} value={code} onChangeText={(v) => setCode(v.replace(/\D/g, ''))} error={message}
        keyboardType="number-pad" autoComplete="one-time-code" textContentType="oneTimeCode" maxLength={CODE_LENGTH} autoFocus
      />
      <Button label={t('account.signIn.verify')} onPress={() => { void verify(); }} loading={busy} />
      <Button label={t('account.signIn.resend')} variant="ghost" onPress={() => { void send(true); }} disabled={busy} />
      <Button label={t('account.signIn.changeEmail')} variant="ghost" onPress={() => { setStep('email'); setError(null); setResent(false); }} disabled={busy} />
      {resent ? <AppText tone="primary" accessibilityLiveRegion="polite">{t('account.signIn.resent')}</AppText> : null}
    </View>
  );
}
