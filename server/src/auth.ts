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
 * - Email OTP plugin: the sign-up, sign-in and recovery method (decided 2026-12-26). A first sign-in creates the
 *   account. Codes are stored hashed, last 10 minutes and allow 3 guesses. Other OTP endpoints are disabled.
 *   The email is sent in the background (waitUntil), so response time does not depend on the provider.
 * - UNVERIFIED: passkey sign-in from a native Expo build (needs associated domains / Digital Asset Links and
 *   a WebAuthn-capable native module). Only the server side is configured here.
 */
import { betterAuth, type BetterAuthOptions } from 'better-auth';
import { APIError, createAuthMiddleware } from 'better-auth/api';
import { bearer, emailOTP } from 'better-auth/plugins';
import { expo } from '@better-auth/expo';
import { passkey } from '@better-auth/passkey';
import type { D1Database } from '@cloudflare/workers-types';
import { assertConfigured } from './config';
import { createEmailSender, signInCodeMessage, type EmailEnv } from './email';
import { emailKey, takeOtpSend } from './otpLimit';

export interface AuthEnv extends EmailEnv {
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

const OTP_TTL_SECONDS = 600;
const SEND_OTP_PATH = '/email-otp/send-verification-otp';
/** OTP endpoints this app does not use (password reset, email change, standalone verification). */
const UNUSED_OTP_PATHS = [
  '/email-otp/check-verification-otp', '/email-otp/verify-email', '/email-otp/request-password-reset',
  '/email-otp/reset-password', '/forget-password/email-otp', '/email-otp/request-email-change', '/email-otp/change-email',
];

export interface AuthHooks {
  /** Keeps background work (the email send) alive after the response. */
  waitUntil?: (task: Promise<unknown>) => void;
  /** Counts a code request for this address; false when it is over the cap. */
  allowOtpSend?: (email: string) => Promise<boolean>;
}

/** Options shared by the Worker and the schema generator (database injected by the caller). */
export function authOptions(
  env: Omit<AuthEnv, 'DB'>, database: BetterAuthOptions['database'], hooks: AuthHooks = {},
): BetterAuthOptions {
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
    emailAndPassword: { enabled: false },
    rateLimit: { enabled: true, storage: 'database' },
    disabledPaths: UNUSED_OTP_PATHS,
    hooks: {
      before: createAuthMiddleware(async (ctx) => {
        if (ctx.path !== SEND_OTP_PATH) return;
        const { email, type } = (ctx.body ?? {}) as { email?: unknown; type?: unknown };
        if (type !== 'sign-in' || typeof email !== 'string') throw new APIError('BAD_REQUEST');
        // Runs before a code is generated, so a refused request leaves the previous code valid.
        if (hooks.allowOtpSend && !(await hooks.allowOtpSend(email))) throw new APIError('TOO_MANY_REQUESTS');
      }),
    },
    advanced: {
      ipAddress: { ipAddressHeaders: ['cf-connecting-ip'] },
      useSecureCookies: true,
      ...(hooks.waitUntil ? { backgroundTasks: { handler: hooks.waitUntil } } : {}),
    },
    plugins: [
      bearer({ requireSignature: true }),
      expo(),
      emailOTP({
        expiresIn: OTP_TTL_SECONDS,
        allowedAttempts: 3,
        storeOTP: 'hashed',
        sendVerificationOTP: async ({ email, otp }) => {
          await createEmailSender(env).send(signInCodeMessage(email, otp, OTP_TTL_SECONDS));
        },
      }),
      passkey({
        rpID: env.PASSKEY_RP_ID,
        rpName: env.PASSKEY_RP_NAME,
        origin: list(env.PASSKEY_ORIGINS),
      }),
    ],
  };
}

export function createAuth(env: AuthEnv, waitUntil?: AuthHooks['waitUntil']) {
  return betterAuth(authOptions(env, env.DB, {
    waitUntil,
    allowOtpSend: async (email) => takeOtpSend(
      (sql, params) => env.DB.prepare(sql).bind(...params).first(),
      await emailKey(email, env.BETTER_AUTH_SECRET),
      Date.now(),
    ),
  }));
}

export type Auth = ReturnType<typeof createAuth>;
