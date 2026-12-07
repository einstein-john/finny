import type { SqlDb } from '../contracts/db';
import { SYNC_TABLES } from '../contracts/sync';

export interface SyncStateRow {
  cursor: string | null;
  lastSyncedAt: number | null;
  clockOffsetMs: number | null;
  clockOffsetAt: number | null;
}

export function readSyncState(db: SqlDb): SyncStateRow {
  const r = db.get<{ cursor: string | null; last_synced_at: number | null; clock_offset_ms: number | null; clock_offset_at: number | null }>(
    'SELECT cursor, last_synced_at, clock_offset_ms, clock_offset_at FROM sync_state WHERE id = 1');
  return {
    cursor: r?.cursor ?? null, lastSyncedAt: r?.last_synced_at ?? null,
    clockOffsetMs: r?.clock_offset_ms ?? null, clockOffsetAt: r?.clock_offset_at ?? null,
  };
}

export function writeClockOffset(db: SqlDb, offsetMs: number, at: number): void {
  db.run('UPDATE sync_state SET clock_offset_ms = ?, clock_offset_at = ?, updated_at = ? WHERE id = 1', [offsetMs, at, at]);
}

export function writeCursor(db: SqlDb, cursor: string, now: number): void {
  db.run('UPDATE sync_state SET cursor = ?, last_synced_at = ?, updated_at = ? WHERE id = 1', [cursor, now, now]);
}

const EPOCH_KEY = 'sync.epoch';
export const PARKED_KEY = 'sync.parked_rows';

/** Per-binding epoch (app_settings). Bumped on sign-out; part of the insert idempotency keys of re-queued rows. */
export function readSyncEpoch(db: SqlDb): number {
  const r = db.get<{ value_json: string }>('SELECT value_json FROM app_settings WHERE key = ?', [EPOCH_KEY]);
  try {
    const v: unknown = r ? JSON.parse(r.value_json) : 0;
    return typeof v === 'number' && Number.isSafeInteger(v) && v >= 0 ? v : 0;
  } catch { return 0; }
}

export function bumpSyncEpoch(db: SqlDb, now: number): number {
  const next = readSyncEpoch(db) + 1;
  db.run(
    `INSERT INTO app_settings (key, value_json, updated_at) VALUES (?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at`,
    [EPOCH_KEY, JSON.stringify(next), now]);
  return next;
}

export function resetSyncState(db: SqlDb, now: number): void {
  db.run('DELETE FROM app_settings WHERE key = ?', [PARKED_KEY]); // parked rows belong to the old binding
  db.run(
    'UPDATE sync_state SET cursor = NULL, last_synced_at = NULL, clock_offset_ms = NULL, clock_offset_at = NULL, updated_at = ? WHERE id = 1',
    [now]);
}

/** Outbox rows that belong to synced tables and are still to be sent. */
export function pendingChangeCount(db: SqlDb): number {
  const ph = SYNC_TABLES.map(() => '?').join(',');
  return db.get<{ n: number }>(`SELECT COUNT(*) AS n FROM outbox WHERE status = 'pending' AND entity IN (${ph})`, [...SYNC_TABLES])!.n;
}

/** Stable per-install device id (not a secret). Stored in app_settings; the token never is. */
export function getOrCreateDeviceId(db: SqlDb, newId: () => string, now: () => number = Date.now): string {
  const row = db.get<{ value_json: string }>("SELECT value_json FROM app_settings WHERE key = 'sync.device_id'");
  if (row) {
    try {
      const v: unknown = JSON.parse(row.value_json);
      if (typeof v === 'string' && v !== '') return v;
    } catch { /* regenerate below */ }
  }
  const id = newId();
  db.run(
    `INSERT INTO app_settings (key, value_json, updated_at) VALUES ('sync.device_id', ?, ?)
     ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at`,
    [JSON.stringify(id), now()]);
  return id;
}
