import type { KeywordSet } from './types';

/** German receipt keywords. Lowercase and accent-folded (see ../fold.ts). */
export const de: KeywordSet = {
  totalTerms: [
    { term: 'gesamtbetrag', strength: 'strong' },
    { term: 'gesamtsumme', strength: 'strong' },
    { term: 'zu zahlen', strength: 'strong' },
    { term: 'summe', strength: 'strong' },
    { term: 'gesamt', strength: 'strong' },
    { term: 'betrag', strength: 'weak' },
  ],
  totalExcludeTerms: ['zwischensumme', 'summe mwst', 'mwst', 'ust', 'ruckgeld', 'rabatt', 'gegeben'],
  // Not "bar" on its own: it appears in merchant names.
  tenderTerms: ['bargeld', 'barzahlung', 'karte', 'ec-karte', 'kartenzahlung'],
  identifierTerms: ['bon-nr', 'beleg', 'rechnung', 'kasse', 'kassierer', 'tisch', 'steuernr', 'ust-idnr'],
  itemSkipTerms: ['summe', 'zwischensumme', 'mwst', 'rabatt', 'ruckgeld', 'trinkgeld', 'pfandruckgabe'],
  genericMerchantWords: ['kassenbon', 'quittung', 'rechnung', 'datum', 'uhrzeit', 'danke', 'willkommen'],
  months: {
    januar: 1, februar: 2, marz: 3, mrz: 3, mai: 5, juni: 6, juli: 7, okt: 10, oktober: 10, dez: 12, dezember: 12,
  },
};
