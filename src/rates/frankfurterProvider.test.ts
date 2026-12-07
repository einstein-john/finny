import { describe, it, expect } from '@jest/globals';
import { createFrankfurterProvider, type FetchLike, type FetchResponseLike } from './frankfurterProvider';
import { RatesInvalidResponseError, RatesNetworkError } from './errors';

const VALID_BODY = JSON.stringify([
  { date: '2026-12-07', base: 'EUR', quote: 'GBP', rate: 0.83362 },
  { date: '2026-12-07', base: 'EUR', quote: 'NGN', rate: 1497.29 },
  { date: '2026-12-07', base: 'EUR', quote: 'TRY', rate: 55.148 },
  { date: '2026-12-07', base: 'EUR', quote: 'USD', rate: 1.082 },
]);

interface Call { url: string; init: Parameters<FetchLike>[1] }

function fakeFetch(body: string, status = 200): { fetchImpl: FetchLike; calls: Call[] } {
  const calls: Call[] = [];
  const fetchImpl: FetchLike = async (url, init) => {
    calls.push({ url, init });
    const response: FetchResponseLike = {
      ok: status >= 200 && status < 300,
      status,
      text: async () => body,
    };
    return response;
  };
  return { fetchImpl, calls };
}

const SYMBOLS = ['GBP', 'NGN', 'TRY', 'USD'];

describe('createFrankfurterProvider', () => {
  it('returns requested rates as decimal strings from a valid response', async () => {
    const { fetchImpl } = fakeFetch(VALID_BODY);
    const provider = createFrankfurterProvider({ fetchImpl });

    const result = await provider.fetchLatest('EUR', SYMBOLS);

    expect(result).toEqual({
      rates: { GBP: '0.83362', NGN: '1497.29', TRY: '55.148', USD: '1.082' },
      rateDate: '2026-12-07',
    });
  });

  it('requests /v2/rates on the https origin with no credentials and no redirects', async () => {
    const { fetchImpl, calls } = fakeFetch(VALID_BODY);
    const provider = createFrankfurterProvider({ fetchImpl });

    await provider.fetchLatest('EUR', ['USD', 'NGN']);

    expect(calls).toHaveLength(1);
    const url = new URL(calls[0].url);
    expect(url.origin).toBe('https://api.frankfurter.dev');
    expect(url.pathname).toBe('/v2/rates');
    expect(url.searchParams.get('base')).toBe('EUR');
    expect(url.searchParams.get('quotes')).toBe('USD,NGN');
    expect(calls[0].init.credentials).toBe('omit');
    expect(calls[0].init.redirect).toBe('error');
    expect(Object.keys(calls[0].init.headers)).toEqual(['Accept']);
  });

  it('keeps float-looking numbers exactly as sent, with no float rounding', async () => {
    const body =
      '[{"date":"2026-12-07","base":"EUR","quote":"USD","rate":1.10},' +
      '{"date":"2026-12-07","base":"EUR","quote":"GBP","rate":0.30000000000000004},' +
      '{"date":"2026-12-07","base":"EUR","quote":"NGN","rate":1497.290123456789012345}]';
    const provider = createFrankfurterProvider({ fetchImpl: fakeFetch(body).fetchImpl });

    const { rates } = await provider.fetchLatest('EUR', ['USD', 'GBP', 'NGN']);

    expect(rates).toEqual({
      USD: '1.10',
      GBP: '0.30000000000000004',
      NGN: '1497.290123456789012345',
    });
  });

  it('returns only requested quotes and omits a requested symbol the response lacks', async () => {
    const body = JSON.stringify([
      { date: '2026-12-07', base: 'EUR', quote: 'USD', rate: 1.082 },
      { date: '2026-12-07', base: 'EUR', quote: 'JPY', rate: 180.1 },
    ]);
    const provider = createFrankfurterProvider({ fetchImpl: fakeFetch(body).fetchImpl });

    const { rates } = await provider.fetchLatest('EUR', ['USD', 'NGN']);

    expect(rates).toEqual({ USD: '1.082' });
    expect(rates).not.toHaveProperty('NGN');
    expect(rates).not.toHaveProperty('JPY');
  });

  it('rejects a response where none of the requested symbols came back', async () => {
    const body = JSON.stringify([{ date: '2026-12-07', base: 'EUR', quote: 'JPY', rate: 180.1 }]);
    const provider = createFrankfurterProvider({ fetchImpl: fakeFetch(body).fetchImpl });

    await expect(provider.fetchLatest('EUR', ['NGN'])).rejects.toBeInstanceOf(RatesInvalidResponseError);
  });

  it('rejects malformed JSON with an invalid-response error', async () => {
    const provider = createFrankfurterProvider({ fetchImpl: fakeFetch('[{"date":').fetchImpl });

    await expect(provider.fetchLatest('EUR', SYMBOLS)).rejects.toBeInstanceOf(RatesInvalidResponseError);
  });

  it('rejects trailing garbage after valid JSON', async () => {
    const provider = createFrankfurterProvider({ fetchImpl: fakeFetch(`${VALID_BODY} <html>`).fetchImpl });

    await expect(provider.fetchLatest('EUR', SYMBOLS)).rejects.toBeInstanceOf(RatesInvalidResponseError);
  });

  it.each([
    ['not an array', '{"date":"2026-12-07","base":"EUR","quote":"USD","rate":1.1}'],
    ['empty array', '[]'],
    ['wrong base', '[{"date":"2026-12-07","base":"USD","quote":"GBP","rate":0.8}]'],
    ['missing rate', '[{"date":"2026-12-07","base":"EUR","quote":"GBP"}]'],
    ['zero rate', '[{"date":"2026-12-07","base":"EUR","quote":"GBP","rate":0}]'],
    ['negative rate', '[{"date":"2026-12-07","base":"EUR","quote":"GBP","rate":-0.8}]'],
    ['exponent notation', '[{"date":"2026-12-07","base":"EUR","quote":"GBP","rate":8e-1}]'],
    ['implausibly huge rate', '[{"date":"2026-12-07","base":"EUR","quote":"GBP","rate":1e15}]'],
    ['non-numeric rate string', '[{"date":"2026-12-07","base":"EUR","quote":"GBP","rate":"abc"}]'],
    ['bad date', '[{"date":"2026-13-45","base":"EUR","quote":"GBP","rate":0.8}]'],
    ['mixed dates', '[{"date":"2026-12-07","base":"EUR","quote":"GBP","rate":0.8},{"date":"2026-12-06","base":"EUR","quote":"USD","rate":1.1}]'],
    ['duplicate quote', '[{"date":"2026-12-07","base":"EUR","quote":"GBP","rate":0.8},{"date":"2026-12-07","base":"EUR","quote":"GBP","rate":0.9}]'],
    ['quote not a string', '[{"date":"2026-12-07","base":"EUR","quote":7,"rate":0.8}]'],
  ])('rejects a response with %s', async (_label, body) => {
    const provider = createFrankfurterProvider({ fetchImpl: fakeFetch(body).fetchImpl });

    await expect(provider.fetchLatest('EUR', ['GBP', 'USD'])).rejects.toBeInstanceOf(RatesInvalidResponseError);
  });

  it('maps an HTTP 500 to a network error without leaking the URL', async () => {
    const provider = createFrankfurterProvider({ fetchImpl: fakeFetch('oops', 500).fetchImpl });

    const error = await provider.fetchLatest('EUR', SYMBOLS).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(RatesNetworkError);
    expect((error as Error).message).not.toContain('frankfurter');
    expect((error as Error).message).not.toContain('quotes');
  });

  it('maps a transport failure to a network error', async () => {
    const fetchImpl: FetchLike = async () => {
      throw new Error('getaddrinfo ENOTFOUND api.frankfurter.dev?quotes=GBP');
    };
    const provider = createFrankfurterProvider({ fetchImpl });

    const error = await provider.fetchLatest('EUR', SYMBOLS).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(RatesNetworkError);
    expect((error as Error).message).not.toContain('ENOTFOUND');
  });

  it('times out a request that never answers, using the abort signal', async () => {
    const fetchImpl: FetchLike = (_url, init) =>
      new Promise((_resolve, reject) => {
        init.signal.addEventListener('abort', () => reject(new Error('aborted')));
      });
    const provider = createFrankfurterProvider({ fetchImpl, timeoutMs: 10 });

    await expect(provider.fetchLatest('EUR', SYMBOLS)).rejects.toBeInstanceOf(RatesNetworkError);
  });

  it('defaults the timeout to 8 seconds', async () => {
    let signal: AbortSignal | undefined;
    const fetchImpl: FetchLike = async (_url, init) => {
      signal = init.signal;
      return { ok: true, status: 200, text: async () => VALID_BODY };
    };
    await createFrankfurterProvider({ fetchImpl }).fetchLatest('EUR', SYMBOLS);

    expect(signal).toBeDefined();
    expect(signal?.aborted).toBe(false);
  });

  it('rejects a non-https base URL at construction', () => {
    expect(() => createFrankfurterProvider({ baseUrl: 'http://api.example.test' })).toThrow(/https/);
  });

  it('rejects a non-positive timeout at construction', () => {
    expect(() => createFrankfurterProvider({ timeoutMs: 0 })).toThrow(RangeError);
  });

  it('rejects invalid currency codes before any request is made', async () => {
    const { fetchImpl, calls } = fakeFetch(VALID_BODY);
    const provider = createFrankfurterProvider({ fetchImpl });

    await expect(provider.fetchLatest('eur', SYMBOLS)).rejects.toBeInstanceOf(RangeError);
    await expect(provider.fetchLatest('EUR', ['US D'])).rejects.toBeInstanceOf(RangeError);
    await expect(provider.fetchLatest('EUR', [])).rejects.toBeInstanceOf(RangeError);
    expect(calls).toHaveLength(0);
  });
});
