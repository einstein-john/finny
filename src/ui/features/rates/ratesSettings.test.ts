import { describe, it, expect } from '@jest/globals';
import { parseManualRate, parseRatesMode, refreshSymbols } from './ratesSettings';
import { createRatesStore, runRatesRefresh } from './refreshRatesNow';
import type { RatesProvider } from '../../../contracts/rates';

describe('parseManualRate', () => {
  it('accepts plain decimals and a single comma separator', () => {
    expect(parseManualRate('1450.5')).toEqual({ ok: true, rate: '1450.5' });
    expect(parseManualRate(' 0,92 ')).toEqual({ ok: true, rate: '0.92' });
    expect(parseManualRate('007')).toEqual({ ok: true, rate: '7' });
    expect(parseManualRate('0.12345678')).toEqual({ ok: true, rate: '0.12345678' });
  });
  it('rejects bad input with a specific error', () => {
    expect(parseManualRate('')).toEqual({ ok: false, error: 'empty' });
    expect(parseManualRate('0')).toEqual({ ok: false, error: 'positive' });
    expect(parseManualRate('0.000')).toEqual({ ok: false, error: 'positive' });
    expect(parseManualRate('-3')).toEqual({ ok: false, error: 'positive' });
    expect(parseManualRate('1.123456789')).toEqual({ ok: false, error: 'decimals' });
    expect(parseManualRate('1,234.5')).toEqual({ ok: false, error: 'format' });
    expect(parseManualRate('1e5')).toEqual({ ok: false, error: 'format' });
    expect(parseManualRate('abc')).toEqual({ ok: false, error: 'format' });
    expect(parseManualRate('1'.repeat(13))).toEqual({ ok: false, error: 'tooLarge' });
  });
});

describe('modes and symbols', () => {
  it('defaults to auto', () => {
    expect(parseRatesMode(undefined)).toBe('auto');
    expect(parseRatesMode('manual')).toBe('manual');
  });
  it('excludes the base and unsupported codes', () => {
    expect(refreshSymbols('EUR', ['EUR', 'USD', 'NGN', 'XXX', 'USD'])).toEqual(['NGN', 'USD']);
  });
});

function fakeServices(mode: string | undefined, last: number | null) {
  const stored: unknown[] = [];
  const services = {
    settings: { get: (k: string) => (k === 'rates_mode' ? mode : k === 'reporting_currency' ? 'EUR' : undefined), set: () => undefined },
    accounts: { list: () => [{ id: 'a', currency: 'NGN' }] },
    rates: { lastFetchedAt: () => last, putProviderRows: (r: unknown) => { stored.push(r); } },
  };
  return { services: services as never, stored };
}
const provider = (calls: string[]): RatesProvider => ({
  id: 't',
  fetchLatest: async (base, symbols) => { calls.push(`${base}:${symbols.join(',')}`); return { rates: { USD: '1.1' }, rateDate: '2026-12-01' }; },
});

describe('runRatesRefresh', () => {
  it('never calls the provider in manual mode, even when explicit', async () => {
    const calls: string[] = [];
    const { services } = fakeServices('manual', null);
    const out = await runRatesRefresh({ services, online: async () => true, provider: provider(calls) }, { explicit: true });
    expect(out).toEqual({ kind: 'skipped', reason: 'manual' });
    expect(calls).toEqual([]);
  });
  it('skips automatic runs under 24h but honours an explicit one', async () => {
    const calls: string[] = [];
    const now = 1_000_000_000;
    const { services, stored } = fakeServices('auto', now - 1000);
    const deps = { services, online: async () => true, now: () => now, provider: provider(calls) };
    expect(await runRatesRefresh(deps, { explicit: false })).toEqual({ kind: 'skipped', reason: 'recent' });
    const out = await runRatesRefresh(deps, { explicit: true });
    expect(out).toEqual({ kind: 'done', result: { ok: true, count: 1, rateDate: '2026-12-01' } });
    expect(calls).toEqual(['EUR:GBP,NGN,TRY,USD']);
    expect(stored).toHaveLength(1);
  });
  it('does not fetch while offline', async () => {
    const calls: string[] = [];
    const { services } = fakeServices('auto', null);
    const out = await runRatesRefresh({ services, online: async () => false, provider: provider(calls) }, { explicit: true });
    expect(out).toEqual({ kind: 'skipped', reason: 'offline' });
    expect(calls).toEqual([]);
  });
  it('adapter forwards to the service', () => {
    const rows: unknown[] = [];
    const store = createRatesStore({ putProviderRows: (r) => { rows.push(r); }, lastFetchedAt: () => 5 });
    store.putProviderRates([]);
    expect(rows).toHaveLength(1);
    expect(store.lastFetchedAt()).toBe(5);
  });
});
