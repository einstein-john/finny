import { describe, expect, it } from '@jest/globals';
import { jest } from '@jest/globals';
jest.setTimeout(30_000); // scrypt N=2^17 (~1 s per derive) on encrypted cases
import { randomBytes as nodeRandom } from 'crypto';
import { BackupError, type BackupDocument } from '../contracts/backup';
import type { SqlDb } from '../contracts/db';
import { migrate } from '../db/migrate';
import { openMemoryDb } from '../db/testing/betterSqliteAdapter';
import { createServices } from '../services';
import { createBackupService } from './backupService';
import { COLUMNS } from './schema';

const rnd = (n: number) => new Uint8Array(nodeRandom(n));
const dec = new TextDecoder();
const enc = new TextEncoder();

function world(t0 = 1_700_000_000_000) {
  const db = openMemoryDb();
  migrate(db);
  const clock = { t: t0 };
  const services = createServices(db, { now: () => clock.t });
  const backup = createBackupService({ db, randomBytes: rnd, now: () => clock.t, appVersion: '1.0.0-test' });
  return { db, clock, services, backup };
}

function seed(w: ReturnType<typeof world>) {
  const { services: s, db } = w;
  const usd = s.accounts.create({ name: 'Main', type: 'bank', currency: 'USD', openingBalanceMinor: 100_00 });
  const eur = s.accounts.create({ name: 'Euro', type: 'cash', currency: 'EUR' });
  const jpy = s.accounts.create({ name: 'Yen', type: 'cash', currency: 'JPY' });
  const food = s.categories.create({ name: 'Food', kind: 'expense' });
  const sub = s.categories.create({ name: 'Groceries', kind: 'expense', parentId: food.id });
  const exp = s.transactions.create({
    accountId: usd.id, categoryId: sub.id, kind: 'expense', amountMinor: 12_34, occurredOn: '2026-03-02',
    merchant: 'Shop, "Big" Ltd', note: 'multi\nline', source: 'manual' });
  if (!exp.ok) throw new Error('seed');
  const fx = s.transactions.create({
    accountId: usd.id, kind: 'expense', amountMinor: 20_00, currency: 'EUR', accountAmountMinor: 22_00,
    occurredOn: '2026-03-03', source: 'manual', merchant: '=HYPERLINK("http://x")' });
  if (!fx.ok) throw new Error('seed');
  const tr = s.transactions.createTransfer({ accountId: usd.id, toAccountId: jpy.id, amountMinor: 10_00, toAmountMinor: 1500, occurredOn: '2026-03-04', source: 'manual' });
  if (!tr.ok) throw new Error('seed');
  s.budgets.set(sub.id, '2026-03-01', 50_00, 'USD');
  s.settings.set('ui_language', 'tr');
  s.settings.set('default_currency', 'EUR');
  db.run(
    `INSERT INTO recurring_rules (id, kind, account_id, amount_minor, currency, frequency, "interval", start_on, created_at, updated_at)
     VALUES ('9a1b2c3d-0000-4000-8000-000000000001', 'expense', ?, 500, 'USD', 'monthly', 1, '2026-01-01', 1, 1)`, [usd.id]);
  db.run(
    `INSERT INTO recurring_occurrences (id, rule_id, due_on, created_at, updated_at)
     VALUES ('9a1b2c3d-0000-4000-8000-000000000002', '9a1b2c3d-0000-4000-8000-000000000001', '2026-02-01', 1, 1)`);
  return { usd, eur, jpy, food, sub, exp: exp.transaction, fx: fx.transaction, tr: tr.transaction };
}

/** Normalised dump of user data, independent of sync columns. */
function dump(db: SqlDb, skipUpdated = false) {
  const out: Record<string, unknown[]> = {};
  for (const [t, cols] of Object.entries(COLUMNS)) {
    out[t] = db.all(`SELECT ${cols.filter((c) => !(skipUpdated && c === 'updated_at')).map((c) => `"${c}"`).join(',')} FROM ${t} WHERE deleted_at IS NULL ORDER BY id`);
  }
  out.settings = db.all("SELECT key, value_json FROM app_settings WHERE key IN ('ui_language','default_currency') ORDER BY key");
  return out;
}

const plain = (doc: BackupDocument) => enc.encode(JSON.stringify(doc));
const ackOpts = { acknowledgeUnencrypted: true } as const;
const codeOf = async (p: Promise<unknown> | (() => unknown)) => {
  try { await (typeof p === 'function' ? p() : p); } catch (e) { return e instanceof BackupError ? e.code : 'other'; }
  return 'none';
};

describe('export', () => {
  it('requires acknowledgeUnencrypted for plain export and CSV', async () => {
    const w = world(); seed(w);
    expect(await codeOf(w.backup.exportBackup())).toBe('unencrypted_not_acknowledged');
    expect(await codeOf(w.backup.exportBackup({ acknowledgeUnencrypted: false }))).toBe('unencrypted_not_acknowledged');
    expect(await codeOf(() => w.backup.exportTransactionsCsv({ acknowledgeUnencrypted: false }))).toBe('unencrypted_not_acknowledged');
    expect((await w.backup.exportBackup(ackOpts)).encrypted).toBe(false);
  });

  it('allowlist excludes secrets and non-user tables', async () => {
    const w = world(); seed(w);
    for (const [k, v] of [['finny.pin.record', 'PINHASH-SECRET'], ['finny.db.key', 'DBKEY-SECRET'], ['device_id', 'DEVICE-SECRET'],
      ['finny.pin.attempts', 'LOCKOUT-SECRET'], ['auth_token', 'TOKEN-SECRET'], ['rates_cache', 'RATES-SECRET']]) {
      w.services.settings.set(k, v);
    }
    w.db.run("INSERT INTO exchange_rates (base, quote, rate, rate_date, fetched_at, source) VALUES ('USD','EUR','0.9','2026-01-01',1,'provider')");
    w.db.run("INSERT INTO chat_sessions (id, title, created_at, updated_at) VALUES ('c1','CHAT-SECRET',1,1)");
    const r = await w.backup.exportBackup(ackOpts);
    const text = dec.decode(r.bytes);
    for (const s of ['SECRET', 'finny.pin', 'finny.db', 'exchange_rates', 'chat_sessions', 'outbox', 'sync_state', 'sync_status', 'base_version']) {
      expect(text).not.toContain(s);
    }
    const doc = JSON.parse(text) as BackupDocument;
    expect(doc.tables.app_settings.map((x) => x.key).sort()).toEqual(['default_currency', 'ui_language']);
    expect(doc.includes).toEqual({ receiptImages: false, chatHistory: false });
    expect(doc.format).toBe('finny-backup');
  });

  it('excludes soft-deleted rows', async () => {
    const w = world(); const d = seed(w);
    w.services.transactions.softDelete(d.exp.id);
    const doc = JSON.parse(dec.decode((await w.backup.exportBackup(ackOpts)).bytes)) as BackupDocument;
    expect(doc.tables.transactions.map((t) => t.id)).not.toContain(d.exp.id);
  });
});

describe('round trip', () => {
  it('export -> import into a fresh DB equals original (multi-currency, transfers, settings)', async () => {
    const a = world(); const d = seed(a);
    const exp = await a.backup.exportBackup(ackOpts);
    const b = world();
    const pv = await b.backup.previewImport(exp.bytes);
    expect(pv.blocking).toEqual([]);
    expect(b.db.get('SELECT COUNT(*) AS n FROM accounts')).toEqual({ n: 0 }); // preview wrote nothing
    const res = b.backup.applyImport(pv, { mode: 'merge' });
    expect(dump(b.db)).toEqual(dump(a.db));
    const tr = b.services.transactions.get(d.tr.id)!;
    expect(tr.toAccountId).toBe(d.jpy.id);
    expect(tr.toAmountMinor).toBe(1500);
    const fx = b.services.transactions.get(d.fx.id)!;
    expect([fx.currency, fx.amountMinor, fx.accountAmountMinor]).toEqual(['EUR', 2000, 2200]);
    expect(b.services.accounts.balanceMinor(d.usd.id)).toBe(a.services.accounts.balanceMinor(d.usd.id));
    expect(res.outboxQueued).toBeGreaterThan(0);
  });

  it('writes pending outbox rows and pending sync_status for imported rows', async () => {
    const a = world(); seed(a);
    const b = world();
    const res = b.backup.applyImport(await b.backup.previewImport((await a.backup.exportBackup(ackOpts)).bytes), { mode: 'merge' });
    const rows = b.db.all<{ entity: string; operation: string; status: string }>('SELECT entity, operation, status FROM outbox');
    expect(rows.length).toBe(res.outboxQueued);
    expect(rows.every((r) => r.status === 'pending' && r.operation === 'insert')).toBe(true);
    const entities = new Set(rows.map((r) => r.entity));
    for (const e of ['accounts', 'categories', 'transactions', 'budgets', 'recurring_rules', 'recurring_occurrences', 'app_settings']) expect(entities.has(e)).toBe(true);
    expect(b.db.get("SELECT COUNT(*) AS n FROM accounts WHERE sync_status <> 'pending'")).toEqual({ n: 0 });
  });

  it('encrypted round trip, wrong passphrase, tamper, truncation', async () => {
    const a = world(); seed(a);
    const exp = await a.backup.exportBackup({ passphrase: 'correct horse battery' });
    expect(exp.encrypted).toBe(true);
    expect(dec.decode(exp.bytes)).not.toContain('Main');
    expect(Array.from(exp.bytes.subarray(0, 4))).toEqual([0x46, 0x4e, 0x59, 0x42]);
    const b = world();
    expect(await codeOf(b.backup.previewImport(exp.bytes))).toBe('passphrase_required');
    expect(await codeOf(b.backup.previewImport(exp.bytes, 'wrong passphrase!'))).toBe('decrypt_failed');
    const pv = await b.backup.previewImport(exp.bytes, 'correct horse battery');
    b.backup.applyImport(pv, { mode: 'merge' });
    expect(dump(b.db)).toEqual(dump(a.db));
    for (const idx of [5, 8, 12, 30, exp.bytes.length - 1, exp.bytes.length - 20]) { // header params, salt, nonce, ciphertext, tag
      const t = exp.bytes.slice(); t[idx] ^= 0x01;
      expect(await codeOf(b.backup.previewImport(t, 'correct horse battery'))).toBe('decrypt_failed');
    }
    expect(await codeOf(b.backup.previewImport(exp.bytes.slice(0, exp.bytes.length - 5), 'correct horse battery'))).toBe('decrypt_failed');
    expect(await codeOf(b.backup.previewImport(exp.bytes.slice(0, 20), 'correct horse battery'))).toBe('decrypt_failed');
  });

  it('uses fresh salt/nonce per export and rejects weak passphrases', async () => {
    const a = world(); seed(a);
    const [x, y] = [await a.backup.exportBackup({ passphrase: 'passphrase-123' }), await a.backup.exportBackup({ passphrase: 'passphrase-123' })];
    expect(Buffer.from(x.bytes.subarray(9, 37)).equals(Buffer.from(y.bytes.subarray(9, 37)))).toBe(false);
    expect(await codeOf(a.backup.exportBackup({ passphrase: 'short' }))).toBe('weak_passphrase');
  });
});

describe('import validation', () => {
  const mutate = async (fn: (doc: BackupDocument) => void, refreshChecksum = true) => {
    const a = world(); seed(a);
    const doc = JSON.parse(dec.decode((await a.backup.exportBackup(ackOpts)).bytes)) as BackupDocument;
    fn(doc);
    if (refreshChecksum) {
      const { sha256 } = await import('@noble/hashes/sha2.js');
      const { bytesToHex } = await import('@noble/hashes/utils.js');
      doc.checksum = bytesToHex(sha256(enc.encode(JSON.stringify(doc.tables))));
    }
    return { a, doc, bytes: plain(doc) };
  };
  const preview = (bytes: Uint8Array) => world().backup.previewImport(bytes);

  it('rejects oversize, malformed and non-backup input', async () => {
    expect(await codeOf(preview(new Uint8Array(50 * 1024 * 1024 + 1)))).toBe('file_too_large');
    expect(await codeOf(preview(enc.encode('not json')))).toBe('invalid_file');
    expect(await codeOf(preview(enc.encode('{"a":1}')))).toBe('invalid_file');
    expect(await codeOf(preview(new Uint8Array([0xff, 0xfe, 0x00])))).toBe('invalid_file');
  });

  it('rejects checksum mismatch, newer/older schema, unknown version', async () => {
    const m = await mutate((d) => { d.tables.accounts[0].name = 'Tampered'; }, false);
    expect(await codeOf(preview(m.bytes))).toBe('invalid_file');
    expect(await codeOf(preview((await mutate((d) => { d.schemaVersion = 99; })).bytes))).toBe('unsupported_version');
    expect(await codeOf(preview((await mutate((d) => { d.schemaVersion = 1; })).bytes))).toBe('unsupported_version');
    expect(await codeOf(preview((await mutate((d) => { (d as unknown as { version: number }).version = 2; })).bytes))).toBe('unsupported_version');
  });

  it('rejects unknown tables, unknown columns and forbidden settings', async () => {
    expect(await codeOf(preview((await mutate((d) => { (d.tables as Record<string, unknown>).outbox = []; })).bytes))).toBe('validation_failed');
    expect(await codeOf(preview((await mutate((d) => { (d.tables.accounts[0] as Record<string, unknown>).sync_status = 'synced'; })).bytes))).toBe('validation_failed');
    expect(await codeOf(preview((await mutate((d) => { d.tables.app_settings.push({ key: 'finny.pin.record', value_json: '"x"', updated_at: 1 }); })).bytes))).toBe('validation_failed');
    expect(await codeOf(preview((await mutate((d) => { delete (d.tables as Record<string, unknown>).budgets; })).bytes))).toBe('validation_failed');
  });

  it.each<[string, (d: BackupDocument) => void]>([
    ['float amount', (d) => { d.tables.transactions[0].amount_minor = 12.5; }],
    ['zero amount', (d) => { d.tables.transactions[0].amount_minor = 0; }],
    ['unknown enum', (d) => { d.tables.accounts[0].type = 'bitcoin'; }],
    ['bad currency', (d) => { d.tables.accounts[0].currency = 'XXX'; }],
    ['non-uuid id', (d) => { d.tables.accounts[0].id = 'id-1'; }],
    ['bad date', (d) => { d.tables.transactions[0].occurred_on = '2026-02-30'; }],
    ['dangling FK', (d) => { d.tables.transactions[0].account_id = '11111111-1111-4111-8111-111111111111'; }],
    ['duplicate id', (d) => { d.tables.accounts.push({ ...d.tables.accounts[0] }); }],
    ['non-first-of-month budget', (d) => { d.tables.budgets[0].period_start = '2026-03-02'; }],
    ['fx without account amount', (d) => { const t = d.tables.transactions.find((x) => x.account_amount_minor !== null)!; t.account_amount_minor = null; }],
    ['wrong value type', (d) => { (d.tables.accounts[0] as Record<string, unknown>).name = { a: 1 }; }],
  ])('rejects row-level problem: %s', async (_n, fn) => {
    const m = await mutate(fn);
    const e = await preview(m.bytes).then(() => null, (x) => x as BackupError);
    expect(e?.code).toBe('validation_failed');
    expect(e?.message).not.toContain('Main'); // generic, no file contents
  });

  it('uses the shared amount rule: JSON number exceeding safe integers is rejected', async () => {
    const m = await mutate((d) => { d.tables.transactions[0].amount_minor = 2 ** 60; });
    expect(await codeOf(preview(m.bytes))).toBe('validation_failed');
  });
});

describe('merge rules', () => {
  async function pair() {
    const a = world(); const d = seed(a);
    const bytes = (await a.backup.exportBackup(ackOpts)).bytes;
    const b = world();
    b.backup.applyImport(await b.backup.previewImport(bytes), { mode: 'merge' });
    return { a, b, d, bytes };
  }
  const merge = async (w: ReturnType<typeof world>, bytes: Uint8Array) => w.backup.applyImport(await w.backup.previewImport(bytes), { mode: 'merge' });

  it('is idempotent: re-importing the same file changes nothing and queues no outbox rows', async () => {
    const { b, bytes } = await pair();
    const before = b.db.get<{ n: number }>('SELECT COUNT(*) AS n FROM outbox')!.n;
    const r = await merge(b, bytes);
    expect(r.outboxQueued).toBe(0);
    expect(b.db.get<{ n: number }>('SELECT COUNT(*) AS n FROM outbox')!.n).toBe(before);
  });

  it('keeps the later updated_at; newer file row overwrites, newer local row is kept', async () => {
    const { a, b, d } = await pair();
    a.clock.t += 10_000; a.services.transactions.update(d.exp.id, { note: 'from file' });
    b.clock.t += 20_000; b.services.transactions.update(d.fx.id, { note: 'local newer' });
    a.clock.t += 5_000; a.services.transactions.update(d.fx.id, { note: 'file older' });
    const r = await merge(b, (await a.backup.exportBackup(ackOpts)).bytes);
    expect(b.services.transactions.get(d.exp.id)!.note).toBe('from file');
    expect(b.services.transactions.get(d.fx.id)!.note).toBe('local newer');
    expect(r.counts.transactions.update).toBe(1);
    expect(r.conflicts.some((c) => c.code === 'local_newer' && c.id === d.fx.id)).toBe(true);
    const ob = b.db.all<{ operation: string }>("SELECT operation FROM outbox WHERE record_id = ? AND operation = 'update'", [d.exp.id]);
    expect(ob.length).toBeGreaterThan(0);
  });

  it('never resurrects a soft-deleted newer local row, and skips dependants', async () => {
    const { a, b, d } = await pair();
    b.clock.t += 50_000; b.services.transactions.softDelete(d.exp.id);
    const r = await merge(b, (await a.backup.exportBackup(ackOpts)).bytes);
    expect(b.services.transactions.get(d.exp.id)).toBeUndefined();
    expect(r.conflicts.some((c) => c.id === d.exp.id)).toBe(true);
  });

  it('inserts only rows whose id is absent', async () => {
    const { a, b, d } = await pair();
    a.services.transactions.create({ accountId: d.usd.id, kind: 'income', amountMinor: 5, occurredOn: '2026-04-01', source: 'manual', confirmedNotDuplicate: true });
    const r = await merge(b, (await a.backup.exportBackup(ackOpts)).bytes);
    expect(r.counts.transactions.insert).toBe(1);
  });

  it('blocks a currency change for an account that has transactions (currency lock)', async () => {
    const { a, b, d } = await pair();
    // local device has a transaction on the Euro account; the file says that account is GBP now
    b.services.transactions.create({ accountId: d.eur.id, kind: 'expense', amountMinor: 100, occurredOn: '2026-06-01', source: 'manual' });
    a.db.run("UPDATE accounts SET currency = 'GBP', updated_at = updated_at + 1000000 WHERE id = ?", [d.eur.id]);
    const pv = await b.backup.previewImport((await a.backup.exportBackup(ackOpts)).bytes);
    expect(pv.blocking.some((x) => x.code === 'currency_locked')).toBe(true);
    expect(await codeOf(() => b.backup.applyImport(pv, { mode: 'merge' }))).toBe('blocked');
    expect(await codeOf(() => b.backup.applyImport(pv, { mode: 'replace', confirmReplace: true }))).toBe('blocked');
    expect(b.services.accounts.list().find((x) => x.id === d.eur.id)!.currency).toBe('EUR');
  });

  it('skips a budget whose (category, period) is taken by a different local live budget', async () => {
    const { a, d } = await pair();
    const b = world();
    b.services.categories.create({ name: 'x', kind: 'expense' });
    // same ids for category but local budget with a different id on the same key
    b.backup.applyImport(await b.backup.previewImport((await a.backup.exportBackup(ackOpts)).bytes), { mode: 'merge' });
    const ids = b.db.all<{ id: string }>('SELECT id FROM budgets').map((x) => x.id);
    b.db.run("UPDATE budgets SET id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'");
    const r = await b.backup.applyImport(await b.backup.previewImport((await a.backup.exportBackup(ackOpts)).bytes), { mode: 'merge' });
    expect(ids.length).toBe(1);
    expect(r.conflicts.some((c) => c.code === 'duplicate_live_row')).toBe(true);
    expect(b.db.get<{ n: number }>('SELECT COUNT(*) AS n FROM budgets WHERE deleted_at IS NULL')!.n).toBe(1);
    void d;
  });
});

describe('replace', () => {
  it('requires confirmReplace and writes nothing otherwise', async () => {
    const a = world(); seed(a);
    const b = world(); const d = seed(b);
    const pv = await b.backup.previewImport((await a.backup.exportBackup(ackOpts)).bytes, undefined, 'replace');
    expect(await codeOf(() => b.backup.applyImport(pv, { mode: 'replace' }))).toBe('confirm_replace_required');
    expect(await codeOf(() => b.backup.applyImport(pv, { mode: 'replace', confirmReplace: false }))).toBe('confirm_replace_required');
    expect(b.services.accounts.list().length).toBe(3);
    void d;
  });

  it('soft-deletes rows not in the file, returns a pre-import snapshot, queues delete outbox rows', async () => {
    const a = world(); seed(a);
    const bytes = (await a.backup.exportBackup(ackOpts)).bytes;
    const b = world(); seed(b);
    const extra = b.services.accounts.create({ name: 'Local only', type: 'cash', currency: 'USD' });
    const pv = await b.backup.previewImport(bytes, undefined, 'replace');
    expect(pv.counts.accounts.softDelete).toBeGreaterThanOrEqual(1);
    const r = b.backup.applyImport(pv, { mode: 'replace', confirmReplace: true });
    expect(b.services.accounts.list({ includeArchived: true }).some((x) => x.id === extra.id)).toBe(false);
    expect(b.db.get("SELECT deleted_at IS NOT NULL AS d FROM accounts WHERE id = ?", [extra.id])).toEqual({ d: 1 });
    expect(b.db.get("SELECT COUNT(*) AS n FROM outbox WHERE record_id = ? AND operation = 'delete'", [extra.id])).toEqual({ n: 1 });
    expect(r.snapshot).toBeDefined();
    const snapDoc = JSON.parse(dec.decode(r.snapshot!.bytes)) as BackupDocument;
    expect(snapDoc.tables.accounts.some((x) => x.id === extra.id)).toBe(true);
    // snapshot can be saved encrypted, and requires acknowledgement otherwise
    expect(await codeOf(b.backup.exportSnapshot(r.snapshot!))).toBe('unencrypted_not_acknowledged');
    const enc2 = await b.backup.exportSnapshot(r.snapshot!, { passphrase: 'snapshot-pass-1' });
    expect(enc2.encrypted).toBe(true);
    const c = world();
    c.backup.applyImport(await c.backup.previewImport(enc2.bytes, 'snapshot-pass-1'), { mode: 'merge' });
    expect(c.services.accounts.list().some((x) => x.id === extra.id)).toBe(true);
  });

  it('result equals the file contents (live rows)', async () => {
    const a = world(); seed(a);
    const b = world(); seed(b);
    b.backup.applyImport(await b.backup.previewImport((await a.backup.exportBackup(ackOpts)).bytes, undefined, 'replace'), { mode: 'replace', confirmReplace: true });
    expect(dump(b.db, true)).toEqual(dump(a.db, true)); // replace bumps updated_at of overwritten rows so they sync after the server's copy
  });
});

describe('atomicity', () => {
  it('rolls back everything when a row fails to write (all-or-nothing)', async () => {
    const a = world(); seed(a);
    const bytes = (await a.backup.exportBackup(ackOpts)).bytes;
    const b = world();
    const pv = await b.backup.previewImport(bytes);
    // Sabotage: a trigger makes the last-written table fail, after earlier tables were already written.
    b.db.run(`CREATE TRIGGER boom BEFORE INSERT ON recurring_occurrences BEGIN SELECT RAISE(ABORT, 'secret internal detail'); END`);
    let err: unknown;
    try { b.backup.applyImport(pv, { mode: 'merge' }); } catch (e) { err = e; }
    expect(err).toBeInstanceOf(BackupError);
    expect((err as BackupError).code).toBe('import_failed');
    expect((err as BackupError).message).not.toContain('secret');
    for (const t of ['accounts', 'categories', 'transactions', 'budgets', 'recurring_rules', 'outbox']) {
      expect(b.db.get<{ n: number }>(`SELECT COUNT(*) AS n FROM ${t}`)!.n).toBe(0);
    }
    expect(b.db.get<{ n: number }>('SELECT COUNT(*) AS n FROM app_settings')!.n).toBe(0);
  });

  it('replace rolls back soft-deletes too', async () => {
    const a = world(); seed(a);
    const bytes = (await a.backup.exportBackup(ackOpts)).bytes;
    const b = world(); seed(b);
    const before = dump(b.db);
    const pv = await b.backup.previewImport(bytes, undefined, 'replace');
    b.db.run(`CREATE TRIGGER boom BEFORE UPDATE ON budgets BEGIN SELECT RAISE(ABORT, 'x'); END`);
    b.db.run(`CREATE TRIGGER boom2 BEFORE INSERT ON budgets BEGIN SELECT RAISE(ABORT, 'x'); END`);
    b.db.run("UPDATE accounts SET name = name"); // no-op touch
    a.services.budgets.set(a.services.categories.list()[0]?.id ?? null, '2030-01-01', 1, 'USD');
    expect(await codeOf(() => b.backup.applyImport(pv, { mode: 'replace', confirmReplace: true }))).toBe('import_failed');
    expect(dump(b.db)).toEqual(before);
  });

  it('applyImport refuses a handle that did not come from previewImport', () => {
    const w = world();
    expect(() => w.backup.applyImport({} as never, { mode: 'merge' })).toThrow(BackupError);
  });
});

describe('CSV', () => {
  const csv = (w: ReturnType<typeof world>, bom = false) =>
    dec.decode(w.backup.exportTransactionsCsv({ acknowledgeUnencrypted: true, bom }).bytes);

  it('neutralises formula injection in free-text cells, RFC4180 quoting, decimal amounts, transfers with both sides', () => {
    const w = world(); const d = seed(w);
    w.services.transactions.create({ accountId: d.usd.id, kind: 'expense', amountMinor: 1, occurredOn: '2026-05-01', source: 'manual', merchant: '+cmd', note: '@SUM(1)' });
    w.services.transactions.create({ accountId: d.usd.id, kind: 'expense', amountMinor: 2, occurredOn: '2026-05-02', source: 'manual', merchant: '-1+1', note: 'n2' });
    w.services.transactions.create({ accountId: d.usd.id, kind: 'expense', amountMinor: 3, occurredOn: '2026-05-03', source: 'manual', merchant: 'm3', note: 'safe-note' });
    // services trim text, so write leading tab / CR directly (a restored or synced row could contain them)
    w.db.run("UPDATE transactions SET note = char(9) || 'Tab' WHERE note = 'n2'");
    w.db.run("UPDATE transactions SET merchant = char(13) || 'CR' WHERE merchant = 'm3'");
    const out = csv(w);
    expect(out).toContain("'=HYPERLINK(");
    expect(out).toContain("'+cmd");
    expect(out).toContain("'@SUM(1)");
    expect(out).toContain("'-1+1");
    expect(out).toContain("'\tTab");
    expect(out).toMatch(/"'\rCR"/);
    expect(out).not.toMatch(/(^|,)=HYPERLINK/m);
    expect(out).toContain('"Shop, ""Big"" Ltd"');
    expect(out).toContain('"multi\nline"');
    expect(out.split('\r\n')[0]).toBe('id,date,kind,account,amount,currency,account_amount,account_currency,to_account,to_amount,to_currency,category,merchant,note,source');
    expect(out).toContain(',2026-03-02,expense,Main,12.34,USD,'); // dates ISO, decimal string
    // FX expense: original EUR and account USD amount
    expect(out).toMatch(/2026-03-03,expense,Main,20\.00,EUR,22\.00,USD,/);
    // cross-currency transfer: both sides, JPY exponent 0
    expect(out).toMatch(/2026-03-04,transfer,Main,10\.00,USD,,,Yen,1500,JPY,/);
    expect(out.endsWith('\r\n')).toBe(true);
  });

  it('optional BOM, excludes soft-deleted, accounts csv', () => {
    const w = world(); const d = seed(w);
    w.services.transactions.softDelete(d.exp.id);
    expect(csv(w)).not.toContain(d.exp.id);
    const b = w.backup.exportTransactionsCsv({ acknowledgeUnencrypted: true, bom: true }).bytes;
    expect(Array.from(b.subarray(0, 3))).toEqual([0xef, 0xbb, 0xbf]);
    const plainBytes = w.backup.exportTransactionsCsv({ acknowledgeUnencrypted: true }).bytes;
    expect(plainBytes[0]).not.toBe(0xef);
    w.services.accounts.create({ name: '=evil', type: 'cash', currency: 'USD', openingBalanceMinor: -5 });
    const acc = dec.decode(w.backup.exportAccountsCsv({ acknowledgeUnencrypted: true }).bytes);
    expect(acc).toContain("'=evil");
    expect(acc).toContain(',-0.05,'); // numeric cell not prefixed
    expect(acc).toContain('Main,bank,USD,100.00,false');
  });
});
