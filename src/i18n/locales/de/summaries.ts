import type { MessageNamespace } from '../../types';

const summaries: MessageNamespace = {
  'summaries.title': 'Auswertungen',
  'summaries.period': 'Zeitraum',
  'summaries.range.month': 'Monat',
  'summaries.range.3m': '3 Monate',
  'summaries.range.year': 'Jahr',
  'summaries.last3': 'Letzte 3 Monate',
  'summaries.last12': 'Letzte 12 Monate',
  'summaries.empty.title': 'Noch keine Ausgaben',
  'summaries.empty.bodyMonth': 'Im {month} wurde noch nichts ausgegeben. Füge eine Ausgabe hinzu, dann erscheint sie hier.',
  'summaries.empty.bodyPeriod': 'In diesem Zeitraum wurde noch nichts ausgegeben. Füge eine Ausgabe hinzu, dann erscheint sie hier.',
  'summaries.byCategory': 'Ausgaben nach Kategorie',
  'summaries.total': '{period} · {amount} gesamt',
  'summaries.itemA11y': '{name}, {amount}, {percent} Prozent der Ausgaben',
  'summaries.percentOfSpending': '{percent} Prozent der Ausgaben',
  'summaries.byMonth': 'Nach Monat',
  'summaries.monthA11y': '{month}: {amount} ausgegeben',
};

export default summaries;
