/**
 * Synchronous SQL port (ADR-001: UI -> services -> repositories -> database).
 * Two adapters implement it: expo-sqlite (app, SQLCipher) and better-sqlite3 (unit tests).
 * Sync API on purpose: both drivers support it and it makes "write + outbox row in one
 * DB transaction" (ADR-000) trivial to get right.
 */
export type SqlParam = string | number | null;

export interface SqlDb {
  run(sql: string, params?: SqlParam[]): { changes: number };
  all<T = Record<string, unknown>>(sql: string, params?: SqlParam[]): T[];
  get<T = Record<string, unknown>>(sql: string, params?: SqlParam[]): T | undefined;
  /** Runs fn inside BEGIN/COMMIT; rolls back and rethrows on error. Re-entrant calls join the outer transaction. */
  transaction<T>(fn: () => T): T;
  close(): void;
}
