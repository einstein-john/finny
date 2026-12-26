# Sync + auth server (`server/`)

Status: implemented and tested locally (jest on SQLite, plus a manual `wrangler dev` smoke test on local D1).
Never deployed to Cloudflare. Implements ADR-007 + ADR-014 against `src/contracts/sync.ts` (unchanged).

## Architecture
- `server/src/core/` is framework-free TypeScript: `syncEngine.ts` (handshake, push, pull, purge), `validators.ts`
  (per-table column whitelist), `types.ts` (`SyncStore` port). No Hono, Workers, D1, Node or Better Auth imports.
- Adapters around it: `adapters/sql.ts` (SQLite SQL shared by both stores), `adapters/d1Store.ts` (Cloudflare D1),
  `adapters/sqliteStore.ts` (better-sqlite3, tests only), `app.ts` (Hono routes, injected deps), `auth.ts`
  (Better Auth), `email.ts` (sender port, Resend), `otpLimit.ts`, `worker.ts` (Workers entry + daily purge cron).
- Sign-in: a 6-digit code by email (Better Auth `emailOTP`). The first sign-in creates the account, and the same
  step is how a user recovers it. Codes are stored hashed, expire after 10 minutes and allow 3 guesses. The app
  uses `POST /api/auth/email-otp/send-verification-otp` and `/api/auth/sign-in/email-otp`; the other OTP
  endpoints return 404. Sending: 3 per minute per IP (Better Auth) and 5 per hour per address (`otp_send_limit`,
  keyed by an HMAC of the address).
- Routes: `ALL /api/auth/*` (Better Auth), `POST /v1/sync/handshake|push|pull`. The device id travels in the
  `X-Device-Id` header for handshake/pull (the contract's `PullRequest` has no device field) and in the push body.
- Storage: rows as JSON in `sync_rows` keyed `(user_id, table_name, id)`; `changes` (AUTOINCREMENT `seq` = pull
  cursor), `idempotency` (14 d), `conflict_log` (30 d), `notices` (30 d), `devices`, `sync_guard`.
- D1 has no interactive transactions, so a push reads first, decides in memory, then commits ONE `batch()`
  (atomic). The batch starts with a version guard per row: an insert that violates `sync_guard`'s CHECK if a row
  moved since the read. That aborts the whole batch, and the engine re-reads and re-decides (3 attempts).
- Pull cursor is `"<seq>.<noticeId>"`. Notices are delivered on pull and acknowledged when the device advances
  its cursor. Conflict rule: base == server version means accept; base < server version means a real conflict:
  later corrected `editedAt` wins the whole row (ties keep the stored row); loser goes to `conflict_log` plus a notice.
  `editedAt` more than 5 min ahead of receipt is clamped. Idempotency keys are scoped per (user, device) and each
  stored result carries a SHA-256 of the canonical payload (table, id, operation, row, baseVersion): a repeated key
  with the SAME hash replays the stored result (retry), with a DIFFERENT hash it is a new change, evaluated normally
  and recorded under the new hash (migration `0003`). Legacy records without a hash are never replayed.
- Push pre-checks (one extra query per batch): `missing_parent` rejects a row whose FK-like columns (`account_id`,
  `to_account_id`, `category_id`, `parent_id`, `transaction_id`, `rule_id`) point at an id that does not exist for the
  user and is not in the same batch; `quota_exceeded` rejects NEW rows beyond 200,000 per user and NEW devices beyond
  20 per user (handshake answers 403 `quota_exceeded`). Limits live in `src/contracts/limits.ts` (`SYNC_QUOTAS`) next to
  the shared field limits (`FIELD_LIMITS`) used by the app services, backup import and these validators. The row count
  is a `COUNT(*)` over the user's `sync_rows`, run only for batches that contain new rows.
- Startup fails closed: `config.ts` refuses to serve (503) and `createAuth` throws while a required var is missing or
  still holds a placeholder (`REPLACE_ME`, `*.invalid`).

## Run locally
```
cd server && npm install
cp .dev.vars.example .dev.vars              # put a random secret in it (openssl rand -base64 32)
                                            # EMAIL_DEV_LOG=true prints sign-in codes to the wrangler console
npx wrangler d1 migrations apply finny-sync --local
npx wrangler dev                            # http://localhost:8787
npx jest server        # from repo root      npx tsc --noEmit -p server
```
To sign in from the app, start it with `EXPO_PUBLIC_SYNC_URL` set to the server URL. Plain http is accepted for
localhost in development only, so a physical phone needs an https URL (or `adb reverse tcp:8787 tcp:8787`).
Better Auth tables: `node scripts/generate-auth-schema.mts` (Node >= 22.18) compiles Better Auth's own migrations
for our plugin set into SQL. Its CLI cannot reach D1. Save the output as a NEW numbered migration when plugins change.

## Deploy
`wrangler d1 create finny-sync-production`, then paste the id into `wrangler.toml`. Set the `env.production.vars`
placeholders. Then run `wrangler secret put BETTER_AUTH_SECRET --env production`,
`wrangler d1 migrations apply finny-sync-production --remote --env production` and `wrangler deploy --env production`.

### Deploy checklist
1. Replace every `REPLACE_ME` in `wrangler.toml` (`database_id`, `BETTER_AUTH_URL`, `PASSKEY_RP_ID`, `PASSKEY_ORIGINS`, `EMAIL_FROM`).
   The Worker answers 503 and `createAuth` throws until none is left (checked by `src/config.ts`; names only are logged).
2. Secrets: `wrangler secret put BETTER_AUTH_SECRET --env production` (>= 32 random bytes). Never put it in `[vars]`.
   Email: verify your sending domain in Resend, then `wrangler secret put RESEND_API_KEY --env production`.
   Do not set `EMAIL_DEV_LOG` in production (it is ignored unless `BETTER_AUTH_URL` is localhost).
3. Rate limit `/v1/*`: either a Cloudflare rate-limiting rule on the path prefix `/v1/` (for example 60 requests per
   60 s per IP), or uncomment the `ratelimit` binding example at the end of `wrangler.toml` and call it from the Worker.
   Better Auth only limits `/api/auth/*`.
4. Passkeys: `PASSKEY_RP_ID` is the registrable domain with no scheme or port; `PASSKEY_ORIGINS` lists the exact https
   origins (no trailing slash) that run WebAuthn; both must match what the client uses, and the app's associated
   domains / Digital Asset Links must point at the same domain.
5. `wrangler d1 migrations apply ... --remote` (0001 sync, 0002 Better Auth, 0003 idempotency hash, 0004 code send limit),
   then a smoke test: request a code, sign in, handshake, push, pull.
6. Confirm the cron trigger (daily purge) is present in the production environment.

## Threat model
- Assets: users' financial rows, sessions, passkey credentials. Attacker: any internet client, or a signed-in user
  targeting other users' data.
- user_id comes only from the Better Auth session (bearer token, `requireSignature`). Every query filters on it,
  and the composite primary key means a guessed id from another user creates or reads only the caller's own row.
  Tests cover this.
- Untrusted input: body capped at 1 MB and 200 changes per push. Each row is checked against a column whitelist
  with types and caps; unknown columns or tables are rejected per change; `sync_status` and `base_version` are
  dropped. Cursor, limit and device id are validated. All SQL is parameterised.
- Errors: validation failures return short messages; internal errors return `{"error":"internal error"}` and are
  logged by error name only (no bodies, no tokens). If the auth backend fails, requests get 401.
- Abuse limits in code: per-user row and device quotas, a parent-existence check on push, an idempotency payload
  hash, and own-property column lookups (keys like `__proto__` are unknown columns, never a 500).
- Not covered: no rate limit on `/v1/*` in code (Better Auth rate-limits `/api/auth/*` only): add the Cloudflare rule
  from the deploy checklist. Rows are not end-to-end encrypted. The server enforces parents, not other business rules.

- Sign-in codes: the per-address cap means someone who knows an address can block new codes for it for up to an
  hour (existing sessions keep working). There is no global cap on sends, so many addresses from many IPs could use
  up the email quota: add a Cloudflare rate-limiting or Turnstile rule before a public launch. Anyone with access
  to the mailbox can sign in.

## Known gaps
- No account or data deletion endpoint: a user cannot erase their server-side data (privacy gap, GDPR erasure).
- Sign-out on the app does not revoke the server session; the bearer token stays valid until it expires.
- Tombstones (soft-deleted rows) are never purged from `sync_rows`, so deleted data stays on the server and still
  counts toward the row quota.
- The row quota uses `COUNT(*)` per batch with new rows (rows-read cost on D1); a per-user counter would be cheaper.
- Rows already on a device or server that are longer than the shared field limits are not rewritten; the server
  rejects pushes of such rows until the user shortens them.

## Open decisions / unverified
- The sign-in email is in English only.
- UNVERIFIED: real delivery through Resend (tested with the local dev logger and a mocked provider).
- UNVERIFIED: passkey sign-in from a native Expo build (needs associated domains / assetlinks and a native WebAuthn
  module). Only the server side is configured.
- UNVERIFIED on remote D1: batch statement-count limits for a 200-change push (about 4-6 statements per change;
  this worked on local D1 in miniflare) and production error text for constraint failures (works locally).
- `useSecureCookies` is on, so browser cookie sign-in over plain http localhost will not work. Bearer tokens do.

## Replacing Workers/D1 with Node later
Write a `SyncStore` for the new DB, for example Postgres. Use a real transaction with `SELECT ... FOR UPDATE`
instead of `sync_guard`, and throw `ConcurrentWriteError` on serialization failures. Pull `seq` must be
gap-free in commit order: with Postgres sequences, commit order can differ from allocation order, so use a
per-user counter row or a commit-time sequence. Add a Node entry that calls `createApp` with `@hono/node-server`
and creates Better Auth with a Node database. `core/` does not change (`adapters/sqliteStore.ts` shows the shape).
