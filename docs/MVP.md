# Finny MVP

Offline-first budgeting app for iOS and Android (Expo / React Native, TypeScript). One codebase.
Everything works with no network; data lives in an encrypted local SQLite database.

## What the MVP does
- **Budget view like other apps:** home summary, transactions (filter, search, undo delete), categories, accounts, monthly budgets, summaries.
- **Chat in keyword mode:** type "spent 12 on lunch yesterday"; the app proposes a draft; nothing is saved until you tap Confirm.
- **Receipts:** capture a photo, parse merchant/date/total, review and correct, then save. On-device OCR (ML Kit / Apple Vision) is written but not yet built or tested on a device (see Limitations).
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
src/receipts/   OCR adapter, row layout, heuristic parser (pure)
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

## Added after the MVP (v2)
Multi-currency with transfers, recurring transactions, accounts and sync (client + Cloudflare server), JSON/CSV export and
encrypted backup/import, five UI languages (en, tr, de, es, fr), ECB-based exchange rates with manual NGN, and the
local-LLM plumbing (off by default). See [adr/implementation-status.md](adr/implementation-status.md) and [server.md](server.md).

## Icons

Icons are the [Lineicons](https://lineicons.com) free set (Outlined variant, MIT licence), rendered with `react-native-svg` through `<Icon name size color />` (`src/ui/components/Icon.tsx`).

- `src/ui/components/iconData.generated.ts` is generated and committed. Do not edit it.
- To add an icon: add `name: 'LineiconsExportName'` to `ICON_MAP` in `scripts/build-icons.js`, run `npm run build:icons`, commit the result. The script fails if the export name does not exist. The free set has no fingerprint, info, backspace, bank, piggy-bank, receipt or tag icon, so those names map to the nearest available icon.
- Stored category `icon` codes are data; unknown codes render the `other` icon.
- `@lineiconshq/react-lineicons` is installed (as requested) but deliberately unused: it renders a DOM `<svg>` and works on web only. `@lineiconshq/free-icons` is only read by the build script, never bundled (about 4 MB, Metro does not tree-shake).
- `react-native-svg` is a native module: rebuild the dev client after installing it.

## Limitations and what is unverified
- **Nothing has run on a device or emulator.** Unit tests and type-checks cover logic only. SQLCipher key setup, secure store, biometrics, camera, llama.rn and file sharing need a dev build on real hardware.
- **Native OCR is untested** (`modules/finny-ocr` has not been compiled or run; the ADR-002 real-receipt benchmark is pending); the parser is tested on synthetic receipts only.
- **Accounts:** the server has never been deployed and has no sign-up method enabled; the app shows 'Account creation is not available yet'.
- **Local LLM:** the ADR-006 device spike has not been run; the feature is off and the model catalog is empty.
- **Not built:** payments, receipt image sync, chat sync/E2EE, wallet capture, auto-backup, account deletion, replace-account import.
- Chat history is in memory for now.
- PIN hashing parameters and lockout delays are proposals; review before shipping (`docs/security-notes.md`).

## Next steps (suggested order)
1. Dev build on a real Android phone and iPhone; verify SQLCipher, lock behaviour, backup file sharing.
2. Choose the account sign-up method, deploy `server/` to Cloudflare, run the sync client against it.
3. Build on a device and run the OCR benchmark with ~20 real receipts (ADR-002).
4. LLM device spike (`src/llm/spikeHarness.ts`), then add a verified model entry.
