/** Keyword data shape for the heuristic receipt parser. One module per language (keywords/en.ts, ...). */
export type TotalStrength = 'strong' | 'weak';

export interface TotalTerm {
  readonly term: string;
  readonly strength: TotalStrength;
}

export interface KeywordSet {
  /** Lowercase terms that mark a total line. Strong terms win over weak ones. */
  readonly totalTerms: readonly TotalTerm[];
  /** Lines containing these are never a total (subtotal, tax totals, change, tendered). */
  readonly totalExcludeTerms: readonly string[];
  /** Payment-method words. Such lines are ignored for the largest-amount sanity check and as items. */
  readonly tenderTerms: readonly string[];
  /** Receipt numbers, table/guest/server labels and similar. Not merchants, not items. */
  readonly identifierTerms: readonly string[];
  /** Item rows containing these are skipped (tip, tax, discount, ...). */
  readonly itemSkipTerms: readonly string[];
  /** Header words that can never be the merchant name. */
  readonly genericMerchantWords: readonly string[];
  /** Lowercase month name or abbreviation to month number. */
  readonly months: Readonly<Record<string, number>>;
}
