import { describe, it, expect } from '@jest/globals';
import { HttpSyncTransport, validateBaseUrl, parseRetryAfter } from './httpTransport';
import { SyncTransportError } from './errors';

type Call = { url: string; init: RequestInit };
function mk(responses: Array<Response | Error>, extra: object = {}) {
  const calls: Call[] = []; const sleeps: number[] = [];
  const f = (async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    const r = responses.shift()!;
    if (r instanceof Error) throw r;
    return r;
  }) as unknown as typeof fetch;
  const t = new HttpSyncTransport({
    baseUrl: 'https://sync.example.com/', getToken: async () => 'SECRET-TOKEN', deviceId: 'device-abcd1234',
    fetch: f, sleep: async (ms) => { sleeps.push(ms); }, random: () => 0.5, ...extra,
  });
  return { t, calls, sleeps };
}
const json = (b: unknown, status = 200, h: Record<string, string> = {}) => new Response(JSON.stringify(b), { status, headers: h });
const HS = { serverTime: 5 };

describe('HttpSyncTransport', () => {
  it('sends bearer + X-Device-Id on handshake, push and pull to the right routes', async () => {
    const { t, calls } = mk([json(HS), json({ results: [] }), json({ changes: [], nextCursor: '0', hasMore: false, notices: [] })]);
    await t.handshake(); await t.push({ deviceId: 'device-abcd1234', changes: [] }); await t.pull({ cursor: null, limit: 5 });
    expect(calls.map((c) => c.url)).toEqual(['https://sync.example.com/v1/sync/handshake', 'https://sync.example.com/v1/sync/push', 'https://sync.example.com/v1/sync/pull']);
    for (const c of calls) {
      const h = c.init.headers as Record<string, string>;
      expect(h['x-device-id']).toBe('device-abcd1234');
      expect(h.authorization).toBe('Bearer SECRET-TOKEN');
      expect(c.url).not.toContain('SECRET');
    }
  });
  it('retries network and 5xx with backoff, then succeeds', async () => {
    const { t, calls, sleeps } = mk([new Error('x'), json({}, 503), json(HS)]);
    await expect(t.handshake()).resolves.toEqual(HS);
    expect(calls).toHaveLength(3);
    expect(sleeps).toHaveLength(2);
    expect(sleeps[1]).toBeGreaterThan(sleeps[0]);
  });
  it('gives up after maxAttempts with a generic error (no token/url)', async () => {
    const { t, calls } = mk([json({}, 500), json({}, 500), json({}, 500), json({}, 500)]);
    const e = await t.handshake().catch((x: unknown) => x) as SyncTransportError;
    expect(calls).toHaveLength(4);
    expect(e.kind).toBe('server');
    expect(e.message).not.toMatch(/SECRET|example\.com/);
  });
  it('never retries 4xx (400, 401, 404)', async () => {
    for (const s of [400, 401, 404]) {
      const { t, calls } = mk([json({ error: 'secret detail' }, s), json(HS)]);
      const e = await t.handshake().catch((x: unknown) => x) as SyncTransportError;
      expect(calls).toHaveLength(1);
      expect(e.kind).toBe(s === 401 ? 'auth' : 'client');
      expect(e.message).not.toContain('secret detail');
    }
  });
  it('429 honours Retry-After; too long fails fast', async () => {
    const a = mk([json({}, 429, { 'retry-after': '7' }), json(HS)]);
    await a.t.handshake();
    expect(a.sleeps).toEqual([7000]);
    const b = mk([json({}, 429, { 'retry-after': '3600' }), json(HS)]);
    const e = await b.t.handshake().catch((x: unknown) => x) as SyncTransportError;
    expect(e.kind).toBe('rate_limited');
    expect(e.retryAfterMs).toBe(3_600_000);
    expect(b.calls).toHaveLength(1);
  });
  it('times out hung requests', async () => {
    const f = ((_u: string, init: RequestInit) => new Promise((_r, rej) => init.signal!.addEventListener('abort', () => rej(new Error('abort'))))) as unknown as typeof fetch;
    const t = new HttpSyncTransport({ baseUrl: 'https://x.example.com', getToken: async () => 't', deviceId: 'device-abcd1234', fetch: f, timeoutMs: 10, maxAttempts: 1 });
    const e = await t.handshake().catch((x: unknown) => x) as SyncTransportError;
    expect(e.kind).toBe('timeout');
  });
  it('no token -> auth error without a request', async () => {
    const { t, calls } = mk([], { getToken: async () => null });
    await expect(t.handshake()).rejects.toMatchObject({ kind: 'auth' });
    expect(calls).toHaveLength(0);
  });
  it('rejects malformed responses', async () => {
    const { t } = mk([json({ nope: 1 })]);
    await expect(t.handshake()).rejects.toMatchObject({ kind: 'protocol' });
  });
  it('https only, except localhost in dev', () => {
    expect(() => validateBaseUrl('http://sync.example.com', true)).toThrow();
    expect(() => validateBaseUrl('http://localhost:8787', false)).toThrow();
    expect(validateBaseUrl('http://localhost:8787', true)).toBe('http://localhost:8787');
    expect(() => validateBaseUrl('http://localhost.evil.com', true)).toThrow();
    expect(() => validateBaseUrl('https://u:p@x.com', false)).toThrow();
    expect(() => validateBaseUrl('https://x.com/?t=1', false)).toThrow();
  });
  it('parseRetryAfter', () => {
    expect(parseRetryAfter('2', 0)).toBe(2000);
    expect(parseRetryAfter(new Date(10_000).toUTCString(), 4_000)).toBe(6000);
    expect(parseRetryAfter('junk', 0)).toBeNull();
  });
});
