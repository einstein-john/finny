import type { MessageNamespace } from '../../types';

const summaries: MessageNamespace = {
  'summaries.title': 'Özetler',
  'summaries.period': 'Dönem',
  'summaries.range.month': 'Ay',
  'summaries.range.3m': '3 ay',
  'summaries.range.year': 'Yıl',
  'summaries.last3': 'Son 3 ay',
  'summaries.last12': 'Son 12 ay',
  'summaries.empty.title': 'Henüz harcama yok',
  'summaries.empty.bodyMonth': '{month} ayında henüz harcama yok. Bir gider ekleyin, burada görünecek.',
  'summaries.empty.bodyPeriod': 'Bu dönemde henüz harcama yok. Bir gider ekleyin, burada görünecek.',
  'summaries.byCategory': 'Kategoriye göre harcama',
  'summaries.total': '{period} · toplam {amount}',
  'summaries.itemA11y': '{name}, {amount}, harcamanın yüzde {percent} kadarı',
  'summaries.percentOfSpending': 'Harcamanın yüzde {percent} kadarı',
  'summaries.byMonth': 'Aya göre',
  'summaries.monthA11y': '{month}, {amount} harcandı',
};

export default summaries;
