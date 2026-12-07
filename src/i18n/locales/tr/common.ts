import type { MessageNamespace } from '../../types';

const common: MessageNamespace = {
  ok: 'Tamam',
  cancel: 'İptal',
  save: 'Kaydet',
  delete: 'Sil',
  undo: 'Geri al',
  retry: 'Yeniden dene',
  'offline.banner': 'Çevrimdışısınız. Bağlantı geri geldiğinde değişiklikler senkronize edilir.',
  'saved.as': 'Şu adla kaydedildi: {name}',
  // Turkish CLDR plural rules use only `other`.
  'items.count': { other: '{count} öğe' },
};

export default common;
