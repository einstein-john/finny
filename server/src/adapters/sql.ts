/**
 * SQL shared by the D1 store and the better-sqlite3 test store (both SQLite). Pure functions that build
 * parameterised statements; no string interpolation of values anywhere. Every statement filters on user_id.
 */
import type { PushResultItem, SyncTable, WireRow } from '../../../src/contracts/sync';
import { ConcurrentWriteError, type CommitPlan, type IdempotencyRecord, type PulledRow, type RetentionPolicy, type StoredNotice, type StoredRow } from '../core/types';

export type SqlValue = string | number | null;
export interface Stmt { sql: string; params: SqlValue[] }

/** D1 allows at most 100 bound parameters per statement; keep id lists well below that. */
export const IN_CHUNK = 90;

export function chunk<T>(xs: readonly T[], size = IN_CHUNK): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < xs.length; i += size) out.push(xs.slice(i, i + size));
  return out;
}
const marks = (n: number) => Array.from({ length: n }, () => '?').join(',');

export const selectRows = (userId: string, table: SyncTable, ids: readonly string[]): Stmt => ({
  sql: `SELECT table_name, id, row_json, server_version, server_updated_at, edited_at, device_id, seq
        FROM sync_rows WHERE user_id = ? AND table_name = ? AND id IN (${marks(ids.length)})`,
  params: [userId, table, ...ids],
});

export const selectIdempotency = (userId: string, deviceId: string, keys: readonly string[]): Stmt => ({
  sql: `SELECT key, result_json, payload_hash FROM idempotency WHERE user_id = ? AND device_id = ? AND key IN (${marks(keys.length)})`,
  params: [userId, deviceId, ...keys],
});

export const selectExistingRefs = (userId: string, ids: readonly string[]): Stmt => ({
  sql: `SELECT table_name, id FROM sync_rows WHERE user_id = ? AND id IN (${marks(ids.length)})`,
  params: [userId, ...ids],
});

export const countRowsStmt = (userId: string): Stmt => ({
  sql: 'SELECT COUNT(*) AS n FROM sync_rows WHERE user_id = ?',
  params: [userId],
});

export const selectPullRows = (userId: string, afterSeq: number, limit: number): Stmt => ({
  sql: `SELECT table_name, id, row_json, server_version, seq FROM sync_rows
        WHERE user_id = ? AND seq > ? ORDER BY seq LIMIT ?`,
  params: [userId, afterSeq, limit],
});

export const selectNotices = (userId: string, deviceId: string, afterId: number, limit: number): Stmt => ({
  sql: `SELECT id, table_name, row_id, message, created_at FROM notices
        WHERE user_id = ? AND device_id = ? AND id > ? ORDER BY id LIMIT ?`,
  params: [userId, deviceId, afterId, limit],
});

/** Inserts a NEW device only while the user is under `maxDevices`; refreshing a known device always works. 0 changes = quota hit. */
export const upsertDevice = (userId: string, deviceId: string, now: number, maxDevices: number): Stmt => ({
  sql: `INSERT INTO devices (user_id, device_id, first_seen, last_seen)
        SELECT ?, ?, ?, ?
        WHERE EXISTS (SELECT 1 FROM devices WHERE user_id = ? AND device_id = ?)
           OR (SELECT COUNT(*) FROM devices WHERE user_id = ?) < ?
        ON CONFLICT (user_id, device_id) DO UPDATE SET last_seen = excluded.last_seen`,
  params: [userId, deviceId, now, now, userId, deviceId, userId, maxDevices],
});

/** All statements of one commit, to run atomically in order (D1 batch / SQLite transaction). */
export function commitStatements(plan: CommitPlan): Stmt[] {
  const { userId, now } = plan;
  const out: Stmt[] = [];
  for (const g of plan.guards) {
    out.push({
      sql: `INSERT INTO sync_guard (ok) SELECT CASE WHEN COALESCE(
              (SELECT server_version FROM sync_rows WHERE user_id = ? AND table_name = ? AND id = ?), 0) = ?
            THEN 1 ELSE 0 END`,
      params: [userId, g.table, g.id, g.version],
    });
  }
  if (plan.guards.length) out.push({ sql: 'DELETE FROM sync_guard', params: [] });

  for (const w of plan.writes) {
    out.push({
      sql: `INSERT INTO changes (user_id, table_name, row_id, server_version, device_id, created_at)
            VALUES (?, ?, ?, ?, ?, ?)`,
      params: [userId, w.table, w.id, w.newVersion, w.deviceId, now],
    });
    out.push({
      sql: `INSERT INTO sync_rows (user_id, table_name, id, row_json, server_version, server_updated_at, edited_at, device_id, seq)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?,
              (SELECT seq FROM changes WHERE user_id = ? AND table_name = ? AND row_id = ? AND server_version = ?))
            ON CONFLICT (user_id, table_name, id) DO UPDATE SET
              row_json = excluded.row_json, server_version = excluded.server_version,
              server_updated_at = excluded.server_updated_at, edited_at = excluded.edited_at,
              device_id = excluded.device_id, seq = excluded.seq`,
      params: [userId, w.table, w.id, JSON.stringify(w.row), w.newVersion, now, w.editedAt, w.deviceId,
        userId, w.table, w.id, w.newVersion],
    });
  }
  for (const r of plan.idempotency) {
    out.push({
      // Same key + different payload = a NEW change (e.g. a re-queued insert after sign-out): replace the record.
      sql: `INSERT INTO idempotency (user_id, device_id, key, result_json, created_at, payload_hash) VALUES (?, ?, ?, ?, ?, ?)
            ON CONFLICT (user_id, device_id, key) DO UPDATE SET
              result_json = excluded.result_json, created_at = excluded.created_at, payload_hash = excluded.payload_hash`,
      params: [userId, r.deviceId, r.key, JSON.stringify(r.result), now, r.payloadHash],
    });
  }
  for (const c of plan.conflicts) {
    out.push({
      sql: `INSERT INTO conflict_log (user_id, table_name, row_id, losing_row_json, losing_edited_at,
              losing_device_id, winning_device_id, server_version, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      params: [userId, c.table, c.id, JSON.stringify(c.losingRow), c.losingEditedAt, c.losingDeviceId,
        c.winningDeviceId, c.serverVersion, now],
    });
  }
  for (const n of plan.notices) {
    out.push({
      sql: 'INSERT INTO notices (user_id, device_id, table_name, row_id, message, created_at) VALUES (?, ?, ?, ?, ?, ?)',
      params: [userId, n.deviceId, n.table, n.id, n.message, now],
    });
  }
  return out;
}

export function purgeStatements(p: RetentionPolicy): Stmt[] {
  return [
    { sql: 'DELETE FROM idempotency WHERE created_at < ?', params: [p.idempotencyBefore] },
    { sql: 'DELETE FROM conflict_log WHERE created_at < ?', params: [p.conflictLogBefore] },
    { sql: 'DELETE FROM notices WHERE created_at < ?', params: [p.noticesBefore] },
    // Superseded change-log entries only: pull reads sync_rows, so the latest version is never needed here.
    {
      sql: `DELETE FROM changes WHERE created_at < ? AND seq NOT IN
              (SELECT seq FROM sync_rows WHERE sync_rows.user_id = changes.user_id
                 AND sync_rows.table_name = changes.table_name AND sync_rows.id = changes.row_id)`,
      params: [p.changesBefore],
    },
  ];
}

// ---- row mappers (DB -> core types). Stored JSON was produced by our validators, so parse is trusted. ----
type Rec = Record<string, unknown>;
const num = (v: unknown) => Number(v);

export const toStoredRow = (r: Rec): StoredRow => ({
  table: r.table_name as SyncTable, id: String(r.id), row: JSON.parse(String(r.row_json)) as WireRow,
  serverVersion: num(r.server_version), serverUpdatedAt: num(r.server_updated_at), editedAt: num(r.edited_at),
  deviceId: String(r.device_id), seq: num(r.seq),
});
export const toIdempotency = (r: Rec): IdempotencyRecord => ({
  key: String(r.key), result: JSON.parse(String(r.result_json)) as PushResultItem,
  payloadHash: typeof r.payload_hash === 'string' ? r.payload_hash : null,
});
export const toPulledRow = (r: Rec): PulledRow => ({
  table: r.table_name as SyncTable, id: String(r.id), row: JSON.parse(String(r.row_json)) as WireRow,
  serverVersion: num(r.server_version), seq: num(r.seq),
});
export const toNotice = (r: Rec): StoredNotice => ({
  id: num(r.id), table: r.table_name as SyncTable, rowId: String(r.row_id), at: num(r.created_at), message: String(r.message),
});

/** Maps SQLite constraint failures from a commit (guard CHECK, unique keys) to a retryable race. */
export function mapCommitError(e: unknown): unknown {
  const msgs: string[] = [];
  let cur: unknown = e;
  // Duck-typed on purpose: `instanceof Error` is false for errors created in another realm
  // (native addons shared across jest module registries, some runtimes' driver errors).
  for (let i = 0; i < 3 && typeof cur === 'object' && cur !== null; i++) {
    const { message, cause } = cur as { message?: unknown; cause?: unknown };
    if (typeof message === 'string') msgs.push(message);
    cur = cause;
  }
  return msgs.some((m) => /UNIQUE constraint failed|CHECK constraint failed/.test(m))
    ? new ConcurrentWriteError()
    : e;
}
