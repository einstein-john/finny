import type { SqlDb } from '../contracts/db';
import { MIGRATIONS, type Migration } from './migrations';

/** Applies pending migrations in order, each atomically. Idempotent. */
export function migrate(db: SqlDb, migrations: readonly Migration[] = MIGRATIONS): void {
  db.run(`CREATE TABLE IF NOT EXISTS schema_migrations (
    version INTEGER PRIMARY KEY, name TEXT NOT NULL, applied_at INTEGER NOT NULL)`);
  const applied = new Set(db.all<{ version: number }>('SELECT version FROM schema_migrations').map((r) => r.version));
  const sorted = [...migrations].sort((a, b) => a.version - b.version);
  for (let i = 1; i < sorted.length; i++) {
    if (sorted[i].version === sorted[i - 1].version) throw new Error(`Duplicate migration version ${sorted[i].version}`);
  }
  for (const m of sorted) {
    if (applied.has(m.version)) continue;
    db.transaction(() => {
      for (const stmt of splitSql(m.sql)) db.run(stmt);
      db.run('INSERT INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)', [m.version, m.name, Date.now()]);
    });
  }
}

/** Splits on ';' at line ends, ignoring `--` comments. Migration SQL must not contain ';' inside string literals. */
function splitSql(sql: string): string[] {
  return sql
    .split('\n')
    .map((l) => l.replace(/--.*$/, ''))
    .join('\n')
    .split(/;\s*(?:\n|$)/)
    .map((s) => s.trim())
    .filter(Boolean);
}
