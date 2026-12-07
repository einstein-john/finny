import type { RateRow, RatesMode, RatesProvider } from '../contracts/rates';
import { RatesInvalidResponseError } from './errors';

/** Implemented by the data-layer service (src/services). Rows are written as received; nothing is converted. */
export interface RatesStore {
  putProviderRates(rows: RateRow[]): void | Promise<void>;
  /** epoch ms of the last successful provider fetch, or null if none. */
  lastFetchedAt(): number | null | Promise<number | null>;
}

export type RefreshResult =
  | { ok: true; count: number; rateDate: string }
  | { ok: false; error: 'network' | 'invalid' };

export interface RefreshOptions {
  provider: RatesProvider;
  base: string;
  symbols: string[];
  /** epoch ms; stamped on every stored row as fetchedAt. */
  now: number;
  store: RatesStore;
  /** Extra attempts after the first. Capped so the total is at most 3 attempts. Default 2. */
  retries?: number;
  sleep?: (ms: number) => Promise<void>;
  /** Returns a value in [0, 1). Injectable for deterministic tests. */
  random?: () => number;
}

/** ADR-012: auto mode refreshes at most once per 24h. */
export const AUTO_REFRESH_INTERVAL_MS = 24 * 60 * 60 * 1000;

const MAX_ATTEMPTS = 3;
const BASE_BACKOFF_MS = 500;
const MAX_BACKOFF_MS = 4000;

/** Equal jitter: the delay stays between half and all of the exponential backoff. `attempt` is the 1-based attempt that just failed. */
export function backoffDelayMs(attempt: number, random: () => number): number {
  const exponential = Math.min(MAX_BACKOFF_MS, BASE_BACKOFF_MS * 2 ** (attempt - 1));
  return exponential * (0.5 + random() * 0.5);
}

const defaultSleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Fetches provider rates and stores them. Never throws: failures come back as { ok: false }.
 * Only network failures are retried. An invalid response is not retried because a retry would get the same answer.
 */
export async function refreshRates(options: RefreshOptions): Promise<RefreshResult> {
  const { provider, base, symbols, now, store } = options;
  if (symbols.length === 0) return { ok: false, error: 'invalid' };

  const retries = Math.min(MAX_ATTEMPTS - 1, Math.max(0, Math.floor(options.retries ?? MAX_ATTEMPTS - 1)));
  const maxAttempts = retries + 1;
  const sleep = options.sleep ?? defaultSleep;
  const random = options.random ?? Math.random;

  let fetched: { rates: Record<string, string>; rateDate: string } | null = null;
  for (let attempt = 1; attempt <= maxAttempts && fetched === null; attempt++) {
    try {
      fetched = await provider.fetchLatest(base, symbols);
    } catch (error) {
      if (error instanceof RatesInvalidResponseError) return { ok: false, error: 'invalid' };
      if (attempt === maxAttempts) return { ok: false, error: 'network' };
      await sleep(backoffDelayMs(attempt, random));
    }
  }
  if (fetched === null) return { ok: false, error: 'network' };
  const { rates, rateDate } = fetched;

  const rows: RateRow[] = Object.entries(rates).map(([quote, rate]) => ({
    base,
    quote,
    rate,
    rateDate,
    fetchedAt: now,
    source: 'provider',
  }));
  try {
    await store.putProviderRates(rows);
  } catch {
    // The local write failed, so the rows were not accepted. Reported as invalid because the network side succeeded.
    return { ok: false, error: 'invalid' };
  }
  return { ok: true, count: rows.length, rateDate: fetched.rateDate };
}

export interface RefreshPolicyInput {
  mode: RatesMode;
  lastFetchedAt: number | null;
  now: number;
  online: boolean;
  /** true when the user pressed refresh. Bypasses the 24h throttle in auto mode only. */
  explicit?: boolean;
}

/**
 * ADR-012 refresh policy. Manual mode never fetches, even on an explicit request, so the caller
 * must not call the provider at all when this returns false.
 */
export function shouldRefresh(input: RefreshPolicyInput): boolean {
  if (input.mode === 'manual') return false;
  if (!input.online) return false;
  if (input.explicit === true) return true;
  if (input.lastFetchedAt === null) return true;
  // A last-fetch time in the future means the device clock moved back. Treat it as stale.
  if (input.now < input.lastFetchedAt) return true;
  return input.now - input.lastFetchedAt >= AUTO_REFRESH_INTERVAL_MS;
}
