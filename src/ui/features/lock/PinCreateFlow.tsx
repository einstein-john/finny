import React, { useCallback, useState } from 'react';
import { View } from 'react-native';
import { AppText } from '../../components';
import { PIN_LENGTH, validatePinFormat } from '../../../security';
import { PinDots, PinPad } from './PinPad';

const WEAK_MESSAGES = {
  invalid_length: `Use exactly ${PIN_LENGTH} digits.`,
  not_digits: 'Use digits only.',
  too_weak: 'That PIN is too easy to guess. Avoid repeated or sequential digits.',
} as const;

/**
 * Create + confirm a PIN. The PIN lives only in component state and is cleared as soon as it is handed to
 * `onSubmit` (or on any mismatch/error). `onSubmit` must resolve once the PIN is stored; a rejection shows a generic error.
 */
export function PinCreateFlow({ onSubmit }: { onSubmit: (pin: string) => Promise<void> }) {
  const [stage, setStage] = useState<'create' | 'confirm'>('create');
  const [first, setFirst] = useState('');
  const [entry, setEntry] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const finish = useCallback(async (candidate: string, original: string) => {
    if (candidate !== original) {
      setFirst(''); setEntry(''); setStage('create');
      setError('The PINs did not match. Choose your PIN again.');
      return;
    }
    setBusy(true);
    try {
      await onSubmit(candidate);
    } catch {
      setError('Could not save your PIN. Try again.');
      setStage('create');
    } finally {
      setFirst(''); setEntry(''); setBusy(false);
    }
  }, [onSubmit]);

  const onDigit = (d: string) => {
    if (busy || entry.length >= PIN_LENGTH) return;
    setError(null);
    const next = entry + d;
    setEntry(next);
    if (next.length < PIN_LENGTH) return;
    if (stage === 'create') {
      const problem = validatePinFormat(next);
      if (problem) { setEntry(''); setError(WEAK_MESSAGES[problem]); return; }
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
          ? 'Choose a 6-digit PIN you’ll remember. We never store the PIN itself.'
          : 'Enter the same PIN again to confirm it.'}
      </AppText>
      <PinDots count={entry.length} />
      <View style={{ minHeight: 40, paddingHorizontal: 24 }} accessibilityLiveRegion="polite">
        {error ? <AppText variant="label" tone="danger" align="center">{`Error: ${error}`}</AppText> : busy ? <AppText variant="label" tone="muted" align="center">Saving...</AppText> : null}
      </View>
      <PinPad onDigit={onDigit} onDelete={onDelete} disabled={busy} />
    </View>
  );
}
