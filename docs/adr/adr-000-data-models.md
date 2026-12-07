# Digest: ADR-000 Data models and ERD (Proposed)

Canonical: Project `claude/adr/adr-000-data-models-and-erd.md`.

## Decision
Local SQLite is the source of truth (SQLCipher-encrypted). Sync-ready from day one. "Account" = financial account;
the sign-in identity lives in `sync_state`, never in `accounts`.

Synced: `accounts`, `categories`, `transactions`, `transaction_items`, `budgets`, `receipts` (metadata), `chat_sessions`, `chat_messages`.
Local-only: `llm_models`, `app_settings`, `entitlement_cache`, `offerings_cache`, `outbox`, `sync_state`.

## Conventions (every table)
- PKs are client-generated UUID `TEXT`. No auto-increment.
- Money is integer minor units in `*_minor`, always positive, with an ISO 4217 currency. Sign comes from `kind`.
- Timestamps are epoch ms UTC (`created_at`, `updated_at`, `deleted_at`). Calendar dates are `YYYY-MM-DD` text.
- Enums are `TEXT` (CHECK constraints dropped for registry-managed enums by ADR-010). Booleans are 0/1.
- Soft delete on synced tables; every read filters `deleted_at IS NULL`.
- Synced tables carry `sync_status` (`pending`/`synced`).
- Only the service layer writes; each write and its `outbox` row share one DB transaction.

## Identity and duplicates
- **Rule 1:** a transaction id is its idempotency key. Same id twice = same transaction; the second insert is ignored.
- **Rule 2:** look-alike transactions are allowed only after the user confirms. Similar = same account, currency and amount, `occurred_on` within 1 day.
- Ids: manual form generates the id when the form opens; receipt, chat-draft and wallet confirms derive it with UUIDv5 from the source id; backup import keeps the stored id.
- Outbox key: `insert` = record id; `update`/`delete` = record id + `updated_at`.

## Table notes
- `transactions.amount_minor > 0`; `currency` copied from the account; `source` in `manual | chat_keyword | chat_llm | receipt_ocr`.
- `budgets`: one live budget per (category, month); the overall budget (null category) is enforced in the service layer.
- `receipts.transaction_id` is nullable and unique (a receipt exists before its transaction); `ocr_json` and `parsed_json` are local-only.
- Balances are derived from transactions, never stored.

## Known limitations (accepted)
Last-write-wins by device clock; chat content leaves the device after sign-in; cross-device look-alikes are only detected after sync;
no transfers or recurring; monthly budgets only, no rollover; soft deletes need a purge job later.
