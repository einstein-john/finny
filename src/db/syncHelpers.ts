import type { SqlDb, SqlParam } from '../contracts/db';
import { SYNC_TABLES, type SyncTable, type WireRow } from '../contracts/sync';
import { epochInsertKey, upsertOutbox } from './outbox';

/**
 * Local -> account migration (ADR-007): marks every live row of every synced table as pending and queues an
 * 'insert' outbox row for each. Key = record id, or `${id}:e${epoch}:insert` when a sync epoch is given (the
 * account manager always passes one, so re-queued rows never reuse an earlier insert key). Idempotent: re-running
 * with the same epoch collapses onto the same keys.
 * `now` is only used for the outbox created_at stamp. Returns how many rows were queued.
 */
export function markAllPending(db: SqlDb, now: () => number = Date.now, epoch?: number): number {
  return db.transaction(() => {
    let n = 0;
    for (const table of SYNC_TABLES) {
      const rows = db.all<{ id: string; base_version: number }>(
        `SELECT id, base_version FROM ${table} WHERE deleted_at IS NULL ORDER BY created_at, rowid`);
      for (const r of rows) {
        db.run(`UPDATE ${table} SET sync_status = 'pending' WHERE id = ?`, [r.id]);
        const row = db.get(`SELECT * FROM ${table} WHERE id = ?`, [r.id]);
        upsertOutbox(db, {
          entity: table, recordId: r.id, operation: 'insert', payload: row, baseVersion: r.base_version, createdAt: now(),
          ...(epoch === undefined ? {} : { idempotencyKey: epochInsertKey(r.id, epoch) }),
        });
        n++;
      }
    }
    return n;
  });
}

const NOT_WRITABLE = new Set(['sync_status', 'base_version']);

/**
 * Writes a server (canonical) row locally WITHOUT creating an outbox row: sets base_version = serverVersion and
 * sync_status = 'synced'. Columns come from the wire row but only those that exist locally are written (names are
 * checked against the table, never interpolated from input), so a newer server cannot break an older app.
 * Foreign keys are deferred to commit so a pull batch may deliver children before parents.
 */
export function applyCanonical(db: SqlDb, table: SyncTable, id: string, row: WireRow, serverVersion: number): void {
  if (!(SYNC_TABLES as readonly string[]).includes(table)) throw new Error(`Not a synced table: ${String(table)}`);
  if (typeof id !== 'string' || id === '') throw new Error('Invalid id');
  if (!Number.isSafeInteger(serverVersion) || serverVersion < 1) throw new Error('serverVersion must be a positive integer');
  if (row.id !== undefined && row.id !== id) throw new Error('Row id does not match');
  db.transaction(() => {
    const local = new Set(db.all<{ name: string }>(`SELECT name FROM pragma_table_info('${table}')`).map((c) => c.name));
    const cols = Object.keys(row).filter((k) => local.has(k) && k !== 'id' && !NOT_WRITABLE.has(k));
    const names = ['id', ...cols, 'base_version', 'sync_status'];
    const params: SqlParam[] = [id, ...cols.map((k) => row[k]), serverVersion, 'synced'];
    const sets = [...cols, 'base_version', 'sync_status'].map((c) => `${c} = excluded.${c}`).join(', ');
    db.run('PRAGMA defer_foreign_keys = ON');
    db.run(
      `INSERT INTO ${table} (${names.join(', ')}) VALUES (${names.map(() => '?').join(', ')})
       ON CONFLICT(id) DO UPDATE SET ${sets}`,
      params);
  });
}
