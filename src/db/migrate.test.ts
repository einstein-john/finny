import { describe, it, expect } from '@jest/globals';
import { migrate } from './migrate';
import { MIGRATIONS } from './migrations';
import { openMemoryDb } from './testing/betterSqliteAdapter';

const tables = (db: ReturnType<typeof openMemoryDb>) =>
  db.all<{ name: string }>("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name").map((r) => r.name);

describe('migrate', () => {
  it('creates all tables and is idempotent', () => {
    const db = openMemoryDb();
    migrate(db);
    migrate(db);
    expect(tables(db)).toEqual([
      'accounts', 'app_settings', 'budgets', 'categories', 'chat_messages', 'chat_sessions', 'exchange_rates',
      'llm_models', 'outbox', 'receipts', 'recurring_occurrences', 'recurring_rules', 'schema_migrations',
      'sync_state', 'transaction_items', 'transactions',
    ]);
    expect(db.all('SELECT * FROM schema_migrations')).toHaveLength(MIGRATIONS.length);
    expect(db.all('SELECT * FROM sync_state')).toHaveLength(1);
  });

  it('applies only new migrations and never re-runs applied ones', () => {
    const db = openMemoryDb();
    migrate(db);
    const extra = { version: 999, name: 'extra', sql: 'CREATE TABLE extra_t (id INTEGER PRIMARY KEY);\n' };
    migrate(db, [...MIGRATIONS, extra]);
    migrate(db, [...MIGRATIONS, extra]);
    expect(tables(db)).toContain('extra_t');
  });

  it('rolls back a failing migration entirely', () => {
    const db = openMemoryDb();
    migrate(db);
    const bad = { version: 50, name: 'bad', sql: 'CREATE TABLE ok_t (id INTEGER);\nCREATE TABLE ok_t (id INTEGER);\n' };
    expect(() => migrate(db, [...MIGRATIONS, bad])).toThrow();
    expect(tables(db)).not.toContain('ok_t');
    expect(db.get('SELECT 1 AS x FROM schema_migrations WHERE version = 50')).toBeUndefined();
  });

  it('rejects duplicate versions', () => {
    const db = openMemoryDb();
    expect(() => migrate(db, [MIGRATIONS[0], MIGRATIONS[0]])).toThrow(/Duplicate/);
  });

  it('enforces constraints', () => {
    const db = openMemoryDb();
    migrate(db);
    db.run("INSERT INTO accounts (id,name,type,currency,created_at,updated_at) VALUES ('a','A','cash','USD',1,1)");
    const ins = (amt: number, acc = 'a') => db.run(
      `INSERT INTO transactions (id,account_id,kind,amount_minor,currency,occurred_on,source,created_at,updated_at)
       VALUES ('t${amt}${acc}',?,'expense',?,'USD','2024-01-01','manual',1,1)`, [acc, amt]);
    expect(() => ins(0)).toThrow();
    expect(() => ins(-5)).toThrow();
    expect(() => ins(5, 'missing')).toThrow(); // FK
    expect(ins(5).changes).toBe(1);
    // registry-managed enums have no CHECK: unknown future codes are storable
    expect(db.run("INSERT INTO accounts (id,name,type,currency,created_at,updated_at) VALUES ('b','B','crypto','USD',1,1)").changes).toBe(1);
    expect(() => db.run("INSERT INTO accounts (id,name,type,currency,created_at,updated_at,sync_status) VALUES ('c','C','cash','USD',1,1,'bogus')")).toThrow();
    expect(() => db.run("INSERT INTO sync_state (id) VALUES (2)")).toThrow();
    expect(() => db.run("INSERT INTO outbox (entity,record_id,operation,payload_json,idempotency_key,created_at) VALUES ('x','1','upsert','{}','k',1)")).toThrow();
  });
});
