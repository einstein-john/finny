import type { KeywordSet } from './types';

/** Turkish receipt keywords. Lowercase and accent-folded (see ../fold.ts). */
export const tr: KeywordSet = {
  totalTerms: [
    { term: 'genel toplam', strength: 'strong' },
    { term: 'odenecek tutar', strength: 'strong' },
    { term: 'toplam', strength: 'strong' },
    { term: 'tutar', strength: 'weak' },
  ],
  totalExcludeTerms: ['ara toplam', 'topkdv', 'toplam kdv', 'kdv toplam', 'kdv tutari', 'toplam indirim', 'indirim', 'para ustu'],
  tenderTerms: ['nakit', 'kredi karti', 'banka karti', 'kredi', 'odeme'],
  identifierTerms: ['fis no', 'belge no', 'fatura no', 'kasiyer', 'kasa', 'masa', 'vergi no', 'mersis', 'vkn', 'tckn'],
  itemSkipTerms: ['toplam', 'ara toplam', 'kdv', 'topkdv', 'indirim', 'para ustu', 'bahsis'],
  genericMerchantWords: ['fis', 'fatura', 'e-arsiv', 'tarih', 'saat', 'tesekkur', 'tesekkurler', 'hosgeldiniz'],
  months: {
    oca: 1, ocak: 1, sub: 2, subat: 2, mart: 3, nis: 4, nisan: 4, mayis: 5, haz: 6, haziran: 6,
    tem: 7, temmuz: 7, agu: 8, agustos: 8, eyl: 9, eylul: 9, eki: 10, ekim: 10, kas: 11, kasim: 11, ara: 12, aralik: 12,
  },
};
