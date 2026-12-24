import { describe, expect, it } from '@jest/globals';
import { foldLatin } from './fold';
import { createHeuristicParser } from './heuristicParser';

const parse = (lines: string[], defaultCurrency = 'EUR') =>
  createHeuristicParser().parse(
    { lines: lines.map((text) => ({ text })) },
    { locale: 'en-GB', defaultCurrency, today: '2026-12-24' },
  );

describe('receipt keywords by language (synthetic receipts)', () => {
  it('Turkish: skips subtotal and VAT, reads TL and starred prices', () => {
    const draft = parse([
      'ÖRNEK MARKET', 'TARİH: 23.12.2026', 'FİŞ NO: 0042', 'EKMEK *12,50', 'SÜT *37,50',
      'ARA TOPLAM *50,00', 'TOPKDV *4,55', 'TOPLAM *50,00 TL', 'NAKİT *100,00', 'PARA ÜSTÜ *50,00',
    ]);
    expect(draft).toMatchObject({ merchant: 'ÖRNEK MARKET', date: '2026-12-23', totalMinor: 5000, currency: 'TRY' });
    expect(draft.items.map((i) => i.totalMinor)).toEqual([1250, 3750]);
  });

  it('German', () => {
    const draft = parse(['BEISPIEL MARKT', '3. März 2026', 'Brot 2,00', 'Zwischensumme 2,00', 'SUMME EUR 2,00', 'Bargeld 5,00', 'Rückgeld 3,00']);
    expect(draft).toMatchObject({ date: '2026-03-03', totalMinor: 200 });
  });

  it('Spanish', () => {
    const draft = parse(['TIENDA EJEMPLO', '5 septiembre 2026', 'Pan 1,50', 'TOTAL A PAGAR 1,50', 'Efectivo 10,00', 'Cambio 8,50']);
    expect(draft).toMatchObject({ date: '2026-09-05', totalMinor: 150 });
  });

  it('French', () => {
    const draft = parse(['MARCHÉ EXEMPLE', '14 août 2026', 'Pain 1,20', 'Sous-total 1,20', 'NET À PAYER 1,20', 'Espèces 5,00', 'Rendu 3,80']);
    expect(draft).toMatchObject({ date: '2026-08-14', totalMinor: 120 });
  });

  it('folding keeps the length', () => {
    const text = 'İĞNE ığüşöç Ärger ß €';
    expect(foldLatin(text)).toHaveLength(text.length);
    expect(foldLatin(text)).toBe('IGNE igusoc Arger ß €');
  });
});
