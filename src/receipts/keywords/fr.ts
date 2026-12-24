import type { KeywordSet } from './types';

/** French receipt keywords. Lowercase and accent-folded (see ../fold.ts). */
export const fr: KeywordSet = {
  totalTerms: [
    { term: 'net a payer', strength: 'strong' },
    { term: 'total ttc', strength: 'strong' },
    { term: 'montant total', strength: 'strong' },
    { term: 'total', strength: 'strong' },
    { term: 'montant', strength: 'weak' },
  ],
  totalExcludeTerms: ['sous-total', 'sous total', 'total tva', 'total ht', 'remise', 'rendu', 'monnaie'],
  tenderTerms: ['especes', 'carte', 'cb', 'paiement'],
  identifierTerms: ['facture', 'ticket', 'commande', 'caissier', 'caisse', 'siret', 'tva intra'],
  itemSkipTerms: ['tva', 'sous-total', 'remise', 'pourboire', 'rendu'],
  genericMerchantWords: ['facture', 'ticket', 'date', 'heure', 'merci', 'bienvenue'],
  months: {
    janv: 1, janvier: 1, fevr: 2, fevrier: 2, mars: 3, avr: 4, avril: 4, juin: 6, juil: 7, juillet: 7,
    aout: 8, septembre: 9, octobre: 10, novembre: 11, decembre: 12,
  },
};
