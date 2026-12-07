import type { MessageNamespace } from '../../types';

const common: MessageNamespace = {
  ok: 'Aceptar',
  cancel: 'Cancelar',
  save: 'Guardar',
  delete: 'Eliminar',
  undo: 'Deshacer',
  retry: 'Reintentar',
  'offline.banner': 'Sin conexión. Los cambios se sincronizarán al reconectarte.',
  'saved.as': 'Guardado como {name}',
  'items.count': { one: '{count} elemento', other: '{count} elementos' },
};

export default common;
