import type { MessageNamespace } from '../../types';

const summaries: MessageNamespace = {
  'summaries.title': 'Récapitulatifs',
  'summaries.period': 'Période',
  'summaries.range.month': 'Mois',
  'summaries.range.3m': '3 mois',
  'summaries.range.year': 'Année',
  'summaries.last3': '3 derniers mois',
  'summaries.last12': '12 derniers mois',
  'summaries.empty.title': 'Aucune dépense pour l’instant',
  'summaries.empty.bodyMonth': 'Aucune dépense en {month} pour l’instant. Ajoutez une dépense et elle apparaîtra ici.',
  'summaries.empty.bodyPeriod': 'Aucune dépense sur cette période pour l’instant. Ajoutez une dépense et elle apparaîtra ici.',
  'summaries.byCategory': 'Dépenses par catégorie',
  'summaries.total': '{period} · {amount} au total',
  'summaries.itemA11y': '{name}, {amount}, {percent} pour cent des dépenses',
  'summaries.percentOfSpending': '{percent} pour cent des dépenses',
  'summaries.byMonth': 'Par mois',
  'summaries.monthA11y': '{month}, {amount} dépensés',
};

export default summaries;
