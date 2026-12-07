import type { RatesProvider } from '../contracts/rates';
import { RatesInvalidResponseError, RatesNetworkError } from './errors';
import { JsonNumberLexeme, parseJsonPreservingNumbers } from './rawJson';

/**
 * Frankfurter (ECB reference rates), endpoint GET /v2/rates?base=XXX&quotes=YYY,ZZZ.
 * Response: a JSON array of { date, base, quote, rate } where rate is a JSON number.
 * No API key. Coverage (checked on frankfurter.dev/currencies): EUR, USD, GBP, NGN and TRY are all listed.
 * A symbol the response omits is absent from the result; callers must treat it as "no rate" (ADR-012), never as zero.
 */
const DEFAULT_BASE_URL = 'https://api.frankfurter.dev';
const DEFAULT_TIMEOUT_MS = 8000;
const MAX_BODY_CHARS = 256 * 1024;
const CURRENCY_CODE = /^[A-Z]{3}$/;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
/** Plain decimal only: no sign, no exponent. Keeps the stored string exactly what the provider sent. */
const DECIMAL_STRING = /^(?:0|[1-9]\d*)(?:\.\d+)?$/;
const MAX_PLAUSIBLE_RATE = 1e12;

/** Minimal fetch shape so tests and React Native can supply their own implementation. */
export interface FetchResponseLike {
  readonly ok: boolean;
  readonly status: number;
  text(): Promise<string>;
}
export type FetchLike = (
  url: string,
  init: {
    method: 'GET';
    headers: Record<string, string>;
    credentials: 'omit';
    redirect: 'error';
    signal: AbortSignal;
  },
) => Promise<FetchResponseLike>;

export interface FrankfurterProviderOptions {
  fetchImpl?: FetchLike;
  /** Must be https. Only the origin is used; the path is fixed to /v2/rates. */
  baseUrl?: string;
  timeoutMs?: number;
}

export function createFrankfurterProvider(options: FrankfurterProviderOptions = {}): RatesProvider {
  const origin = new URL(options.baseUrl ?? DEFAULT_BASE_URL);
  if (origin.protocol !== 'https:') {
    throw new Error('Exchange-rate base URL must use https');
  }
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) {
    throw new RangeError('Exchange-rate timeout must be a positive number of milliseconds');
  }
  const fetchImpl: FetchLike = options.fetchImpl ?? ((url, init) => fetch(url, init));

  return {
    id: 'frankfurter',
    async fetchLatest(base, symbols) {
      if (!CURRENCY_CODE.test(base)) throw new RangeError('Invalid base currency code');
      const quotes = [...new Set(symbols)];
      if (quotes.length === 0 || quotes.some((code) => !CURRENCY_CODE.test(code))) {
        throw new RangeError('Invalid quote currency code');
      }

      const url = new URL('/v2/rates', origin.origin);
      url.searchParams.set('base', base);
      url.searchParams.set('quotes', quotes.join(','));

      const body = await requestBody(url.toString(), timeoutMs, fetchImpl);
      let payload: unknown;
      try {
        payload = parseJsonPreservingNumbers(body);
      } catch {
        throw new RatesInvalidResponseError();
      }
      return parseLatestRates(payload, base, new Set(quotes));
    },
  };
}

/** One request with one timeout covering both the response and the body read. */
async function requestBody(url: string, timeoutMs: number, fetchImpl: FetchLike): Promise<string> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetchImpl(url, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      credentials: 'omit',
      redirect: 'error',
      signal: controller.signal,
    });
    if (!response.ok) {
      throw new RatesNetworkError(`Exchange-rate service responded with status ${response.status}`);
    }
    const text = await response.text();
    if (text.length > MAX_BODY_CHARS) throw new RatesInvalidResponseError();
    return text;
  } catch (error) {
    if (error instanceof RatesNetworkError || error instanceof RatesInvalidResponseError) throw error;
    // Timeouts (abort), DNS/TLS failures and transport errors all end here. The original error is dropped on purpose.
    throw new RatesNetworkError();
  } finally {
    clearTimeout(timer);
  }
}

function parseLatestRates(
  payload: unknown,
  base: string,
  requested: ReadonlySet<string>,
): { rates: Record<string, string>; rateDate: string } {
  if (!Array.isArray(payload) || payload.length === 0) throw new RatesInvalidResponseError();

  const rates: Record<string, string> = {};
  let rateDate: string | null = null;
  for (const entry of payload) {
    if (!isRecord(entry) || entry.base !== base) throw new RatesInvalidResponseError();
    if (typeof entry.quote !== 'string') throw new RatesInvalidResponseError();
    // Quotes the caller did not ask for are dropped, never returned.
    if (!requested.has(entry.quote)) continue;
    if (Object.prototype.hasOwnProperty.call(rates, entry.quote)) throw new RatesInvalidResponseError();

    const date = entry.date;
    if (typeof date !== 'string' || !isValidIsoDate(date)) throw new RatesInvalidResponseError();
    if (rateDate !== null && rateDate !== date) throw new RatesInvalidResponseError();
    rateDate = date;

    rates[entry.quote] = toRateString(entry.rate);
  }

  // A missing symbol is simply absent from `rates`. If nothing requested came back, the response did not answer the request.
  if (rateDate === null) throw new RatesInvalidResponseError();
  return { rates, rateDate };
}

function toRateString(value: unknown): string {
  let lexeme: string | null = null;
  if (value instanceof JsonNumberLexeme) lexeme = value.lexeme;
  else if (typeof value === 'string') lexeme = value;
  if (lexeme === null || !DECIMAL_STRING.test(lexeme)) throw new RatesInvalidResponseError();

  const numeric = Number(lexeme);
  if (!(numeric > 0 && numeric <= MAX_PLAUSIBLE_RATE)) throw new RatesInvalidResponseError();
  return lexeme;
}

function isValidIsoDate(value: string): boolean {
  if (!ISO_DATE.test(value)) return false;
  const time = Date.parse(`${value}T00:00:00Z`);
  return !Number.isNaN(time) && new Date(time).toISOString().slice(0, 10) === value;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value) && !(value instanceof JsonNumberLexeme);
}
