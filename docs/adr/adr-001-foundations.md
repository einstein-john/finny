# Digest: ADR-001 Phase 0 foundations (Proposed)

Canonical: Project `claude/adr/adr-001-phase-0-foundations.md`.

## Decision
Build the skeleton and cross-cutting layers first: Expo + TypeScript on a **development build** (not Expo Go),
layers **UI -> services -> repositories -> database** (UI never touches the DB), encrypted SQLite with the full schema,
first-launch flow and biometric/PIN lock, an inert `hasFeature(name)` entitlement layer and a typed `track()` analytics wrapper.

## Deliverables (status in this repo: see docs/MVP.md)
1. Project and builds. iOS device builds need macOS/Xcode or EAS Build. Config plugins: SQLCipher, secure-store, Face ID text.
2. Layers and interfaces: `OcrEngine`, `ReceiptParser`, `ChatEngine`, `SyncAdapter`, `Analytics`, `Entitlements`. Money helpers (integer minor units, no floats).
3. Database: expo-sqlite + SQLCipher, versioned migrations, key generated at first launch into secure storage, service layer with outbox in-transaction, seed categories and a default account.
4. First launch: local mode (default) or account mode ("coming soon"). Biometric + PIN fallback; PIN stored as a salted slow hash with attempt delays; forgotten-PIN flow (biometric then new PIN, or erase); lock on launch and when returning from background.
5. Offline: `@react-native-community/netinfo` banner.
6. `hasFeature(name)` returns `true` for everything; bundled default flags.
7. `track(event, props)`: allowlisted events, enum/boolean/number props only, consent **off by default**, anonymous id, no autocapture or session replay.

## Acceptance criteria
Runs on a real iPhone and Android phone from a dev build; offline CRUD produces outbox rows; DB unreadable without the key;
lock rate-limits wrong PINs and survives biometric changes; `track()` rejects non-allowlisted events at compile time and sends nothing without consent;
money helpers pass rounding/format/large-amount tests.

## Risks
Native modules do not run in Expo Go. The exact SQLCipher key API (`PRAGMA key`) must be verified on a device. PIN hashing params need review.
