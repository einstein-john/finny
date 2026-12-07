import { describe, it, expect } from '@jest/globals';
import { migrate } from './migrate';
import { MIGRATIONS } from './migrations';
import { openMemoryDb } from './testing/betterSqliteAdapter';

type Db = ReturnType<typeof openMemoryDb>;
const cols = (db: Db, t: string) => db.all<{ name: string; notnull: number; dflt_value: string | null }>(`SELECT * FROM pragma_table_info('${t}')`);
const colNames = (db: Db, t: string) => cols(db, t).map((c) => c.name);
const SYNCED = ['accounts', 'categories', 'transactions', 'transaction_items', 'budgets', 'receipts', 'chat_sessions', 'chat_messages',
  'recurring_rules', 'recurring_occurrences'];

describe('migration v2', () => {
  it('upgrades a populated v1 database without touching data, and is idempotent', () => {
    const db = openMemoryDb();
    migrate(db, MIGRATIONS.filter((m) => m.version === 1));
    db.run("INSERT INTO accounts (id,name,type,currency,created_at,updated_at) VALUES ('a','A','cash','USD',1,1)");
    db.run("INSERT INTO transactions (id,account_id,kind,amount_minor,currency,occurred_on,source,created_at,updated_at) VALUES ('t','a','expense',500,'USD','2024-01-01','manual',1,1)");
    migrate(db);
    migrate(db);
    expect(db.all('SELECT version FROM schema_migrations ORDER BY version')).toEqual([{ version: 1 }, { version: 2 }]);
    expect(db.get('SELECT amount_minor, account_amount_minor, to_account_id, to_amount_minor, base_version FROM transactions WHERE id = ?', ['t']))
      .toEqual({ amount_minor: 500, account_amount_minor: null, to_account_id: null, to_amount_minor: null, base_version: 0 });
  });

  it('adds base_version INTEGER NOT NULL DEFAULT 0 to every synced table', () => {
    const db = openMemoryDb();
    migrate(db);
    for (const t of SYNCED) {
      const c = cols(db, t).find((x) => x.name === 'base_version');
      expect({ t, c: c && { notnull: c.notnull, dflt: c.dflt_value } }).toEqual({ t, c: { notnull: 1, dflt: '0' } });
    }
  });

  it('adds sync_state clock columns (nullable) and keeps the single row', () => {
    const db = openMemoryDb();
    migrate(db);
    expect(colNames(db, 'sync_state')).toEqual(expect.arrayContaining(['clock_offset_ms', 'clock_offset_at']));
    expect(db.get('SELECT clock_offset_ms, clock_offset_at FROM sync_state')).toEqual({ clock_offset_ms: null, clock_offset_at: null });
  });

  it('creates recurring_rules / occurrences with every ADR-016 column and defaults', () => {
    const db = openMemoryDb();
    migrate(db);
    expect(colNames(db, 'recurring_rules')).toEqual(expect.arrayContaining([
      'id', 'kind', 'account_id', 'to_account_id', 'category_id', 'amount_minor', 'currency', 'account_amount_minor', 'to_amount_minor',
      'merchant', 'note', 'frequency', 'interval', 'start_on', 'end_on', 'auto_post', 'is_active',
      'created_at', 'updated_at', 'deleted_at', 'sync_status', 'base_version']));
    expect(colNames(db, 'recurring_occurrences')).toEqual(expect.arrayContaining([
      'id', 'rule_id', 'due_on', 'status', 'transaction_id', 'created_at', 'updated_at', 'deleted_at', 'sync_status', 'base_version']));
    db.run("INSERT INTO accounts (id,name,type,currency,created_at,updated_at) VALUES ('a','A','cash','USD',1,1)");
    db.run("INSERT INTO recurring_rules (id,kind,account_id,amount_minor,currency,frequency,start_on,created_at,updated_at) VALUES ('r','expense','a',100,'USD','monthly','2024-01-31',1,1)");
    expect(db.get('SELECT "interval" AS i, auto_post, is_active, base_version FROM recurring_rules')).toEqual({ i: 1, auto_post: 0, is_active: 1, base_version: 0 });
    db.run("INSERT INTO recurring_occurrences (id,rule_id,due_on,created_at,updated_at) VALUES ('o','r','2024-01-31',1,1)");
    expect(db.get<{ status: string }>('SELECT status FROM recurring_occurrences')!.status).toBe('pending');
  });

  it('enforces the new constraints', () => {
    const db = openMemoryDb();
    migrate(db);
    db.run("INSERT INTO accounts (id,name,type,currency,created_at,updated_at) VALUES ('a','A','cash','USD',1,1)");
    db.run("INSERT INTO accounts (id,name,type,currency,created_at,updated_at) VALUES ('b','B','cash','EUR',1,1)");
    const tx = (extra: string, vals: (string | number | null)[]) => db.run(
      `INSERT INTO transactions (id,account_id,kind,amount_minor,currency,occurred_on,source,created_at,updated_at${extra})
       VALUES ('x'||abs(random()),'a','expense',5,'USD','2024-01-01','manual',1,1${vals.map(() => ',?').join('')})`, vals);
    expect(() => tx(',account_amount_minor', [0])).toThrow();
    expect(() => tx(',to_amount_minor', [-1])).toThrow();
    expect(() => tx(',to_account_id', ['missing'])).toThrow(); // FK
    expect(tx(',account_amount_minor,to_account_id,to_amount_minor', [10, 'b', 20]).changes).toBe(1);
    const rule = (amt: number, interval: number, auto = 0) => db.run(
      `INSERT INTO recurring_rules (id,kind,account_id,amount_minor,currency,frequency,"interval",start_on,auto_post,created_at,updated_at)
       VALUES ('r'||abs(random()),'expense','a',?,'USD','daily',?,'2024-01-01',?,1,1)`, [amt, interval, auto]);
    expect(() => rule(0, 1)).toThrow();
    expect(() => rule(5, 0)).toThrow();
    expect(() => rule(5, 1, 2)).toThrow();
    expect(rule(5, 3).changes).toBe(1);
    // registry-managed enum columns have no CHECK: unknown future codes are storable
    expect(db.run("INSERT INTO recurring_rules (id,kind,account_id,amount_minor,currency,frequency,start_on,created_at,updated_at) VALUES ('rz','future_kind','a',5,'USD','fortnightly','2024-01-01',1,1)").changes).toBe(1);
    expect(() => db.run("INSERT INTO recurring_occurrences (id,rule_id,due_on,created_at,updated_at) VALUES ('o1','nope','2024-01-01',1,1)")).toThrow();
    db.run("INSERT INTO recurring_occurrences (id,rule_id,due_on,created_at,updated_at) VALUES ('o2','rz','2024-01-01',1,1)");
    expect(() => db.run("INSERT INTO recurring_occurrences (id,rule_id,due_on,created_at,updated_at) VALUES ('o3','rz','2024-01-01',1,1)")).toThrow(); // one live occurrence per rule/day
  });

  it('exchange_rates: composite PK allows provider+manual for one pair, rejects duplicates', () => {
    const db = openMemoryDb();
    migrate(db);
    const ins = (src: string) => db.run("INSERT INTO exchange_rates (base,quote,rate,rate_date,fetched_at,source) VALUES ('USD','EUR','0.9','2024-01-01',1,?)", [src]);
    ins('provider');
    ins('manual');
    expect(() => ins('provider')).toThrow();
    expect(() => db.run("INSERT INTO exchange_rates (base,quote,rate,rate_date,source) VALUES ('USD','GBP','0.8','2024-01-01','provider')")).toThrow(); // fetched_at required
  });

  it('llm_models has the ADR-000 columns, defaults and nullable download fields', () => {
    const db = openMemoryDb();
    migrate(db);
    expect(colNames(db, 'llm_models')).toEqual(['id', 'name', 'runtime', 'size_bytes', 'source_url', 'checksum', 'local_path', 'status', 'is_active', 'created_at', 'downloaded_at']);
    db.run("INSERT INTO llm_models (id,name,runtime,status,created_at) VALUES ('m','Qwen','executorch','downloading',1)");
    expect(db.get('SELECT is_active, downloaded_at, size_bytes FROM llm_models')).toEqual({ is_active: 0, downloaded_at: null, size_bytes: null });
    expect(() => db.run("INSERT INTO llm_models (id,name,runtime,status,is_active,created_at) VALUES ('m2','x','llama_rn','ready',2,1)")).toThrow();
    expect(() => db.run("INSERT INTO llm_models (id,runtime,status,created_at) VALUES ('m3','llama_rn','ready',1)")).toThrow(); // name required
  });

  it('creates lookup indexes for transfers and recurring', () => {
    const db = openMemoryDb();
    migrate(db);
    const idx = db.all<{ name: string }>("SELECT name FROM sqlite_master WHERE type='index'").map((r) => r.name);
    expect(idx).toEqual(expect.arrayContaining(['idx_tx_to_account', 'idx_rules_active', 'idx_occ_pending', 'uq_occurrence_rule_due', 'idx_occ_tx']));
  });

  it('does not edit v1: its SQL is unchanged by v2 (v2 is a separate, later migration)', () => {
    expect(MIGRATIONS.map((m) => m.version)).toEqual([1, 2]);
    expect(MIGRATIONS[0].sql).not.toContain('base_version');
  });

  it('rolls v2 back entirely when it fails midway (atomic)', () => {
    const db = openMemoryDb();
    migrate(db, [MIGRATIONS[0]]);
    const broken = { ...MIGRATIONS[1], sql: MIGRATIONS[1].sql + '\nCREATE TABLE accounts (id TEXT);\n' };
    expect(() => migrate(db, [MIGRATIONS[0], broken])).toThrow();
    expect(colNames(db, 'transactions')).not.toContain('account_amount_minor');
    expect(db.all("SELECT 1 FROM sqlite_master WHERE name = 'recurring_rules'")).toHaveLength(0);
    migrate(db); // the real v2 still applies afterwards
    expect(colNames(db, 'transactions')).toContain('account_amount_minor');
  });
});
