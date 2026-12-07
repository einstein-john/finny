# MVP-0001: MVP scope and deviations from the proposed ADRs

- **Status:** Proposed (written with the first implementation, 2026-12-07)

## Scope: what the first MVP includes
| Area | Source | State |
|---|---|---|
| Expo app skeleton, layers, contracts | ADR-001 | Built |
| Encrypted local DB, schema, migrations, seed, services, outbox writes | ADR-000, 001 | Built (SQLCipher path needs device verification) |
| Local lock: biometric + PIN, lockout, forgot-PIN | ADR-001, D8 | Built (needs device verification) |
| Budget UI: home, transactions, budgets, categories, accounts, summaries, settings | ADR-004 | Built from `design/screens` |
| Chat keyword mode with draft-and-confirm | ADR-005 | Built (in-memory history) |
| Receipt flow: capture, stub OCR, heuristic parser, review | ADR-003 | Built UI + parser; **no native OCR** |
| `hasFeature`, `track()` (consent off) | ADR-001, D10, D11 | Built, inert |

## Explicitly not in the MVP
Accounts and sync (ADR-007, 014, 015, 018), payments (008), local LLM chat (006), native OCR engine and benchmark (002),
multi-currency (012), recurring and transfers (016), wallet capture (011), receipt image sync (013), backup/export (009), localization beyond English (017).

## Deviations (each one reversible)
1. **No Drizzle ORM.** Plain versioned SQL migrations and typed repositories behind a `SqlDb` port. Reason: the port lets the same code run under better-sqlite3 for unit tests, and avoids a dependency for a schema this size. Drizzle can be adopted later behind the same port.
2. **Synchronous DB port.** expo-sqlite and better-sqlite3 both have sync APIs; it makes "write + outbox row in one transaction" simple.
3. **Enum registry without the `enum_values` table** (see digest ADR-010).
4. **Tables created now:** the 11 the MVP touches. `llm_models`, `entitlement_cache`, `offerings_cache` come with their phases.
5. **Unit tests run on pure TypeScript only** (no React Native runtime). UI is verified by type-check and bundling, not by tests.
6. **Expo packages pinned to `~58.x` by hand**, because `expo install` could not reach its compatibility API from the build sandbox. Run `npx expo install --check` on a normal machine.

## Consequences
Everything that touches native modules (SQLCipher, secure store, biometrics, camera) is unverified until a dev build runs on real devices.
