# src/sync (ADR-007, ADR-014)
Pure TS behind ports; jest runs it with better-sqlite3 + `testing/fakeServer.ts` (test-only, mirrors server rules).
- `HttpSyncTransport`: https only (http for localhost when `allowInsecureLocalhost`), bearer token + `X-Device-Id`, timeouts, backoff+jitter retry on network/5xx, 429 honours Retry-After, no 4xx retries, generic errors.
- `SyncEngine.run()`: handshake (clock offset -> sync_state) -> push outbox (<=200/batch, one change per record) -> pull to `hasMore=false`. Single-flight, never throws, returns `SyncReport`. No timers.
- `AccountSyncManager`: token lives only in `TokenStore` (`secureTokenStore.ts`, expo-secure-store). Sign-out keeps local data; resets base_version, outbox, cursor, sync_state.
- `SyncScheduler`: foreground, 5s debounce after writes, 15 min interval, exponential backoff, manual, offline skip.
Wiring: create device id with `getOrCreateDeviceId`; call `scheduler.onLocalWrite()` after service writes; do not seed default data before `enableSyncOnThisDevice()` decides.
## Deferred
- Chat sync / E2EE (ADR-018); receipt image sync (ADR-013); device verification; passkey recovery.
- `replace_account` migration choice and `deleteAccountData` (both need new server endpoints).
- Merge does not de-duplicate equal-meaning rows with different ids (e.g. seeded categories).
- Parked outbox rows (status 'failed') are retried only when the record is edited again.
