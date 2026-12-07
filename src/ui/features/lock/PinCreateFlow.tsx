import React, { useCallback, useState } from 'react';
import { View } from 'react-native';
import { AppText } from '../../components';
import { PIN_LENGTH, validatePinFormat } from '../../../security';
import { useT } from '../../../i18n/react';
import type { MessageKey } from '../../../i18n';
import { PinDots, PinPad } from './PinPad';

const WEAK_MESSAGE_KEYS = {
  invalid_length: 'security.pin.weak.length',
  not_digits: 'security.pin.weak.digits',
  too_weak: 'security.pin.weak.tooWeak',
} as const satisfies Record<string, MessageKey>;

/**
 * Create + confirm a PIN. The PIN lives only in component state and is cleared as soon as it is handed to
 * `onSubmit` (or on any mismatch/error). `onSubmit` must resolve once the PIN is stored; a rejection shows a generic error.
 */
export function PinCreateFlow({ onSubmit }: { onSubmit: (pin: string) => Promise<void> }) {
  const t = useT();
  const [stage, setStage] = useState<'create' | 'confirm'>('create');
  const [first, setFirst] = useState('');
  const [entry, setEntry] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const finish = useCallback(async (candidate: string, original: string) => {
    if (candidate !== original) {
      setFirst(''); setEntry(''); setStage('create');
      setError(t('security.pin.mismatch'));
      return;
    }
    setBusy(true);
    try {
      await onSubmit(candidate);
    } catch {
      setError(t('security.pin.saveFailed'));
      setStage('create');
    } finally {
      setFirst(''); setEntry(''); setBusy(false);
    }
  }, [onSubmit, t]);

  const onDigit = (d: string) => {
    if (busy || entry.length >= PIN_LENGTH) return;
    setError(null);
    const next = entry + d;
    setEntry(next);
    if (next.length < PIN_LENGTH) return;
    if (stage === 'create') {
      const problem = validatePinFormat(next);
      if (problem) { setEntry(''); setError(t(WEAK_MESSAGE_KEYS[problem], { length: PIN_LENGTH })); return; }
      setFirst(next); setEntry(''); setStage('confirm');
    } else {
      void finish(next, first);
    }
  };

  const onDelete = () => { if (!busy) { setEntry((e) => e.slice(0, -1)); setError(null); } };

  return (
    <View style={{ flex: 1, gap: 24, paddingTop: 16 }}>
      <AppText tone="muted" align="center" style={{ paddingHorizontal: 24 }}>
        {stage === 'create'
          ? t('security.pin.create.prompt', { length: PIN_LENGTH })
          : t('security.pin.confirm.prompt')}
      </AppText>
      <PinDots count={entry.length} />
      <View style={{ minHeight: 40, paddingHorizontal: 24 }} accessibilityLiveRegion="polite">
        {error ? <AppText variant="label" tone="danger" align="center">{t('security.error', { message: error })}</AppText> : null}
        {!error && busy ? <AppText variant="label" tone="muted" align="center">{t('security.pin.saving')}</AppText> : null}
      </View>
      <PinPad onDigit={onDigit} onDelete={onDelete} disabled={busy} />
    </View>
  );
}
