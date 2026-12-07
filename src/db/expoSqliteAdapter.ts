import { openDatabaseSync } from 'expo-sqlite';
import type { SqlDb, SqlParam } from '../contracts/db';

/** Opens the SQLCipher database with a 64-hex-char key. Cannot run in the unit-test sandbox. */
export function openEncryptedDb(name: string, keyHex: string): SqlDb {
  if (!/^[0-9a-f]{64}$/.test(keyHex)) throw new Error('Invalid database key format'); // injection guard
  const raw = openDatabaseSync(name);
  raw.execSync(`PRAGMA key = "x'${keyHex}'"`); // must be the first statement
  raw.getFirstSync('SELECT count(*) FROM sqlite_master'); // throws if the key is wrong
  raw.execSync('PRAGMA foreign_keys = ON');
  let depth = 0;
  return {
    run: (sql, params = []) => ({ changes: raw.runSync(sql, params as SqlParam[]).changes }),
    all: <T,>(sql: string, params: SqlParam[] = []) => raw.getAllSync<T>(sql, params),
    get: <T,>(sql: string, params: SqlParam[] = []) => raw.getFirstSync<T>(sql, params) ?? undefined,
    transaction<T>(fn: () => T): T {
      if (depth > 0) return fn(); // re-entrant: join outer transaction
      raw.execSync('BEGIN');
      depth++;
      try {
        const r = fn();
        raw.execSync('COMMIT');
        return r;
      } catch (e) {
        raw.execSync('ROLLBACK');
        throw e;
      } finally {
        depth--;
      }
    },
    close: () => raw.closeSync(),
  };
}
