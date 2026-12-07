import type { MessageNamespace } from '../../types';

const common: MessageNamespace = {
  ok: 'OK',
  cancel: 'Annuler',
  save: 'Enregistrer',
  delete: 'Supprimer',
  undo: 'Annuler la dernière action',
  retry: 'Réessayer',
  'offline.banner': 'Vous êtes hors ligne. Les modifications seront synchronisées à la reconnexion.',
  'saved.as': 'Enregistré sous {name}',
  'items.count': { one: '{count} élément', other: '{count} éléments' },
};

export default common;
