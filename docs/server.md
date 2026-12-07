# Sync + auth server (`server/`)

Status: implemented and tested locally (jest on SQLite, plus a manual `wrangler dev` smoke test on local D1).
Never deployed to Cloudflare. Implements ADR-007 + ADR-014 against `src/contracts/sync.ts` (unchanged).

## Architecture
- `server/src/core/` is framework-free TypeScript: `syncEngine.ts` (handshake, push, pull, purge), `validators.ts`
  (per-table column whitelist), `types.ts` (`SyncStore` port). No Hono, Workers, D1, Node or Better Auth imports.
- Adapters around it: `adapters/sql.ts` (SQLite SQL shared by both stores), `adapters/d1Store.ts` (Cloudflare D1),
  `adapters/sqliteStore.ts` (better-sqlite3, tests only), `app.ts` (Hono routes, injected deps), `auth.ts`
  (Better Auth), `worker.ts` (Workers entry + daily purge cron).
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
  `editedAt` more than 5 min ahead of receipt is clamped. Idempotency keys are scoped per (user, device).

## Run locally
```
cd server && npm install
cp .dev.vars.example .dev.vars              # put a random secret in it (openssl rand -base64 32)
npx wrangler d1 migrations apply finny-sync --local
npx wrangler dev                            # http://localhost:8787
npx jest server        # from repo root      npx tsc --noEmit -p server
```
Better Auth tables: `node scripts/generate-auth-schema.mts` (Node >= 22.18) compiles Better Auth's own migrations
for our plugin set into SQL. Its CLI cannot reach D1. Save the output as a NEW numbered migration when plugins change.

## Deploy
`wrangler d1 create finny-sync-production`, then paste the id into `wrangler.toml` (the ids there are placeholders). Set the
`env.production.vars` placeholders (URL, passkey RP id/origins). Then run `wrangler secret put BETTER_AUTH_SECRET --env production`,
`wrangler d1 migrations apply finny-sync-production --remote --env production` and `wrangler deploy --env production`.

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
- Not covered: no rate limit on `/v1/*` (Better Auth rate-limits `/api/auth/*` only), so add a Cloudflare rate-limit
  rule. No per-user storage quota. No FK or ownership checks across rows (each user only ever sees their own rows).
  Rows are not end-to-end encrypted.

## Open decisions / unverified
- TODO(account creation + recovery): no sign-up or recovery method is enabled (email/password is off). Passkey
  registration needs an existing session, so the first session and lost-passkey recovery are product decisions
  (Better Auth offers emailOTP, magicLink, emailAndPassword; all need an email sender).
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
