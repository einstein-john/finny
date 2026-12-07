/** Test helpers (not shipped). In-memory SQLite running the real migration + shared SQL. */
import Database from 'better-sqlite3';
import type { PushChange, SyncTable, WireRow } from '../../../src/contracts/sync';
import { SqliteSyncStore } from '../adapters/sqliteStore';
import { SyncEngine } from '../core/syncEngine';

export const T0 = Date.UTC(2026, 11, 7, 12, 0, 0);
export const MIN = 60_000;
export const DAY = 86_400_000;

export const USER_A = 'user-a';
export const USER_B = 'user-b';
export const DEV_A = 'device-aaaa-1';
export const DEV_B = 'device-bbbb-2';

export const ACC = '11111111-1111-4111-8111-111111111111';
export const TX1 = '22222222-2222-4222-8222-222222222222';
export const TX2 = '33333333-3333-4333-8333-333333333333';

export function setup() {
  const db = new Database(':memory:');
  SqliteSyncStore.migrate(db);
  const store = new SqliteSyncStore(db);
  const clock = { now: T0 };
  // The shared parent account ACC exists for both users, but at seq 0 so pulls (seq > cursor 0) never list it and
  // existing tests keep their row counts. Tests that need a MISSING parent use another id.
  for (const u of [USER_A, USER_B]) {
    db.prepare(`INSERT INTO sync_rows (user_id, table_name, id, row_json, server_version, server_updated_at, edited_at, device_id, seq)
                VALUES (?, 'accounts', ?, '{}', 1, ?, ?, 'seed-device', 0)`).run(u, ACC, T0, T0);
  }
  const engine = new SyncEngine(store, { now: () => clock.now });
  return { db, store, engine, clock };
}

export function txRow(id: string, over: Partial<WireRow> = {}): WireRow {
  return {
    id, account_id: ACC, category_id: null, kind: 'expense', amount_minor: 1250, currency: 'EUR',
    occurred_on: '2026-12-07', merchant: 'Cafe', note: null, source: 'manual',
    created_at: T0, updated_at: T0, deleted_at: null, ...over,
  };
}

export function change(
  id: string, baseVersion: number, editedAt: number, over: Partial<WireRow> = {},
  op: 'upsert' | 'delete' = 'upsert', table: SyncTable = 'transactions',
): PushChange {
  const row = txRow(id, { updated_at: editedAt, ...over });
  return {
    table, id, operation: op, row, baseVersion, editedAt,
    idempotencyKey: baseVersion === 0 && op === 'upsert' ? id : `${id}:${baseVersion}:${op}`,
  };
}
