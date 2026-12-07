/**
 * Better Auth configuration (accounts + sessions). Docs checked 2026-12 at better-auth.com:
 * - D1: the D1 binding is passed directly as `database` (Better Auth's built-in Kysely adapter ships a D1
 *   dialect; confirmed in @better-auth/kysely-adapter 1.7.29). The CLI cannot reach D1, so the auth tables are
 *   generated to SQL and applied as a D1 migration (see docs/server.md).
 * - Workers: Better Auth needs node:crypto/AsyncLocalStorage -> `nodejs_compat` in wrangler.toml. Bindings are
 *   per request, so the auth instance is created per request from `env` (no cross-request I/O objects).
 * - Client IP: Workers send `cf-connecting-ip`, not X-Forwarded-For (used by Better Auth's rate limiter).
 * - Bearer plugin: the Expo client sends `Authorization: Bearer <token>` (token from the `set-auth-token`
 *   response header). requireSignature: only the signed token form is accepted.
 * - Expo plugin: lets the native app's scheme pass origin checks (trustedOrigins `finny://`).
 * - Passkey plugin (@better-auth/passkey): registration requires an existing session (plugin default).
 *
 * OPEN DECISIONS (not invented here; see docs/server.md):
 * - TODO(account-creation/recovery): no sign-up or recovery method is enabled. Passkey registration needs a
 *   session, so the product must choose how the FIRST session is created and how a user who lost every
 *   passkey recovers (e.g. Better Auth emailOTP / magicLink / emailAndPassword plugins, all need an email
 *   sender). Until decided, only existing sessions and passkey sign-in work.
 * - UNVERIFIED: passkey sign-in from a native Expo build (needs associated domains / Digital Asset Links and
 *   a WebAuthn-capable native module). Only the server side is configured here.
 */
import { betterAuth, type BetterAuthOptions } from 'better-auth';
import { bearer } from 'better-auth/plugins';
import { expo } from '@better-auth/expo';
import { passkey } from '@better-auth/passkey';
import type { D1Database } from '@cloudflare/workers-types';
import { assertConfigured } from './config';

export interface AuthEnv {
  DB: D1Database;
  /** Secret (wrangler secret put BETTER_AUTH_SECRET). >= 32 random bytes. Never committed. */
  BETTER_AUTH_SECRET: string;
  /** Public base URL of this Worker, e.g. https://sync.example.com */
  BETTER_AUTH_URL: string;
  /** WebAuthn relying-party id (the domain, no scheme/port), e.g. example.com */
  PASSKEY_RP_ID: string;
  PASSKEY_RP_NAME: string;
  /** Comma-separated WebAuthn origins (no trailing slash). */
  PASSKEY_ORIGINS: string;
  /** Comma-separated extra trusted origins, e.g. "finny://" (app scheme). */
  TRUSTED_ORIGINS: string;
}

const list = (s: string | undefined) => (s ?? '').split(',').map((x) => x.trim()).filter(Boolean);

/** Options shared by the Worker and the schema generator (database injected by the caller). */
export function authOptions(env: Omit<AuthEnv, 'DB'>, database: BetterAuthOptions['database']): BetterAuthOptions {
  assertConfigured(env); // fail closed on missing/placeholder (REPLACE_ME) vars
  if (!env.BETTER_AUTH_SECRET || env.BETTER_AUTH_SECRET.length < 32) {
    throw new Error('BETTER_AUTH_SECRET missing or too short'); // fail closed; never logged with its value
  }
  return {
    appName: 'Finny',
    baseURL: env.BETTER_AUTH_URL,
    basePath: '/api/auth',
    secret: env.BETTER_AUTH_SECRET,
    database,
    trustedOrigins: list(env.TRUSTED_ORIGINS),
    // TODO(account-creation/recovery): intentionally no emailAndPassword / emailOTP / magicLink yet.
    emailAndPassword: { enabled: false },
    rateLimit: { enabled: true, storage: 'database' },
    advanced: {
      ipAddress: { ipAddressHeaders: ['cf-connecting-ip'] },
      useSecureCookies: true,
    },
    plugins: [
      bearer({ requireSignature: true }),
      expo(),
      passkey({
        rpID: env.PASSKEY_RP_ID,
        rpName: env.PASSKEY_RP_NAME,
        origin: list(env.PASSKEY_ORIGINS),
      }),
    ],
  };
}

export function createAuth(env: AuthEnv) {
  return betterAuth(authOptions(env, env.DB));
}

export type Auth = ReturnType<typeof createAuth>;
