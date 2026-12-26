/**
 * HTTP adapter (Hono). Thin: parses requests, resolves the authenticated user, calls the framework-free
 * SyncEngine, maps errors to non-leaky responses. Dependencies are injected so tests run without Workers,
 * D1 or Better Auth (see worker.ts for the production wiring).
 *
 * Routes:
 *   ALL  /api/auth/*        Better Auth (emailed code sign-in, sessions, passkeys)
 *   POST /v1/sync/handshake -> HandshakeResponse   (optional header X-Device-Id registers the device)
 *   POST /v1/sync/push      -> PushResponse        (body: PushRequest)
 *   POST /v1/sync/pull      -> PullResponse        (body: PullRequest; header X-Device-Id REQUIRED for notices)
 */
import { Hono, type Context } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { HTTPException } from 'hono/http-exception';
import { SyncEngine, RequestError } from './core/syncEngine';
import type { SyncStore } from './core/types';
import { LIMITS } from './core/validators';

export interface AppDeps<E> {
  /** Resolves the session from request headers to a user id. Null = not signed in. Never reads the body. */
  resolveUserId(headers: Headers, env: E): Promise<string | null>;
  /** Better Auth's fetch handler for /api/auth/*. */
  authHandler(req: Request, env: E, waitUntil: (task: Promise<unknown>) => void): Promise<Response>;
  storeFor(env: E): SyncStore;
  now?: () => number;
  /** Error sink; receives the error object only, never request bodies or tokens. */
  logError?: (e: unknown) => void;
}

type Vars = { userId: string };
const DEVICE_HEADER = 'x-device-id';

export function createApp<E extends object>(deps: AppDeps<E>) {
  const app = new Hono<{ Bindings: E; Variables: Vars }>();
  const log = deps.logError ?? ((e: unknown) => console.error('sync: internal error', e instanceof Error ? e.name : 'unknown'));

  app.on(['GET', 'POST'], '/api/auth/*', (c) => deps.authHandler(c.req.raw, c.env, (task) => {
    try {
      c.executionCtx.waitUntil(task);
    } catch {
      void task; // no execution context outside Workers
    }
  }));

  app.use('/v1/*', async (c, next) => {
    c.header('Cache-Control', 'no-store');
    await next();
  });
  app.use('/v1/*', bodyLimit({
    maxSize: LIMITS.maxBodyBytes,
    onError: (c) => c.json({ error: 'payload too large' }, 413),
  }));
  app.use('/v1/*', async (c, next) => {
    let userId: string | null = null;
    try {
      userId = await deps.resolveUserId(c.req.raw.headers, c.env);
    } catch (e) {
      log(e); // auth backend failure: fail closed
    }
    if (!userId) return c.json({ error: 'unauthorized' }, 401);
    c.set('userId', userId);
    await next();
  });

  const engine = (c: Context<{ Bindings: E; Variables: Vars }>) =>
    new SyncEngine(deps.storeFor(c.env), { now: deps.now });

  const readJson = async (c: Context): Promise<unknown> => {
    const type = c.req.header('content-type') ?? '';
    if (!type.toLowerCase().startsWith('application/json')) throw new RequestError(400, 'expected application/json');
    try {
      return await c.req.json();
    } catch (e) {
      if (e instanceof HTTPException) throw e; // body limit
      throw new RequestError(400, 'invalid JSON');
    }
  };

  app.post('/v1/sync/handshake', async (c) =>
    c.json(await engine(c).handshake(c.get('userId'), c.req.header(DEVICE_HEADER) ?? null)));

  app.post('/v1/sync/push', async (c) => c.json(await engine(c).push(c.get('userId'), await readJson(c))));

  app.post('/v1/sync/pull', async (c) =>
    c.json(await engine(c).pull(c.get('userId'), c.req.header(DEVICE_HEADER) ?? null, await readJson(c))));

  app.notFound((c) => c.json({ error: 'not found' }, 404));

  app.onError((e, c) => {
    if (e instanceof RequestError) return c.json({ error: e.message }, e.status);
    if (e instanceof HTTPException && e.status === 413) return c.json({ error: 'payload too large' }, 413);
    log(e);
    return c.json({ error: 'internal error' }, 500);
  });

  return app;
}
