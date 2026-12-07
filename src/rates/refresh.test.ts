import { describe, it, expect } from '@jest/globals';
import type { RateRow, RatesProvider } from '../contracts/rates';
import { RatesInvalidResponseError, RatesNetworkError } from './errors';
import {
  AUTO_REFRESH_INTERVAL_MS,
  backoffDelayMs,
  refreshRates,
  shouldRefresh,
  type RatesStore,
} from './refresh';
import { createFrankfurterProvider, type FetchLike } from './frankfurterProvider';

const NOW = Date.UTC(2026, 11, 7, 12, 0, 0);
const OK_RESULT = { rates: { USD: '1.082', NGN: '1497.29' }, rateDate: '2026-12-07' };

/** Each call consumes the next outcome; the last one repeats. */
function scriptedProvider(outcomes: Array<'ok' | 'network' | 'invalid'>): { provider: RatesProvider; calls: () => number } {
  let calls = 0;
  const provider: RatesProvider = {
    id: 'test',
    async fetchLatest() {
      const outcome = outcomes[Math.min(calls, outcomes.length - 1)];
      calls++;
      if (outcome === 'network') throw new RatesNetworkError();
      if (outcome === 'invalid') throw new RatesInvalidResponseError();
      return OK_RESULT;
    },
  };
  return { provider, calls: () => calls };
}

function memoryStore(): RatesStore & { rows: RateRow[]; writes: number } {
  const store = {
    rows: [] as RateRow[],
    writes: 0,
    putProviderRates(rows: RateRow[]) {
      store.writes++;
      store.rows.push(...rows);
    },
    lastFetchedAt: () => null,
  };
  return store;
}

const noSleep = { sleep: async (_ms: number) => {}, random: () => 0.5 };

describe('refreshRates', () => {
  it('stores provider rows as decimal strings, stamped with the device time', async () => {
    const { provider } = scriptedProvider(['ok']);
    const store = memoryStore();

    const result = await refreshRates({ provider, base: 'EUR', symbols: ['USD', 'NGN'], now: NOW, store, ...noSleep });

    expect(result).toEqual({ ok: true, count: 2, rateDate: '2026-12-07' });
    expect(store.rows).toEqual([
      { base: 'EUR', quote: 'USD', rate: '1.082', rateDate: '2026-12-07', fetchedAt: NOW, source: 'provider' },
      { base: 'EUR', quote: 'NGN', rate: '1497.29', rateDate: '2026-12-07', fetchedAt: NOW, source: 'provider' },
    ]);
  });

  it('retries after an HTTP 500 and succeeds on the second attempt (backoff)', async () => {
    const fetchCalls: number[] = [];
    const fetchImpl: FetchLike = async () => {
      fetchCalls.push(fetchCalls.length);
      if (fetchCalls.length === 1) return { ok: false, status: 500, text: async () => '' };
      return {
        ok: true,
        status: 200,
        text: async () => '[{"date":"2026-12-07","base":"EUR","quote":"USD","rate":1.082}]',
      };
    };
    const provider = createFrankfurterProvider({ fetchImpl });
    const delays: number[] = [];
    const store = memoryStore();

    const result = await refreshRates({
      provider,
      base: 'EUR',
      symbols: ['USD'],
      now: NOW,
      store,
      sleep: async (ms) => { delays.push(ms); },
      random: () => 0,
    });

    expect(result).toEqual({ ok: true, count: 1, rateDate: '2026-12-07' });
    expect(fetchCalls).toHaveLength(2);
    expect(delays).toEqual([250]);
    expect(store.rows.map((r) => r.rate)).toEqual(['1.082']);
  });

  it('gives up after 3 network failures and reports network, never throwing', async () => {
    const { provider, calls } = scriptedProvider(['network', 'network', 'network', 'ok']);
    const delays: number[] = [];
    const store = memoryStore();

    const result = await refreshRates({
      provider,
      base: 'EUR',
      symbols: ['USD'],
      now: NOW,
      store,
      retries: 10,
      sleep: async (ms) => { delays.push(ms); },
      random: () => 0.5,
    });

    expect(result).toEqual({ ok: false, error: 'network' });
    expect(calls()).toBe(3);
    // Equal jitter with random() = 0.5 gives 75% of the exponential backoff (500ms, 1000ms).
    expect(delays).toEqual([375, 750]);
    expect(store.writes).toBe(0);
  });

  it('does not retry an invalid response and reports invalid', async () => {
    const { provider, calls } = scriptedProvider(['invalid']);
    const store = memoryStore();

    const result = await refreshRates({ provider, base: 'EUR', symbols: ['USD'], now: NOW, store, ...noSleep });

    expect(result).toEqual({ ok: false, error: 'invalid' });
    expect(calls()).toBe(1);
  });

  it('caps retries so that at most 3 attempts are made', async () => {
    const { provider, calls } = scriptedProvider(['network']);

    await refreshRates({ provider, base: 'EUR', symbols: ['USD'], now: NOW, store: memoryStore(), retries: 0, ...noSleep });
    expect(calls()).toBe(1);

    const again = scriptedProvider(['network']);
    await refreshRates({ provider: again.provider, base: 'EUR', symbols: ['USD'], now: NOW, store: memoryStore(), retries: 99, ...noSleep });
    expect(again.calls()).toBe(3);
  });

  it('treats a non-Error throw from the provider as a network failure without throwing', async () => {
    const provider: RatesProvider = {
      id: 'weird',
      fetchLatest: () => Promise.reject('boom'),
    };

    const result = await refreshRates({ provider, base: 'EUR', symbols: ['USD'], now: NOW, store: memoryStore(), ...noSleep });

    expect(result).toEqual({ ok: false, error: 'network' });
  });

  it('reports invalid and makes no request when no symbols are requested', async () => {
    const { provider, calls } = scriptedProvider(['ok']);

    const result = await refreshRates({ provider, base: 'EUR', symbols: [], now: NOW, store: memoryStore(), ...noSleep });

    expect(result).toEqual({ ok: false, error: 'invalid' });
    expect(calls()).toBe(0);
  });

  it('reports invalid when the store write fails', async () => {
    const { provider } = scriptedProvider(['ok']);
    const store: RatesStore = {
      putProviderRates() { throw new Error('disk full'); },
      lastFetchedAt: () => null,
    };

    const result = await refreshRates({ provider, base: 'EUR', symbols: ['USD'], now: NOW, store, ...noSleep });

    expect(result).toEqual({ ok: false, error: 'invalid' });
  });

  it('keeps backoff within half to full of the exponential delay, capped at 4s', () => {
    expect(backoffDelayMs(1, () => 0)).toBe(250);
    expect(backoffDelayMs(1, () => 0.999999)).toBeCloseTo(500, 0);
    expect(backoffDelayMs(2, () => 0)).toBe(500);
    expect(backoffDelayMs(10, () => 1)).toBeLessThanOrEqual(4000);
  });
});

describe('shouldRefresh (ADR-012)', () => {
  const day = AUTO_REFRESH_INTERVAL_MS;

  it('manual mode never fetches, even on an explicit request', () => {
    expect(shouldRefresh({ mode: 'manual', lastFetchedAt: null, now: NOW, online: true })).toBe(false);
    expect(shouldRefresh({ mode: 'manual', lastFetchedAt: null, now: NOW, online: true, explicit: true })).toBe(false);
  });

  it('manual mode makes zero provider calls through the refresh gate', async () => {
    const { provider, calls } = scriptedProvider(['ok']);
    const store = memoryStore();

    if (shouldRefresh({ mode: 'manual', lastFetchedAt: null, now: NOW, online: true, explicit: true })) {
      await refreshRates({ provider, base: 'EUR', symbols: ['USD'], now: NOW, store, ...noSleep });
    }

    expect(calls()).toBe(0);
    expect(store.writes).toBe(0);
  });

  it('auto mode fetches when there was never a fetch and the device is online', () => {
    expect(shouldRefresh({ mode: 'auto', lastFetchedAt: null, now: NOW, online: true })).toBe(true);
  });

  it('auto mode never fetches while offline, even on an explicit request', () => {
    expect(shouldRefresh({ mode: 'auto', lastFetchedAt: null, now: NOW, online: false })).toBe(false);
    expect(shouldRefresh({ mode: 'auto', lastFetchedAt: NOW - 2 * day, now: NOW, online: false, explicit: true })).toBe(false);
  });

  it('auto mode allows at most one fetch per 24h, with the boundary at exactly 24h', () => {
    expect(shouldRefresh({ mode: 'auto', lastFetchedAt: NOW - day + 1, now: NOW, online: true })).toBe(false);
    expect(shouldRefresh({ mode: 'auto', lastFetchedAt: NOW - day, now: NOW, online: true })).toBe(true);
    expect(shouldRefresh({ mode: 'auto', lastFetchedAt: NOW - day - 1, now: NOW, online: true })).toBe(true);
    expect(shouldRefresh({ mode: 'auto', lastFetchedAt: NOW, now: NOW, online: true })).toBe(false);
  });

  it('auto mode fetches on an explicit user refresh even inside the 24h window', () => {
    expect(shouldRefresh({ mode: 'auto', lastFetchedAt: NOW - 1000, now: NOW, online: true, explicit: true })).toBe(true);
  });

  it('auto mode treats a last-fetch time in the future (clock moved back) as stale', () => {
    expect(shouldRefresh({ mode: 'auto', lastFetchedAt: NOW + 60_000, now: NOW, online: true })).toBe(true);
  });
});
