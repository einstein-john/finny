/** Exchange-rate contracts (ADR-012). Conversion is presentation-only; rows are never rewritten. */
export type RateSource = 'provider' | 'manual';
export type RatesMode = 'auto' | 'manual';

/** Units of `quote` per 1 `base`, as a DECIMAL STRING (never a float). */
export interface RateRow {
  base: string; quote: string; rate: string;
  /** YYYY-MM-DD the provider says the rate is for. */
  rateDate: string;
  /** epoch ms when this device received it. */
  fetchedAt: number;
  source: RateSource;
}

/** ADR-012 "Rate awareness". none = at least one currency had no rate. */
export type RatesStatus = 'fresh' | 'last_known' | 'old' | 'manual' | 'none';

export interface RatesProvider {
  readonly id: string;
  /** Latest rates for `symbols` against `base`. Must use a timeout, never throw non-Error values, never block screens. */
  fetchLatest(base: string, symbols: string[]): Promise<{ rates: Record<string, string>; rateDate: string }>;
}
