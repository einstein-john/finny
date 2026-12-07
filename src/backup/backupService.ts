import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex } from '@noble/hashes/utils.js';
import type { SqlDb, SqlParam } from '../contracts/db';
import {
  BACKUP_FORMAT, BACKUP_SETTING_KEYS, BACKUP_TABLES, BACKUP_VERSION, BackupError,
  type ApplyImportOptions, type BackupDocument, type BackupRow, type BackupService, type BackupSettingRow,
  type BackupSnapshot, type BackupTable, type CsvExportOptions, type CsvResult, type ExportOptions, type ExportResult,
  type ImportIssue, type ImportMode, type ImportPreview, type ImportResult, type ImportSummary, type PreparedImport,
  type TableCounts, type TableImportCounts,
} from '../contracts/backup';
import { MIGRATIONS } from '../db/migrations';
import { upsertOutbox } from '../db/outbox';
import type { Clock, RandomBytes } from '../security/types';
import { csvDocument, decimalString, textCell } from './csv';
import { decryptBytes, encryptBytes, isEncryptedEnvelope } from './crypto';
import { COLUMNS, FKS, SETTING_ALLOWLIST, validateTables, type ValidatedTables } from './schema';

export const MAX_BACKUP_BYTES = 50 * 1024 * 1024;
/** Highest schema version this build writes and reads. Older files (below MIN) lack columns and are refused. */
export const CURRENT_SCHEMA_VERSION = Math.max(...MIGRATIONS.map((m) => m.version));
export const MIN_IMPORT_SCHEMA_VERSION = 2;

export interface BackupDeps {
  db: SqlDb;
  /** CSPRNG, the same source the security module uses (secureRandomBytes in the app, node crypto in tests). */
  randomBytes: RandomBytes;
  now?: Clock;
  appVersion: string;
}

type AllTables = BackupTable | 'app_settings';
type LocalRow = Record<string, string | number | null>;
const quote = (c: string) => `"${c}"`;
const ISSUE_CAP = 200;

const emptyCounts = (): Record<AllTables, TableImportCounts> =>
  Object.fromEntries([...BACKUP_TABLES, 'app_settings'].map((t) => [t, { insert: 0, update: 0, unchanged: 0, skipped: 0, softDelete: 0 }])) as Record<AllTables, TableImportCounts>;

interface Prepared {
  doc: BackupDocument;
  data: ValidatedTables;
}
const PREPARED = new WeakSet<object>();

interface RowAction { table: BackupTable; row: BackupRow; local: LocalRow | undefined }
interface Plan {
  summary: Omit<ImportSummary, 'mode' | 'fileCreatedAt' | 'fileAppVersion' | 'fileSchemaVersion'>;
  actions: RowAction[];
  softDeletes: { table: BackupTable; id: string; local: LocalRow }[];
  settingActions: { row: BackupSettingRow; exists: boolean }[];
}

export function createBackupService(deps: BackupDeps): BackupService {
  const { db, randomBytes, appVersion } = deps;
  const now = deps.now ?? Date.now;
  const enc = new TextEncoder();

  // ------------------------------------------------------------------ export
  function selectRows(table: BackupTable, where: string, params: SqlParam[] = []): BackupRow[] {
    return db.all<BackupRow>(`SELECT ${COLUMNS[table].map(quote).join(', ')} FROM ${table} ${where}`, params);
  }

  /** Live rows of every user table, plus any (possibly soft-deleted) parent they reference so the file is self-consistent. */
  function buildDocument(): BackupDocument {
    const rows = {} as Record<BackupTable, Map<string, BackupRow>>;
    for (const t of BACKUP_TABLES) rows[t] = new Map(selectRows(t, 'WHERE deleted_at IS NULL').map((r) => [r.id as string, r]));
    for (let changed = true; changed;) {
      changed = false;
      for (const t of BACKUP_TABLES) {
        for (const r of [...rows[t].values()]) {
          for (const [col, parent] of FKS[t]) {
            const ref = r[col];
            if (ref === null || rows[parent].has(ref as string)) continue;
            const p = selectRows(parent, 'WHERE id = ?', [ref as string])[0];
            if (p) { rows[parent].set(p.id as string, p); changed = true; }
          }
        }
      }
    }
    const sorted = (t: BackupTable) => [...rows[t].values()].sort((a, b) =>
      (a.created_at as number) - (b.created_at as number) || (a.id as string).localeCompare(b.id as string));
    const accountIds = rows.accounts;
    const settings = db.all<BackupSettingRow>(
      `SELECT key, value_json, updated_at FROM app_settings WHERE key IN (${BACKUP_SETTING_KEYS.map(() => '?').join(',')}) ORDER BY key`,
      [...BACKUP_SETTING_KEYS])
      .filter((s) => {
        if (s.key !== 'default_account_id') return true;
        try { return accountIds.has(JSON.parse(s.value_json) as string); } catch { return false; }
      });
    const tables = {
      accounts: sorted('accounts'), categories: sorted('categories'), transactions: sorted('transactions'),
      transaction_items: sorted('transaction_items'), budgets: sorted('budgets'), recurring_rules: sorted('recurring_rules'),
      recurring_occurrences: sorted('recurring_occurrences'), app_settings: settings,
    };
    return {
      format: BACKUP_FORMAT, version: BACKUP_VERSION, schemaVersion: CURRENT_SCHEMA_VERSION, createdAt: now(), appVersion,
      includes: { receiptImages: false, chatHistory: false }, tables,
      checksum: bytesToHex(sha256(enc.encode(JSON.stringify(tables)))),
    };
  }

  const countsOf = (t: BackupDocument['tables']): TableCounts =>
    Object.fromEntries([...BACKUP_TABLES, 'app_settings'].map((k) => [k, (t as Record<string, unknown[]>)[k].length])) as TableCounts;

  const stamp = (ms: number) => new Date(ms).toISOString().replace(/[-:]/g, '').replace(/\..*$/, '').replace('T', '-');

  async function seal(plain: Uint8Array, createdAt: number, counts: TableCounts, opts: ExportOptions | undefined): Promise<ExportResult> {
    const pass = opts?.passphrase;
    if (pass === undefined || pass === '') {
      if (opts?.acknowledgeUnencrypted !== true) {
        throw new BackupError('unencrypted_not_acknowledged', 'An unencrypted backup exposes all financial data; confirm to continue or set a passphrase');
      }
      return { bytes: plain, fileName: `finny-backup-${stamp(createdAt)}.json`, mimeType: 'application/json', encrypted: false, createdAt, counts };
    }
    const bytes = await encryptBytes(plain, pass, randomBytes);
    return { bytes, fileName: `finny-backup-${stamp(createdAt)}.finnybackup`, mimeType: 'application/octet-stream', encrypted: true, createdAt, counts };
  }

  // --------------------------------------------------------------------- csv
  function checkCsvOpts(opts: CsvExportOptions) {
    if (opts?.acknowledgeUnencrypted !== true) {
      throw new BackupError('unencrypted_not_acknowledged', 'A CSV export is unencrypted and exposes all listed financial data; confirm to continue');
    }
  }

  // ------------------------------------------------------------------- import
  async function parse(bytes: Uint8Array, passphrase?: string): Promise<Prepared> {
    if (!(bytes instanceof Uint8Array)) throw new BackupError('invalid_file', 'Not a Finny backup file');
    if (bytes.length > MAX_BACKUP_BYTES) throw new BackupError('file_too_large', 'Backup file is too large');
    let plain = bytes;
    if (isEncryptedEnvelope(bytes)) {
      if (passphrase === undefined || passphrase === '') throw new BackupError('passphrase_required', 'This backup is encrypted: a passphrase is required');
      plain = await decryptBytes(bytes, passphrase);
      if (plain.length > MAX_BACKUP_BYTES) throw new BackupError('file_too_large', 'Backup file is too large');
    }
    const bad = () => new BackupError('invalid_file', 'Not a valid Finny backup file');
    let doc: unknown;
    try {
      let text = new TextDecoder('utf-8', { fatal: true }).decode(plain);
      if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
      doc = JSON.parse(text);
    } catch { throw bad(); }
    if (typeof doc !== 'object' || doc === null || Array.isArray(doc)) throw bad();
    const d = doc as Record<string, unknown>;
    const keys = Object.keys(d).sort().join(',');
    if (keys !== 'appVersion,checksum,createdAt,format,includes,schemaVersion,tables,version' || d.format !== BACKUP_FORMAT) throw bad();
    if (d.version !== BACKUP_VERSION) throw new BackupError('unsupported_version', 'This backup was made by an unsupported version');
    const sv = d.schemaVersion;
    if (typeof sv !== 'number' || !Number.isSafeInteger(sv)) throw bad();
    if (sv > CURRENT_SCHEMA_VERSION) throw new BackupError('unsupported_version', 'This backup is from a newer app version; update the app first');
    if (sv < MIN_IMPORT_SCHEMA_VERSION) throw new BackupError('unsupported_version', 'This backup is from an older, unsupported app version');
    if (typeof d.createdAt !== 'number' || !Number.isSafeInteger(d.createdAt) || d.createdAt < 0) throw bad();
    if (typeof d.appVersion !== 'string' || d.appVersion.length > 64) throw bad();
    const inc = d.includes as Record<string, unknown> | null;
    if (typeof inc !== 'object' || inc === null || inc.receiptImages !== false || inc.chatHistory !== false || Object.keys(inc).length !== 2) throw bad();
    if (typeof d.checksum !== 'string' || d.checksum !== bytesToHex(sha256(enc.encode(JSON.stringify(d.tables))))) {
      throw new BackupError('invalid_file', 'The backup file is damaged (checksum mismatch)');
    }
    const v = validateTables(d.tables);
    if (!v.ok) throw new BackupError('validation_failed', 'The backup file contains invalid data', v.errors);
    return { doc: d as unknown as BackupDocument, data: v.value };
  }

  const getLocal = (t: BackupTable, id: string) => db.get<LocalRow>(`SELECT * FROM ${t} WHERE id = ?`, [id]);
  const sameContent = (t: BackupTable, a: LocalRow, b: BackupRow) => COLUMNS[t].every((c) => a[c] === b[c]);

  function plan(p: Prepared, mode: ImportMode): Plan {
    const counts = emptyCounts();
    const warnings: ImportIssue[] = [];
    const conflicts: ImportIssue[] = [];
    const blocking: ImportIssue[] = [];
    const push = (list: ImportIssue[], i: ImportIssue) => { if (list.length < ISSUE_CAP) list.push(i); };
    const actions: RowAction[] = [];
    const softDeletes: Plan['softDeletes'] = [];
    const unusable = Object.fromEntries(BACKUP_TABLES.map((t) => [t, new Set<string>()])) as Record<BackupTable, Set<string>>;

    if (mode === 'replace') {
      for (const t of BACKUP_TABLES) {
        const inFile = new Set(p.data.rows[t].map((r) => r.id as string));
        for (const l of db.all<LocalRow>(`SELECT * FROM ${t} WHERE deleted_at IS NULL`)) {
          if (!inFile.has(l.id as string)) { softDeletes.push({ table: t, id: l.id as string, local: l }); counts[t].softDelete++; }
        }
      }
    }

    for (const t of BACKUP_TABLES) {
      for (const r of p.data.rows[t]) {
        const id = r.id as string;
        const local = getLocal(t, id);
        const skip = (code: string, message: string, list = warnings) => {
          counts[t].skipped++;
          push(list, { code, table: t, id, message });
          if (!local || local.deleted_at !== null) unusable[t].add(id);
        };
        if (FKS[t].some(([col, parent]) => r[col] !== null && unusable[parent].has(r[col] as string))) {
          skip('parent_unavailable', 'Skipped: a row it depends on is deleted or was not imported');
          continue;
        }
        if (t === 'accounts' && local && local.currency !== r.currency) {
          const hasTx = db.get('SELECT 1 AS x FROM transactions WHERE account_id = ? OR to_account_id = ? LIMIT 1', [id, id]);
          const localWins = mode === 'merge' && (r.updated_at as number) <= (local.updated_at as number);
          if (hasTx || localWins) {
            push(blocking, { code: 'currency_locked', table: t, id, message: 'An account that has transactions cannot change currency' });
            continue;
          }
        }
        if (!local) {
          if (!dupLiveKey(t, r, mode)) { actions.push({ table: t, row: r, local }); counts[t].insert++; }
          else skip('duplicate_live_row', 'Skipped: a different live row already has the same budget/occurrence key', conflicts);
          continue;
        }
        if (sameContent(t, local, r)) { counts[t].unchanged++; if (local.deleted_at !== null) unusable[t].add(id); continue; }
        const fileWins = mode === 'replace' || (r.updated_at as number) > (local.updated_at as number);
        if (!fileWins) {
          counts[t].skipped++;
          push(conflicts, { code: 'local_newer', table: t, id, message: 'Kept the local row: it is newer than the one in the file' });
          if (local.deleted_at !== null) unusable[t].add(id);
          continue;
        }
        if (r.deleted_at === null && dupLiveKey(t, r, mode)) {
          skip('duplicate_live_row', 'Skipped: a different live row already has the same budget/occurrence key', conflicts);
          continue;
        }
        actions.push({ table: t, row: r, local });
        counts[t].update++;
      }
    }

    const settingActions: Plan['settingActions'] = [];
    for (const s of p.data.settings) {
      if (s.key === 'default_account_id') {
        const target = JSON.parse(s.value_json) as string;
        const inFile = p.data.rows.accounts.some((a) => a.id === target);
        const local = db.get('SELECT 1 AS x FROM accounts WHERE id = ? AND deleted_at IS NULL', [target]);
        if (unusable.accounts.has(target) || (!inFile && !local)) {
          counts.app_settings.skipped++;
          push(warnings, { code: 'setting_skipped', table: 'app_settings', message: 'Skipped a setting that refers to an unavailable account' });
          continue;
        }
      }
      const cur = db.get<{ value_json: string; updated_at: number }>('SELECT value_json, updated_at FROM app_settings WHERE key = ?', [s.key]);
      if (!cur) { settingActions.push({ row: s, exists: false }); counts.app_settings.insert++; }
      else if (cur.value_json === s.value_json) counts.app_settings.unchanged++;
      else if (mode === 'replace' || s.updated_at > cur.updated_at) { settingActions.push({ row: s, exists: true }); counts.app_settings.update++; }
      else { counts.app_settings.skipped++; push(conflicts, { code: 'local_newer', table: 'app_settings', message: 'Kept the local setting: it is newer' }); }
    }
    return { summary: { counts, warnings, conflicts, blocking }, actions, softDeletes, settingActions };
  }

  /** Merge only: a different LIVE local row already holds the budget (category, period) / occurrence (rule, due) key. */
  function dupLiveKey(t: BackupTable, r: BackupRow, mode: ImportMode): boolean {
    if (mode !== 'merge' || r.deleted_at !== null) return false;
    if (t === 'budgets') {
      return !!db.get("SELECT 1 AS x FROM budgets WHERE deleted_at IS NULL AND COALESCE(category_id, '') = ? AND period_start = ? AND id <> ?",
        [(r.category_id as string | null) ?? '', r.period_start as string, r.id as string]);
    }
    if (t === 'recurring_occurrences') {
      return !!db.get('SELECT 1 AS x FROM recurring_occurrences WHERE deleted_at IS NULL AND rule_id = ? AND due_on = ? AND id <> ?',
        [r.rule_id as string, r.due_on as string, r.id as string]);
    }
    return false;
  }

  const summaryOf = (p: Prepared, mode: ImportMode, pl: Plan): ImportSummary => ({
    mode, fileCreatedAt: p.doc.createdAt, fileAppVersion: p.doc.appVersion, fileSchemaVersion: p.doc.schemaVersion, ...pl.summary,
  });

  function toPrepared(x: ImportPreview | PreparedImport): Prepared {
    const handle = ('prepared' in x ? x.prepared : x) as object;
    const inner = (handle as { __p?: Prepared }).__p;
    if (!PREPARED.has(handle) || !inner) throw new BackupError('invalid_file', 'Run previewImport first');
    return inner;
  }

  function execute(p: Prepared, mode: ImportMode): { result: Omit<ImportResult, 'snapshot'>; } {
    const pl = plan(p, mode);
    if (pl.summary.blocking.length > 0) {
      throw new BackupError('blocked', 'The import is blocked', pl.summary.blocking.map((b) => b.message));
    }
    let queued = 0;
    const t0 = now();
    const nextTs = (prev: number) => (t0 <= prev ? prev + 1 : t0);
    const enqueue = (entity: string, recordId: string, op: 'insert' | 'update' | 'delete', payload: unknown, bv: number) => {
      upsertOutbox(db, { entity, recordId, operation: op, payload, baseVersion: bv, createdAt: t0 });
      queued++;
    };
    db.run('PRAGMA defer_foreign_keys = ON');
    for (const s of pl.softDeletes) {
      const ts = nextTs(s.local.updated_at as number);
      db.run(`UPDATE ${s.table} SET deleted_at = ?, updated_at = ?, sync_status = 'pending' WHERE id = ?`, [ts, ts, s.id]);
      enqueue(s.table, s.id, 'delete', getLocal(s.table, s.id), s.local.base_version as number);
    }
    for (const a of pl.actions) {
      const cols = COLUMNS[a.table];
      const vals = cols.map((c) => a.row[c]);
      const id = a.row.id as string;
      if (!a.local) {
        db.run(
          `INSERT INTO ${a.table} (${cols.map(quote).join(', ')}, sync_status, base_version) VALUES (${cols.map(() => '?').join(', ')}, 'pending', 0)`,
          vals);
        enqueue(a.table, id, 'insert', getLocal(a.table, id), 0);
      } else {
        const idx = cols.indexOf('updated_at');
        if (mode === 'replace') vals[idx] = Math.max(a.row.updated_at as number, (a.local.updated_at as number) + 1);
        const set = cols.filter((c) => c !== 'id');
        db.run(
          `UPDATE ${a.table} SET ${set.map((c) => `${quote(c)} = ?`).join(', ')}, sync_status = 'pending' WHERE id = ?`,
          [...cols.map((c, i) => [c, vals[i]] as const).filter(([c]) => c !== 'id').map(([, v]) => v), id]);
        enqueue(a.table, id, a.row.deleted_at !== null && a.local.deleted_at === null ? 'delete' : 'update',
          getLocal(a.table, id), a.local.base_version as number);
      }
    }
    for (const s of pl.settingActions) {
      let ts = s.row.updated_at;
      if (mode === 'replace' && s.exists) {
        const cur = db.get<{ updated_at: number }>('SELECT updated_at FROM app_settings WHERE key = ?', [s.row.key])!;
        ts = Math.max(ts, cur.updated_at + 1);
      }
      db.run(
        `INSERT INTO app_settings (key, value_json, updated_at) VALUES (?, ?, ?)
         ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at`,
        [s.row.key, s.row.value_json, ts]);
      enqueue('app_settings', s.row.key, s.exists ? 'update' : 'insert', { key: s.row.key, value_json: s.row.value_json, updated_at: ts }, 0);
    }
    return { result: { ...summaryOf(p, mode, pl), outboxQueued: queued } };
  }

  // --------------------------------------------------------------------- API
  return {
    async exportBackup(opts) {
      if ((opts?.passphrase === undefined || opts.passphrase === '') && opts?.acknowledgeUnencrypted !== true) {
        throw new BackupError('unencrypted_not_acknowledged', 'An unencrypted backup exposes all financial data; confirm to continue or set a passphrase');
      }
      const doc = db.transaction(() => buildDocument());
      return seal(enc.encode(JSON.stringify(doc)), doc.createdAt, countsOf(doc.tables), opts);
    },

    async exportSnapshot(snapshot, opts) {
      return seal(snapshot.bytes, snapshot.createdAt, snapshot.counts, opts);
    },

    exportTransactionsCsv(opts): CsvResult {
      checkCsvOpts(opts);
      const accounts = new Map(db.all<{ id: string; name: string; currency: string }>('SELECT id, name, currency FROM accounts').map((a) => [a.id, a]));
      const cats = new Map(db.all<{ id: string; name: string }>('SELECT id, name FROM categories').map((c) => [c.id, c.name]));
      const txs = db.all<LocalRow>('SELECT * FROM transactions WHERE deleted_at IS NULL ORDER BY occurred_on, created_at, id');
      const header = ['id', 'date', 'kind', 'account', 'amount', 'currency', 'account_amount', 'account_currency',
        'to_account', 'to_amount', 'to_currency', 'category', 'merchant', 'note', 'source'];
      const rows = txs.map((t) => {
        const from = accounts.get(t.account_id as string);
        const to = t.to_account_id ? accounts.get(t.to_account_id as string) : undefined;
        const cur = t.currency as string;
        const isTransfer = t.kind === 'transfer';
        return [
          t.id as string, t.occurred_on as string, t.kind as string, textCell(from?.name),
          decimalString(t.amount_minor as number, cur), cur,
          t.account_amount_minor != null && from ? decimalString(t.account_amount_minor as number, from.currency) : '',
          t.account_amount_minor != null && from ? from.currency : '',
          isTransfer ? textCell(to?.name) : '',
          isTransfer && to ? decimalString((t.to_amount_minor ?? t.amount_minor) as number, to.currency) : '',
          isTransfer && to ? to.currency : '',
          t.category_id ? textCell(cats.get(t.category_id as string)) : '',
          textCell(t.merchant as string | null), textCell(t.note as string | null), t.source as string,
        ];
      });
      return {
        bytes: csvDocument(header, rows, opts.bom === true), fileName: `finny-transactions-${stamp(now())}.csv`,
        mimeType: 'text/csv', rows: rows.length,
      };
    },

    exportAccountsCsv(opts): CsvResult {
      checkCsvOpts(opts);
      const accts = db.all<LocalRow>('SELECT * FROM accounts WHERE deleted_at IS NULL ORDER BY sort_order, name, id');
      const rows = accts.map((a) => [
        a.id as string, textCell(a.name as string), a.type as string, a.currency as string,
        decimalString(a.opening_balance_minor as number, a.currency as string), a.is_archived === 1 ? 'true' : 'false']);
      return {
        bytes: csvDocument(['id', 'name', 'type', 'currency', 'opening_balance', 'archived'], rows, opts.bom === true),
        fileName: `finny-accounts-${stamp(now())}.csv`, mimeType: 'text/csv', rows: rows.length,
      };
    },

    async previewImport(bytes, passphrase, mode = 'merge'): Promise<ImportPreview> {
      const p = await parse(bytes, passphrase);
      const handle = { __p: p } as unknown as PreparedImport;
      PREPARED.add(handle);
      return { ...summaryOf(p, mode, plan(p, mode)), prepared: handle };
    },

    applyImport(source, opts: ApplyImportOptions): ImportResult {
      if (opts?.mode !== 'merge' && opts?.mode !== 'replace') throw new BackupError('blocked', 'Unknown import mode');
      if (opts.mode === 'replace' && opts.confirmReplace !== true) {
        throw new BackupError('confirm_replace_required', 'Replacing all data requires confirmation');
      }
      const p = toPrepared(source);
      try {
        return db.transaction(() => {
          let snapshot: BackupSnapshot | undefined;
          if (opts.mode === 'replace') {
            const doc = buildDocument();
            snapshot = { createdAt: doc.createdAt, counts: countsOf(doc.tables), bytes: enc.encode(JSON.stringify(doc)) };
          }
          const { result } = execute(p, opts.mode);
          return snapshot ? { ...result, snapshot } : result;
        });
      } catch (e) {
        if (e instanceof BackupError) throw e;
        throw new BackupError('import_failed', 'Import failed. No changes were made.');
      }
    },
  };
}

export { SETTING_ALLOWLIST };
