# Finny MVP

Offline-first budgeting app for iOS and Android (Expo / React Native, TypeScript). One codebase.
Everything works with no network; data lives in an encrypted local SQLite database.

## What the MVP does
- **Budget view like other apps:** home summary, transactions (filter, search, undo delete), categories, accounts, monthly budgets, summaries.
- **Chat in keyword mode:** type "spent 12 on lunch yesterday"; the app proposes a draft; nothing is saved until you tap Confirm.
- **Receipts:** capture a photo, parse merchant/date/total, review and correct, then save. On-device native OCR is **not** wired yet (see Limitations).
- **Local lock:** biometric with PIN fallback, rate-limited attempts, forgot-PIN flow.
- **Offline notice:** a banner says changes are saved on this device.

## Architecture
```
app/            expo-router screens (thin)
src/ui/         components, providers, feature screens  (no DB calls)
src/services/   business rules, one DB transaction per write (+ outbox row)
src/db/         SqlDb port, migrations, seed, adapters (expo-sqlite+SQLCipher, better-sqlite3 for tests)
src/domain/     money, currency, ids (UUIDv5), enum registry
src/chat/       keyword engine (pure)
src/receipts/   OcrEngine stub, heuristic parser (pure)
src/security/   PIN hashing, lockout, DB key, lock controller, biometric adapter
src/core/       hasFeature(), track() (consent off by default)
src/contracts/  the interfaces every module codes against
design/screens/ the Finny design boards the UI follows
docs/adr/       ADR digests + MVP deviations
```
Rules that matter: money is integer minor units; ids are client UUIDs; deletes are soft; every write and its outbox row
share one DB transaction; a transaction id is its idempotency key; look-alike transactions need user confirmation.

## Run it
```bash
npm install
npm test              # unit tests (pure TypeScript, no device needed)
npm run typecheck
npx expo prebuild     # native modules (SQLCipher, biometrics, camera) need a dev build, not Expo Go
npx expo run:android  # or: eas build --profile development --platform ios (iOS from Windows)
```
Run `npx expo install --check` once on a normal machine: package versions were pinned by hand.

## Limitations and what is unverified
- **Nothing has run on a device or emulator.** Unit tests and type-checks cover logic only. SQLCipher key setup, secure store, biometrics and camera need a dev build on real hardware.
- **No native OCR yet** (ADR-002 spike and a real-receipt benchmark are pending); the parser is tested on synthetic receipts only.
- **No accounts, sync, payments, local LLM, multi-currency, recurring, backup/export, languages other than English.**
- Chat history is in memory for now.
- PIN hashing parameters and lockout delays are proposals; review before shipping (`docs/security-notes.md`).

## Next steps (suggested order)
1. Dev build on a real Android phone and iPhone; verify SQLCipher and lock behaviour (ADR-001 acceptance).
2. OCR spike with ~20 real receipts (ADR-002), then wire the native engine behind `OcrEngine`.
3. Backup/export (ADR-009), because local mode has no recovery from a forgotten PIN.
4. Accounts and sync (ADR-007) once the backend and sync approach are chosen.
