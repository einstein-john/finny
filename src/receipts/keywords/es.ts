import type { KeywordSet } from './types';

/** Spanish receipt keywords. Lowercase and accent-folded (see ../fold.ts). */
export const es: KeywordSet = {
  totalTerms: [
    { term: 'total a pagar', strength: 'strong' },
    { term: 'importe total', strength: 'strong' },
    { term: 'total', strength: 'strong' },
    { term: 'importe', strength: 'weak' },
  ],
  totalExcludeTerms: ['total iva', 'base imponible', 'descuento', 'cambio', 'entregado'],
  tenderTerms: ['efectivo', 'tarjeta', 'pagado'],
  identifierTerms: ['factura', 'ticket', 'pedido', 'mesa', 'cajero', 'nif', 'cif'],
  itemSkipTerms: ['iva', 'descuento', 'propina', 'cambio'],
  genericMerchantWords: ['factura', 'ticket', 'fecha', 'hora', 'gracias', 'bienvenido'],
  months: {
    ene: 1, enero: 1, febrero: 2, marzo: 3, abr: 4, abril: 4, mayo: 5, junio: 6, julio: 7, ago: 8, agosto: 8,
    septiembre: 9, octubre: 10, noviembre: 11, dic: 12, diciembre: 12,
  },
};
