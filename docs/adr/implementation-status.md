# ADR implementation status

Canonical ADRs live in the claude.ai Project **BUDGET APP** under `claude/adr/`. This folder holds
digests of some of them (see the README) and this status map. "Verified" below means covered by
automated tests that were run. Nothing has been run on a physical device.

| ADR | Topic | Status in this repo |
|---|---|---|
| 000 | Data models, ERD | Implemented (schema v1 + v2). No Drizzle: a small synchronous `SqlDb` port with expo-sqlite and better-sqlite3 adapters |
| 001 | Phase 0 foundations | Implemented |
| 002 | OCR spike | Native engine written (`modules/finny-ocr`: ML Kit + Apple Vision, row reconstruction). **Never compiled or run; benchmark not run**; no document scanner/perspective correction |
| 003 | Receipt parsing | Heuristic parser, en/tr/de/es/fr keywords, synthetic fixtures. Not tested on real receipts |
| 004 | Budget UI | Implemented, following `design/screens` where a board exists |
| 005 | Chat, keyword mode | Implemented (pure engine, confirm before every write) |
| 006 | Chat, local LLM | Plumbing on llama.rn: engine, validator, model manager, spike harness. **Feature OFF by default. Device spike NOT run. Model catalog empty** |
| 007 | Accounts and sync | Client + Cloudflare Workers/D1/Better Auth server built and tested locally. **Not deployed. No sign-up method enabled (open decision)** |
| 008 | Payments | Entitlement stub only. No billing |
| 009 | Phase 7 polish | Partial (i18n, accessibility labels). No store assets |
| 010 | Enum registry | Implemented in simplified form (no `enum_values` table) |
| 011 | Wallet payment capture | Not started |
| 012 | Multi-currency | Implemented: `account_amount_minor`, last-known-rate conversion at presentation time, rates status label, manual rates. Frankfurter (ECB) provider; NGN is manual |
| 013 | Receipt image storage/sync | Deferred. Images are not synced and not in backups |
| 014 | Clock skew + conflicts | Implemented client and server; acceptance criteria covered by tests against an in-memory and a local D1 store |
| 015 | Synced preferences | Partial: only `ui_language`, `reporting_currency`, `rates_mode` etc. are local settings; no preference sync |
| 016 | Recurring + transfers | Implemented (lazy catch-up, cap 36, auto-post off by default, clock-skew pause). Transfers are one row and excluded from income/expense totals |
| 017 | Currencies and languages | EUR, USD, GBP, NGN, TRY; UI in en, tr, de, es, fr. Receipt language is separate from UI language |
| 018 | E2E-encrypted chat sync | Deferred. Chat is not synced |

## Deviations decided during the build
- Clock-offset correction of `edited_at` is implemented in the client but only applied when the server (or an engine option) requests it; the server does not request it yet.
- Idempotency keys are scoped per user and device on the server, so two devices editing from the same base are checked as a conflict instead of treated as a retry.
- Pull requires an `X-Device-Id` header (the contract's `PullRequest` has no device field).
- Recurring posts skip the look-alike duplicate prompt (the transaction id is already a deterministic idempotency key).
- Backups exclude receipt images and chat history, and secrets (PIN hash, DB key, tokens).

## Open decisions
1. Sign-up/recovery method for accounts (email code, magic link, email + password, all need an email sender).
2. `replace_account` and account deletion (need new server endpoints).
3. Real LLM model entry (verified https URL, sha256, license) after the device spike.
4. Receipt image sync and chat E2EE (ADR-013, ADR-018).
