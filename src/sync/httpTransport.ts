import type {
  HandshakeResponse, PullRequest, PullResponse, PushRequest, PushResponse, SyncTransport,
} from '../contracts/sync';
import { SyncTransportError } from './errors';

export interface HttpSyncTransportOptions {
  /** e.g. https://sync.example.com (no path/query/credentials). */
  baseUrl: string;
  /** Returns the session token, or null when signed out. Called per attempt; the token is never logged or put in a URL. */
  getToken: () => Promise<string | null>;
  /** Sent as X-Device-Id (the server requires it for pull). */
  deviceId: string;
  /** Dev builds only: allow http:// for localhost, 127.0.0.1 and [::1]. Never allows other plain-http hosts. */
  allowInsecureLocalhost?: boolean;
  timeoutMs?: number;
  /** Total attempts per request including the first. */
  maxAttempts?: number;
  baseDelayMs?: number;
  maxDelayMs?: number;
  /** A 429 asking to wait longer than this fails immediately (caller's scheduler backs off) instead of blocking. */
  maxRetryAfterMs?: number;
  fetch?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
  random?: () => number;
  now?: () => number;
}

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);

export function validateBaseUrl(raw: string, allowInsecureLocalhost: boolean): string {
  let u: URL;
  try { u = new URL(raw); } catch { throw new Error('Invalid sync base URL'); }
  if (u.username || u.password || u.search || u.hash) throw new Error('Invalid sync base URL');
  const secure = u.protocol === 'https:';
  const localDev = u.protocol === 'http:' && allowInsecureLocalhost && LOCAL_HOSTS.has(u.hostname);
  if (!secure && !localDev) throw new Error('Sync base URL must use https');
  return u.origin + u.pathname.replace(/\/+$/, '');
}

export class HttpSyncTransport implements SyncTransport {
  private readonly base: string;
  private readonly o: Required<Omit<HttpSyncTransportOptions, 'baseUrl' | 'allowInsecureLocalhost'>>;

  constructor(opts: HttpSyncTransportOptions) {
    this.base = validateBaseUrl(opts.baseUrl, opts.allowInsecureLocalhost === true);
    this.o = {
      getToken: opts.getToken,
      deviceId: opts.deviceId,
      timeoutMs: opts.timeoutMs ?? 15_000,
      maxAttempts: opts.maxAttempts ?? 4,
      baseDelayMs: opts.baseDelayMs ?? 500,
      maxDelayMs: opts.maxDelayMs ?? 20_000,
      maxRetryAfterMs: opts.maxRetryAfterMs ?? 60_000,
      fetch: opts.fetch ?? ((...a) => fetch(...a)),
      sleep: opts.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms))),
      random: opts.random ?? Math.random,
      now: opts.now ?? Date.now,
    };
  }

  async handshake(): Promise<HandshakeResponse> {
    const r = await this.post('/v1/sync/handshake', {});
    if (!isObj(r) || typeof r.serverTime !== 'number' || !Number.isFinite(r.serverTime)) throw new SyncTransportError('protocol');
    return { serverTime: r.serverTime, ...(typeof r.applyClockOffset === 'boolean' ? { applyClockOffset: r.applyClockOffset } : {}) };
  }

  async push(req: PushRequest): Promise<PushResponse> {
    const r = await this.post('/v1/sync/push', req);
    if (!isObj(r) || !Array.isArray(r.results)) throw new SyncTransportError('protocol');
    return r as unknown as PushResponse;
  }

  async pull(req: PullRequest): Promise<PullResponse> {
    const r = await this.post('/v1/sync/pull', req);
    if (!isObj(r) || !Array.isArray(r.changes) || typeof r.nextCursor !== 'string' || typeof r.hasMore !== 'boolean') {
      throw new SyncTransportError('protocol');
    }
    return { ...(r as unknown as PullResponse), notices: Array.isArray(r.notices) ? (r.notices as PullResponse['notices']) : [] };
  }

  private backoff(attempt: number): number {
    const cap = Math.min(this.o.maxDelayMs, this.o.baseDelayMs * 2 ** (attempt - 1));
    return Math.round(cap / 2 + (this.o.random() * cap) / 2); // equal jitter
  }

  private async post(path: string, body: unknown): Promise<unknown> {
    const payload = JSON.stringify(body);
    let last: SyncTransportError = new SyncTransportError('network');
    for (let attempt = 1; attempt <= this.o.maxAttempts; attempt++) {
      try {
        return await this.once(path, payload);
      } catch (e) {
        if (!(e instanceof SyncTransportError)) throw new SyncTransportError('network');
        last = e;
        if (!e.retryable || attempt === this.o.maxAttempts) throw e;
        if (e.kind === 'rate_limited') {
          const wait = e.retryAfterMs ?? this.backoff(attempt);
          if (wait > this.o.maxRetryAfterMs) throw e;
          await this.o.sleep(wait);
        } else {
          await this.o.sleep(this.backoff(attempt));
        }
      }
    }
    throw last;
  }

  private async once(path: string, payload: string): Promise<unknown> {
    const token = await this.o.getToken();
    if (!token) throw new SyncTransportError('auth');
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), this.o.timeoutMs);
    let res: Response;
    try {
      res = await this.o.fetch(this.base + path, {
        method: 'POST',
        headers: {
          authorization: `Bearer ${token}`,
          'content-type': 'application/json',
          accept: 'application/json',
          'x-device-id': this.o.deviceId,
        },
        body: payload,
        signal: ctl.signal,
        redirect: 'error', // never forward the bearer token to another location
        cache: 'no-store',
      });
    } catch {
      throw new SyncTransportError(ctl.signal.aborted ? 'timeout' : 'network');
    } finally {
      clearTimeout(timer);
    }
    const s = res.status;
    if (s >= 200 && s < 300) {
      try { return await res.json(); } catch { throw new SyncTransportError('protocol', s); }
    }
    if (s === 401 || s === 403) throw new SyncTransportError('auth', s);
    if (s === 429) throw new SyncTransportError('rate_limited', s, parseRetryAfter(res.headers.get('retry-after'), this.o.now()));
    if (s >= 500) throw new SyncTransportError('server', s);
    throw new SyncTransportError('client', s);
  }
}

function isObj(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/** Retry-After: delta-seconds or HTTP-date. Returns ms, or null if absent/unparseable. */
export function parseRetryAfter(h: string | null, now: number): number | null {
  if (!h) return null;
  const t = h.trim();
  if (/^\d{1,7}$/.test(t)) return Number(t) * 1000;
  const d = Date.parse(t);
  return Number.isNaN(d) ? null : Math.max(0, d - now);
}
