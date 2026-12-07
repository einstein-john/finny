import Database from 'better-sqlite3';
import type { SqlDb, SqlParam } from '../../contracts/db';

/** In-memory better-sqlite3 adapter for unit tests (foreign keys ON). */
export function openMemoryDb(): SqlDb {
  const raw = new Database(':memory:');
  raw.pragma('foreign_keys = ON');
  let depth = 0;
  return {
    run: (sql, params = []) => ({ changes: raw.prepare(sql).run(...params).changes }),
    all: <T,>(sql: string, params: SqlParam[] = []) => raw.prepare(sql).all(...params) as T[],
    get: <T,>(sql: string, params: SqlParam[] = []) => raw.prepare(sql).get(...params) as T | undefined,
    transaction<T>(fn: () => T): T {
      if (depth > 0) return fn(); // re-entrant: join outer transaction
      raw.exec('BEGIN');
      depth++;
      try {
        const r = fn();
        raw.exec('COMMIT');
        return r;
      } catch (e) {
        raw.exec('ROLLBACK');
        throw e;
      } finally {
        depth--;
      }
    },
    close: () => { raw.close(); },
  };
}
