import type { MessageNamespace } from '../../types';

const common: MessageNamespace = {
  ok: 'OK',
  cancel: 'Abbrechen',
  save: 'Speichern',
  delete: 'Löschen',
  undo: 'Rückgängig',
  retry: 'Erneut versuchen',
  'offline.banner': 'Du bist offline. Änderungen werden synchronisiert, sobald du wieder verbunden bist.',
  'saved.as': 'Als {name} gespeichert',
  'items.count': { one: '{count} Eintrag', other: '{count} Einträge' },
};

export default common;
