import { de } from './de';
import { en } from './en';
import { es } from './es';
import { fr } from './fr';
import { tr } from './tr';
import type { KeywordSet } from './types';

/**
 * All receipt languages at once: the receipt's language is independent of the UI language (ADR-017) and the
 * user is not asked for it.
 */
const SETS: readonly KeywordSet[] = [en, tr, de, es, fr];

const merge = <T>(pick: (set: KeywordSet) => readonly T[]): T[] => SETS.flatMap(pick);

export const ALL_KEYWORDS: KeywordSet = {
  totalTerms: merge((s) => s.totalTerms),
  totalExcludeTerms: merge((s) => s.totalExcludeTerms),
  tenderTerms: merge((s) => s.tenderTerms),
  identifierTerms: merge((s) => s.identifierTerms),
  itemSkipTerms: merge((s) => s.itemSkipTerms),
  genericMerchantWords: merge((s) => s.genericMerchantWords),
  months: Object.assign({}, ...SETS.map((s) => s.months)),
};
