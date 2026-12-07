/**
 * HTTP adapter tests: authentication boundary, user scoping from the session only, body limits,
 * malformed payloads and non-leaky errors. Better Auth is replaced by a token->user map here; the real
 * resolver (worker.ts) is not exercised by jest (Better Auth is ESM-only and needs a D1 binding).
 */
import { describe, it, expect } from '@jest/globals';
import { createApp } from './app';
import type { SyncStore } from './core/types';
import { DEV_A, DEV_B, T0, TX1, USER_A, USER_B, change, setup } from './testing/fixtures';

const TOKENS: Record<string, string> = { 'token-a': USER_A, 'token-b': USER_B };

function makeApp(store?: SyncStore) {
  const ctx = setup();
  const errors: unknown[] = [];
  const app = createApp<{ tag: string }>({
    storeFor: () => store ?? ctx.store,
    now: () => ctx.clock.now,
    authHandler: async () => new Response('auth', { status: 200 }),
    resolveUserId: async (headers) => {
      const h = headers.get('authorization') ?? '';
      return h.startsWith('Bearer ') ? TOKENS[h.slice(7)] ?? null : null;
    },
    logError: (e) => errors.push(e),
  });
  const call = (path: string, body: unknown, token?: string, extra: Record<string, string> = {}) =>
    app.request(path, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}), ...extra },
      body: typeof body === 'string' ? body : JSON.stringify(body),
    }, { tag: 'env' });
  return { ctx, app, call, errors };
}

describe('auth boundary', () => {
  it('rejects requests without a valid session', async () => {
    const { call } = makeApp();
    for (const path of ['/v1/sync/handshake', '/v1/sync/push', '/v1/sync/pull']) {
      expect((await call(path, {})).status).toBe(401);
      expect((await call(path, {}, 'forged')).status).toBe(401);
    }
  });

  it('handshake returns server time and mounts Better Auth under /api/auth', async () => {
    const { call, app } = makeApp();
    const res = await call('/v1/sync/handshake', {}, 'token-a', { 'x-device-id': DEV_A });
    expect(await res.json()).toEqual({ serverTime: T0 });
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect((await app.request('/api/auth/get-session', {}, { tag: 'env' })).status).toBe(200);
  });

  it('scopes push and pull to the session user, ignoring any user id in the body', async () => {
    const { call } = makeApp();
    const pushA = await call('/v1/sync/push', { deviceId: DEV_A, userId: USER_B, changes: [change(TX1, 0, T0)] }, 'token-a');
    expect(pushA.status).toBe(200);
    const pullB = await call('/v1/sync/pull', { cursor: null, limit: 50, userId: USER_A }, 'token-b', { 'x-device-id': DEV_B });
    expect((await pullB.json()).changes).toEqual([]);
    const pullA = await call('/v1/sync/pull', { cursor: null, limit: 50 }, 'token-a', { 'x-device-id': DEV_A });
    expect((await pullA.json()).changes).toHaveLength(1);
  });
});

describe('payload limits and malformed input', () => {
  it('rejects oversized bodies with 413 before parsing', async () => {
    const { call } = makeApp();
    const huge = JSON.stringify({ deviceId: DEV_A, changes: [], pad: 'x'.repeat(1_100_000) });
    const res = await call('/v1/sync/push', huge, 'token-a');
    expect(res.status).toBe(413);
    expect(await res.json()).toEqual({ error: 'payload too large' });
  });

  it('rejects more than 200 changes with 413', async () => {
    const { call } = makeApp();
    const res = await call('/v1/sync/push', { deviceId: DEV_A, changes: Array.from({ length: 201 }, () => change(TX1, 0, T0)) }, 'token-a');
    expect(res.status).toBe(413);
  });

  it('rejects invalid JSON, wrong content type and bad envelopes with 400', async () => {
    const { call, app } = makeApp();
    expect((await call('/v1/sync/push', '{not json', 'token-a')).status).toBe(400);
    expect((await call('/v1/sync/push', { deviceId: DEV_A }, 'token-a')).status).toBe(400);
    expect((await call('/v1/sync/pull', { cursor: null, limit: 5 }, 'token-a')).status).toBe(400); // no device header
    const form = await app.request('/v1/sync/push', {
      method: 'POST', headers: { authorization: 'Bearer token-a', 'content-type': 'text/plain' }, body: '{}',
    }, { tag: 'env' });
    expect(form.status).toBe(400);
  });

  it('returns a generic message for internal errors and logs only server-side', async () => {
    const broken = { getIdempotency: async () => { throw new Error('SQLITE_IOERR at /var/db secret-path'); } } as unknown as SyncStore;
    const { call, errors } = makeApp({ ...broken, touchDevice: async () => undefined } as SyncStore);
    const res = await call('/v1/sync/push', { deviceId: DEV_A, changes: [change(TX1, 0, T0)] }, 'token-a');
    expect(res.status).toBe(500);
    const text = await res.text();
    expect(text).toBe(JSON.stringify({ error: 'internal error' }));
    expect(text).not.toMatch(/SQLITE|secret/);
    expect(errors).toHaveLength(1);
  });

  it('fails closed when the session backend throws', async () => {
    const ctx = setup();
    const app = createApp<object>({
      storeFor: () => ctx.store,
      authHandler: async () => new Response(null, { status: 500 }),
      resolveUserId: async () => { throw new Error('auth db down'); },
      logError: () => undefined,
    });
    const res = await app.request('/v1/sync/handshake', { method: 'POST', headers: { authorization: 'Bearer token-a' } }, {});
    expect(res.status).toBe(401);
  });

  it('returns JSON 404 for unknown routes', async () => {
    const { call } = makeApp();
    expect((await call('/v1/sync/admin', {}, 'token-a')).status).toBe(404);
  });
});
