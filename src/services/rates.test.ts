import { describe, it, expect } from '@jest/globals';
import type { RateRow } from '../contracts/rates';
import { convert } from '../domain/convert';
import { getRatesStatus, RATES_FRESH_MS, RATES_OLD_MS } from './ratesService';
import { setup } from './testUtil';

const H = 3_600_000;
const NOW = 1_700_000_000_000;
const row = (base: string, quote: string, rate: string, ageMs = 0, source: 'provider' | 'manual' = 'provider', rateDate = '2023-11-14'): RateRow =>
  ({ base, quote, rate, rateDate, fetchedAt: NOW - ageMs, source });

describe('rates store', () => {
  it('puts provider rows, replacing per primary key, and lists them', () => {
    const { services } = setup();
    services.rates.putProviderRows([row('EUR', 'USD', '1.1'), row('EUR', 'GBP', '0.85')]);
    services.rates.putProviderRows([row('EUR', 'USD', '1.2', 0, 'provider', '2023-11-15')]);
    const l = services.rates.list();
    expect(l).toHaveLength(2);
    expect(l.find((r) => r.quote === 'USD')).toMatchObject({ rate: '1.2', rateDate: '2023-11-15' });
  });

  it('rejects a bad batch atomically', () => {
    const { services } = setup();
    services.rates.putProviderRows([row('EUR', 'USD', '1.1')]);
    for (const bad of [
      row('EUR', 'USD', '0'), row('EUR', 'USD', 'abc'), row('EUR', 'USD', '-1'), row('EUR', 'USD', '1e3'), row('EUR', 'EUR', '1'),
      row('EUR', 'XXX', '1'), { ...row('EUR', 'USD', '1'), rateDate: '2023-13-01' }, { ...row('EUR', 'USD', '1'), fetchedAt: -1 },
      { ...row('EUR', 'USD', '1'), source: 'manual' as const },
    ]) {
      expect(() => services.rates.putProviderRows([row('EUR', 'GBP', '0.9'), bad])).toThrow();
    }
    expect(services.rates.list().map((r) => r.quote)).toEqual(['USD']); // nothing from failed batches
    expect(services.rates.list()[0].rate).toBe('1.1');
  });

  it('lastFetchedAt is the newest provider row and ignores manual rows', () => {
    const { services } = setup();
    expect(services.rates.lastFetchedAt()).toBeNull();
    services.rates.setManualRate('USD', 'EUR', '0.9');
    expect(services.rates.lastFetchedAt()).toBeNull();
    services.rates.putProviderRows([row('EUR', 'USD', '1.1', 5000), row('EUR', 'GBP', '0.85', 1000)]);
    expect(services.rates.lastFetchedAt()).toBe(NOW - 1000);
  });

  it('manual rates win for a pair, in either direction, and can be cleared', () => {
    const { services, clock } = setup();
    services.rates.putProviderRows([row('USD', 'EUR', '0.90')]);
    expect(services.rates.getRate('USD', 'EUR')).toMatchObject({ via: 'direct', manual: false });
    const m = services.rates.setManualRate('USD', 'EUR', '0.95');
    expect(m).toMatchObject({ source: 'manual', fetchedAt: clock.t, rateDate: '2023-11-14' });
    expect(services.rates.getRate('USD', 'EUR')).toMatchObject({ manual: true, rate: { num: 95n, den: 100n } });
    // inverse of the manual rate beats a provider row
    expect(services.rates.getRate('EUR', 'USD')).toMatchObject({ via: 'inverse', manual: true, rate: { num: 100n, den: 95n } });
    // setting the opposite direction replaces the earlier manual row
    services.rates.setManualRate('EUR', 'USD', '1.1');
    expect(services.rates.list().filter((r) => r.source === 'manual')).toHaveLength(1);
    services.rates.clearManualRate('USD', 'EUR'); // clears either direction
    expect(services.rates.list().filter((r) => r.source === 'manual')).toHaveLength(0);
    expect(services.rates.getRate('USD', 'EUR')).toMatchObject({ manual: false, rate: { num: 90n, den: 100n } });
    expect(() => services.rates.setManualRate('USD', 'USD', '1')).toThrow();
    expect(() => services.rates.setManualRate('USD', 'EUR', '0')).toThrow();
    expect(() => services.rates.setManualRate('USD', 'EUR', '0,9')).toThrow();
    expect(() => services.rates.setManualRate('USD', 'QQQ', '1')).toThrow();
    expect(() => services.rates.clearManualRate('USD', 'GBP')).not.toThrow();
  });

  it('survives a provider refresh: manual rate stays, provider row updates underneath', () => {
    const { services } = setup();
    services.rates.setManualRate('USD', 'EUR', '0.95');
    services.rates.putProviderRows([row('USD', 'EUR', '0.91')]);
    expect(services.rates.getRate('USD', 'EUR')?.rate).toEqual({ num: 95n, den: 100n });
    services.rates.clearManualRate('USD', 'EUR');
    expect(services.rates.getRate('USD', 'EUR')?.rate).toEqual({ num: 91n, den: 100n });
  });

  it('effective rate: identity, direct, inverse, pivot, missing', () => {
    const { services } = setup();
    services.rates.putProviderRows([row('EUR', 'USD', '1.1', 2 * H, 'provider', '2023-11-13'), row('EUR', 'GBP', '0.85', H, 'provider', '2023-11-14'), row('EUR', 'TRY', '35')]);
    expect(services.rates.getRate('USD', 'USD')).toMatchObject({ via: 'identity', rateDate: null, fetchedAt: null });
    expect(services.rates.getRate('EUR', 'USD')).toMatchObject({ via: 'direct', rateDate: '2023-11-13' });
    expect(services.rates.getRate('USD', 'EUR')).toMatchObject({ via: 'inverse', rate: { num: 10n, den: 11n } });
    const p = services.rates.getRate('USD', 'GBP')!;
    expect(p).toMatchObject({ via: 'pivot', pivot: 'EUR', manual: false, rateDate: '2023-11-13', fetchedAt: NOW - 2 * H });
    expect(convert(11000, 'USD', 'GBP', p.rate)).toBe(8500);
    expect(services.rates.getRate('USD', 'NGN')).toBeUndefined();
    expect(services.rates.getRate('NGN', 'USD')).toBeUndefined();
  });

  it('pivot lookups use manual legs and flag manual', () => {
    const { services } = setup();
    services.rates.putProviderRows([row('EUR', 'USD', '1.1'), row('EUR', 'GBP', '0.85')]);
    services.rates.setManualRate('EUR', 'GBP', '0.8');
    expect(services.rates.getRate('USD', 'GBP')).toMatchObject({ via: 'pivot', manual: true });
  });

  it('ignores a corrupt stored rate instead of crashing', () => {
    const { services, db } = setup();
    db.run("INSERT INTO exchange_rates (base,quote,rate,rate_date,fetched_at,source) VALUES ('USD','EUR','garbage','2023-01-01',1,'provider')");
    expect(services.rates.getRate('USD', 'EUR')).toBeUndefined();
  });
});

describe('getRatesStatus (ADR-012)', () => {
  const pair = [['USD', 'EUR']] as const;
  it('thresholds', () => {
    expect(RATES_FRESH_MS).toBe(24 * H);
    expect(RATES_OLD_MS).toBe(7 * 24 * H);
  });
  it('fresh below 24h, last_known at/after 24h, old after 7 days (boundaries)', () => {
    const at = (age: number) => getRatesStatus([row('USD', 'EUR', '0.9', age)], pair, NOW).status;
    expect(at(0)).toBe('fresh');
    expect(at(24 * H - 1)).toBe('fresh');
    expect(at(24 * H)).toBe('last_known');
    expect(at(7 * 24 * H)).toBe('last_known');
    expect(at(7 * 24 * H + 1)).toBe('old');
  });
  it('offline flag makes a fresh rate last_known but never hides old', () => {
    expect(getRatesStatus([row('USD', 'EUR', '0.9', H)], pair, NOW, { offline: true }).status).toBe('last_known');
    expect(getRatesStatus([row('USD', 'EUR', '0.9', 8 * 24 * H)], pair, NOW, { offline: true }).status).toBe('old');
  });
  it('manual if any manual rate is used', () => {
    const rows = [row('USD', 'EUR', '0.9', 0, 'manual'), row('USD', 'GBP', '0.8')];
    expect(getRatesStatus(rows, [['USD', 'EUR'], ['USD', 'GBP']], NOW).status).toBe('manual');
    expect(getRatesStatus(rows, [['USD', 'GBP']], NOW).status).toBe('fresh'); // manual row not used
    expect(getRatesStatus(rows, [['USD', 'GBP']], NOW).manualUsed).toBe(false);
  });
  it('none if any needed rate is missing, listing the missing pairs (precedence over manual/old)', () => {
    const rows = [row('USD', 'EUR', '0.9', 30 * 24 * H, 'manual')];
    const s = getRatesStatus(rows, [['USD', 'EUR'], ['NGN', 'EUR']], NOW);
    expect(s.status).toBe('none');
    expect(s.missing).toEqual([{ from: 'NGN', to: 'EUR' }]);
    expect(s.manualUsed).toBe(true);
  });
  it('reports the oldest rate date when sources are mixed, via pivot legs too', () => {
    const rows = [row('USD', 'EUR', '0.9', H, 'provider', '2023-11-14'), row('GBP', 'EUR', '1.17', 2 * H, 'provider', '2023-11-12'), row('USD', 'TRY', '33', 3 * H, 'provider', '2023-11-13')];
    const s = getRatesStatus(rows, [['USD', 'EUR'], ['GBP', 'EUR'], ['TRY', 'EUR']], NOW);
    expect(s.status).toBe('fresh');
    expect(s.oldestRateDate).toBe('2023-11-12');
    expect(s.oldestFetchedAt).toBe(NOW - 3 * H); // TRY->EUR resolved through USD (pivot), oldest leg
  });
  it('nothing to convert, or only identity pairs, is fresh with null dates', () => {
    expect(getRatesStatus([], [], NOW)).toEqual({ status: 'fresh', oldestRateDate: null, oldestFetchedAt: null, manualUsed: false, missing: [] });
    expect(getRatesStatus([], [['USD', 'USD']], NOW).status).toBe('fresh');
    expect(getRatesStatus([], [['USD', 'EUR']], NOW).status).toBe('none');
  });
  it('service.getStatus reads from the store', () => {
    const { services } = setup();
    services.rates.putProviderRows([row('USD', 'EUR', '0.9', 2 * 24 * H)]);
    expect(services.rates.getStatus([['USD', 'EUR']], NOW).status).toBe('last_known');
  });
});
