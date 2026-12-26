<div align="center">

# 🌱 Finny

**An offline-first budgeting app with receipt capture and a chat interface.**
Track money the usual way, or just type *“spent 12 on lunch yesterday”*.

![Expo](https://img.shields.io/badge/Expo-SDK%2058-000020?logo=expo&logoColor=white)
![React Native](https://img.shields.io/badge/React%20Native-0.88-61DAFB?logo=react&logoColor=black)
![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178C6?logo=typescript&logoColor=white)
![Local first](https://img.shields.io/badge/data-local%20first-15803D)
![Languages](https://img.shields.io/badge/UI-EN%20·%20TR%20·%20DE%20·%20ES%20·%20FR-0F172A)
![License](https://img.shields.io/badge/license-GPL--3.0-blue)

[Features](#-features) · [Architecture](#-architecture) · [Security](#-security-model) · [Getting started](#-getting-started) · [Status](#-honest-status) · [Docs](#-documentation)

</div>

---

## ✨ Features

| | |
|---|---|
| 📒 **Regular budget view** | Home summary, transactions (filter, search, undo delete), categories, accounts, monthly budgets, summaries |
| 💬 **Chat that runs the app** | Add, delete, query and budget from a chat box. Keyword mode today; an optional on-device LLM (llama.rn) is built but **off by default**. Every write is a draft you must confirm |
| 🧾 **Receipts** | Capture, read on the device (ML Kit / Apple Vision), parse merchant / date / total, review, then save. English, Turkish, German, Spanish and French receipt keywords |
| 💱 **Multi-currency** | EUR, USD, GBP, NGN, TRY. Each account has one currency; foreign spend stores the amount charged to the account, so balances are exact without rates |
| 🔁 **Transfers & recurring** | One-row transfers between accounts (cross-currency supported); rules with month-end clamping, lazy catch-up and confirm-or-auto-post |
| 📈 **Rates, honestly labelled** | ECB-based rates via Frankfurter (opt-in), manual rates (NGN is manual). Totals say *fresh / last known / old / manual* and list currencies with no rate instead of counting them as zero |
| ☁️ **Accounts & sync** | Optional. Cloudflare Workers + D1 + Better Auth, version-based conflict detection with clock-skew correction. Local mode sends none of your data (on Android, ML Kit sends Google usage metrics, never images or text) |
| 💾 **Export & backup** | JSON (AES-256-GCM, passphrase) and CSV (injection-safe); import with preview, merge or replace, all-or-nothing |
| 🌍 **Languages** | English, Türkçe, Deutsch, Español, Français. Language is a per-device setting; number and date formats follow the device |
| 🌗 **Dark mode** | Follows the system or a per-device Light / Dark choice in Settings. WCAG AA contrast is enforced by tests (ADR-019) |
| 🔒 **Local lock** | Biometrics with a PIN fallback, rate-limited attempts, encrypted database |

## 🏗 Architecture

```mermaid
flowchart TB
  UI["app/ + src/ui<br/>screens, components (no DB calls)"] --> SV["src/services<br/>business rules, 1 DB transaction per write"]
  SV --> DB[("SQLite + SQLCipher<br/>source of truth")]
  SV --> OB[["outbox"]]
  OB --> SY["src/sync<br/>push / pull, scheduler"]
  SY -->|"HTTPS + bearer"| SRV["server/<br/>Hono · D1 · Better Auth"]
  UI --> CH["src/chat + src/llm<br/>keyword engine, optional local LLM"]
  UI --> RC["src/receipts<br/>OcrEngine, parser"]
  SV --> RT["src/rates<br/>Frankfurter + manual"]
  UI --> BK["src/backup<br/>export / import"]
```

- **Local SQLite is the source of truth.** The server is a sync target, never the primary store.
- **Money is integer minor units**, conversion uses BigInt on decimal-string rates (no floats).
- **Client UUID keys, soft deletes**, and the outbox row is written in the *same* DB transaction as the change.
- A transaction's id is its **idempotency key**; look-alikes (same account, currency, amount, ±1 day) need your confirmation.
- Sync logic lives in framework-free `server/src/core`; Workers/D1 are thin adapters, so a **Node API can replace them later**.

```
app/            expo-router routes (thin)          src/sync/      sync client, account lifecycle
src/ui/         screens, components, providers     src/backup/    export / import / crypto
src/services/   business rules                     src/i18n/      translation layer + locales
src/db/         ports, migrations, adapters        src/llm/       llama.rn engine, model manager
src/domain/     money, currency, convert, enums    src/rates/     rates provider + refresh policy
src/contracts/  interfaces everything codes to     server/        Workers + D1 + Better Auth
design/screens/ the Finny design boards            docs/adr/      decisions and status
```

## 🔐 Security model

- **PIN** is never stored: scrypt (N=2¹⁴, r=8, p=1) with a per-user salt; lockout after 5 wrong tries (30 s → 15 min); fails closed on corrupt records.
- **Database** encrypted with SQLCipher; the random key lives in the platform secure store.
- **Sync tokens** live in the secure store only: never in SQLite, URLs or logs. Transport is HTTPS-only (localhost allowed in dev).
- **Server** derives the user from the session, never from the payload; per-table validators reject unknown columns; batch and body caps; generic error messages.
- **Backups** are encrypted with a passphrase (scrypt N=2¹⁵ + AES-256-GCM, authenticated header); plain exports require an explicit warning; PIN hash, DB key and tokens are never exported.
- **Chat / LLM:** the model only *proposes*; writes always need Confirm; nothing you type leaves the device.
- **OCR** runs on the device. ML Kit (Android) [sends Google performance and usage metrics](https://developers.google.com/ml-kit/terms), never the image or text; disclose this in the Play data safety form.
- **Analytics** is consent-gated, off by default, with an event allowlist (no amounts, merchants or notes).

Details and open items: [`docs/security-notes.md`](docs/security-notes.md), [`docs/server.md`](docs/server.md).

## 🚀 Getting started

> Finny uses native modules (SQLCipher, biometrics, camera, llama.rn), so it needs a **development build**: Expo Go will not run it.
> `npx expo run:android` also needs the Android SDK (set `ANDROID_HOME`, with platform-tools / `adb` on your PATH). On Windows you cannot build iOS locally: use `eas build --profile development --platform ios`.
>
> Dependency policy: third-party packages are pinned to an exact version one release behind the latest. Packages tied to Expo SDK 58 (`expo*`, `react`, `react-native`, safe-area-context, screens, netinfo) follow the SDK's own versions. TypeScript stays on 6.x because `ts-jest` cannot drive TypeScript 7.

```bash
git clone https://github.com/einstein-john/finny && cd finny
npm run setup                    # installs the app AND server/ dependencies (the server has its own package.json;
                                 # --legacy-peer-deps is needed because llama.rn and the Expo 58 router conflict on peers)
npm test                         # pure-TypeScript unit tests (app + server), no device needed
npm run typecheck

npx expo prebuild
npx expo run:android             # or: eas build --profile development --platform ios
```

Package versions were pinned by hand; run `npx expo install --check` once on a normal machine.

### No Android SDK? Build in the cloud

```bash
npx eas-cli login                                          # free Expo account
npx eas-cli init                                           # links the project to your account
npx eas-cli build --profile development --platform android # produces an APK you install on your phone
npx expo start --dev-client                                # then open the installed Finny dev app and scan the QR code
```

The app/bundle id in `app.json` is the placeholder `com.einsteinjohn.finny`: change it before publishing, because stores treat it as permanent. This cloud build has not been run by the author.

### Sync server (optional)

```bash
cd server && npm install
cp .dev.vars.example .dev.vars   # set a long random BETTER_AUTH_SECRET; sign-in codes print to the console
npx wrangler dev                 # local D1; see docs/server.md for deploy
```

Point the app at it with `EXPO_PUBLIC_SYNC_URL`. Without it the app is fully local.

### Scripts

| Command | What it does |
|---|---|
| `npm test` | All unit tests (app + server) |
| `npm run typecheck` | `tsc --noEmit` |
| `npm run lint` | `expo lint` |
| `npm run lint:i18n` | Fails on hard-coded user-visible strings |

## 🧪 Honest status

Logic is covered by ~950 automated tests (all passing at the last run), and the Android release bundle exports cleanly (`expo export`). `expo lint` has not been run (it needs network access). **Nothing has been run on a physical device**, so treat the following as unverified until it has.

| Area | State |
|---|---|
| Data layer, money, sync rules, backup, recurring | ✅ Built and unit-tested |
| UI screens | ⚠️ Built and type-checked; never rendered on a device |
| Sync server | ⚠️ Passes tests and runs on local D1; **not deployed**; sign-in by emailed code (real email delivery not yet tried) |
| Local LLM | ⚠️ Plumbing and spike harness built; **spike not run**, model catalog empty, feature off |
| Native OCR | ⚠️ `modules/finny-ocr` written but **never compiled or run**; the ADR-002 benchmark on real receipts is still to do; parser tested on synthetic receipts |
| Payments, receipt-image sync, chat sync/E2EE, wallet capture | ⏳ Not built |

Open decisions are listed in [`docs/adr/implementation-status.md`](docs/adr/implementation-status.md).

## 📚 Documentation

- [`docs/MVP.md`](docs/MVP.md): overview, limitations, next steps
- [`docs/adr/`](docs/adr/README.md): architecture decisions, status map, deviations
- [`docs/server.md`](docs/server.md): sync server, threat model, deploy
- [`docs/security-notes.md`](docs/security-notes.md): security notes
- [`src/sync/README.md`](src/sync/README.md) · [`src/i18n/README.md`](src/i18n/README.md)

## 📄 License

GPL-3.0. See [`LICENSE`](LICENSE).
