import React, { useCallback } from 'react';
import { useIsFocused } from 'expo-router';
import { useServices } from './deps';
import { notifyDataChanged, setPendingUndo, usePendingUndo } from './refresh';
import { Snackbar } from './ui';

/** Renders the Undo snackbar for the last soft delete, on whichever screen is focused. */
export function UndoSnackbar() {
  const services = useServices();
  const focused = useIsFocused();
  const pending = usePendingUndo();
  const onUndo = useCallback(() => {
    if (!pending) return;
    services.transactions.undoDelete(pending.id);
    setPendingUndo(null);
    notifyDataChanged();
  }, [pending, services]);
  const dismiss = useCallback(() => setPendingUndo(null), []);
  if (!pending || !focused) return null;
  return <Snackbar message={pending.message} actionLabel="Undo" onAction={onUndo} onDismiss={dismiss} />;
}
