/**
 * Cloudflare Workers entry: wires the Hono app to D1 and Better Auth. Everything sync-related lives in
 * ./core; this file and ./adapters/d1Store.ts are the only Workers-specific parts.
 */
import type { ExecutionContext, ScheduledController } from '@cloudflare/workers-types';
import { createApp } from './app';
import { createAuth, type AuthEnv } from './auth';
import { D1SyncStore } from './adapters/d1Store';
import { SyncEngine } from './core/syncEngine';

export type Env = AuthEnv;

const app = createApp<Env>({
  storeFor: (env) => new D1SyncStore(env.DB),
  authHandler: (req, env) => createAuth(env).handler(req),
  resolveUserId: async (headers, env) => {
    const session = await createAuth(env).api.getSession({ headers });
    return session?.user.id ?? null;
  },
});

export default {
  fetch: (req: Request, env: Env, ctx: ExecutionContext) => app.fetch(req, env, ctx),
  /** Cron (wrangler.toml [triggers]): retention purge for idempotency keys, conflict log, notices. */
  async scheduled(_controller: ScheduledController, env: Env, ctx: ExecutionContext) {
    ctx.waitUntil(new SyncEngine(new D1SyncStore(env.DB)).purge());
  },
};
