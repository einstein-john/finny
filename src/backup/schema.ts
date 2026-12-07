import {
  BACKUP_SETTING_KEYS, BACKUP_TABLES, type BackupRow, type BackupSettingRow, type BackupTable,
} from '../contracts/backup';
import { FIELD_LIMITS } from '../contracts/limits';
import { isSupportedCurrency } from '../domain/currency';
import { isPeriodStart, isValidDate } from '../domain/dates';
import { isValid, normalizeEnum } from '../domain/enums';
import { isValidMinor } from '../domain/money';

const SYNC_COLS = ['created_at', 'updated_at', 'deleted_at'] as const;

/** Explicit column allowlist per table. sync_status/base_version are local sync state and are never exported. */
export const COLUMNS: Record<BackupTable, readonly string[]> = {
  accounts: ['id', 'name', 'type', 'currency', 'opening_balance_minor', 'is_archived', 'sort_order', ...SYNC_COLS],
  categories: ['id', 'name', 'kind', 'parent_id', 'icon', 'color', 'is_archived', 'sort_order', ...SYNC_COLS],
  transactions: [
    'id', 'account_id', 'category_id', 'kind', 'amount_minor', 'currency', 'occurred_on', 'merchant', 'note', 'source',
    'account_amount_minor', 'to_account_id', 'to_amount_minor', ...SYNC_COLS],
  transaction_items: ['id', 'transaction_id', 'name', 'amount_minor', 'quantity', 'category_id', ...SYNC_COLS],
  budgets: ['id', 'category_id', 'period_start', 'amount_minor', 'currency', ...SYNC_COLS],
  recurring_rules: [
    'id', 'kind', 'account_id', 'to_account_id', 'category_id', 'amount_minor', 'currency', 'account_amount_minor',
    'to_amount_minor', 'merchant', 'note', 'frequency', 'interval', 'start_on', 'end_on', 'auto_post', 'is_active',
    ...SYNC_COLS],
  recurring_occurrences: ['id', 'rule_id', 'due_on', 'status', 'transaction_id', ...SYNC_COLS],
};

/** Foreign keys [column, parent table], used for closure at export and existence checks at import. */
export const FKS: Record<BackupTable, readonly (readonly [string, BackupTable])[]> = {
  accounts: [],
  categories: [['parent_id', 'categories']],
  transactions: [['account_id', 'accounts'], ['category_id', 'categories'], ['to_account_id', 'accounts']],
  transaction_items: [['transaction_id', 'transactions'], ['category_id', 'categories']],
  budgets: [['category_id', 'categories']],
  recurring_rules: [['account_id', 'accounts'], ['to_account_id', 'accounts'], ['category_id', 'categories']],
  recurring_occurrences: [['rule_id', 'recurring_rules'], ['transaction_id', 'transactions']],
};

export const SETTING_ALLOWLIST: ReadonlySet<string> = new Set(BACKUP_SETTING_KEYS);
export const MAX_ROWS_PER_TABLE = 500_000;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const int = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v);

class Bad extends Error {}
const fail = (field: string, why: string): never => { throw new Bad(`${field}: ${why}`); };

function uuid(r: BackupRow, f: string): string {
  const v = r[f];
  if (typeof v !== 'string' || !UUID.test(v)) fail(f, 'must be a UUID');
  return v as string;
}
const uuidOrNull = (r: BackupRow, f: string): string | null => (r[f] === null ? null : uuid(r, f));
/**
 * Text fields are CLIPPED to the shared limit (src/contracts/limits.ts), not rejected: backups made before the
 * limits were unified may hold longer names, and refusing to restore a whole backup over one long note would
 * lose the user's data. Required text must still be non-empty. Clipping is by UTF-16 unit like the services.
 */
function text(r: BackupRow, f: string, max: number): string {
  const v = r[f];
  if (typeof v !== 'string' || v.trim() === '') fail(f, 'required text');
  const clipped = (v as string).slice(0, max);
  if (clipped.trim() === '') fail(f, 'required text');
  return clipped;
}
function textOrNull(r: BackupRow, f: string, max: number): string | null {
  const v = r[f];
  if (v === null) return null;
  if (typeof v !== 'string') return fail(f, 'must be text');
  return v.slice(0, max);
}
function integer(r: BackupRow, f: string): number {
  if (!int(r[f])) fail(f, 'must be an integer');
  return r[f] as number;
}
function minor(r: BackupRow, f: string): number {
  if (!isValidMinor(r[f])) fail(f, 'must be a positive integer (minor units)');
  return r[f] as number;
}
const minorOrNull = (r: BackupRow, f: string): number | null => (r[f] === null ? null : minor(r, f));
function bool01(r: BackupRow, f: string): number {
  if (r[f] !== 0 && r[f] !== 1) fail(f, 'must be 0 or 1');
  return r[f] as number;
}
function currency(r: BackupRow, f: string): string {
  const v = r[f];
  if (typeof v !== 'string' || !isSupportedCurrency(v)) fail(f, 'unsupported currency');
  return v as string;
}
function date(r: BackupRow, f: string): string {
  if (!isValidDate(r[f])) fail(f, 'must be YYYY-MM-DD');
  return r[f] as string;
}
function enumOf(r: BackupRow, f: string, name: string): string {
  const v = r[f];
  if (typeof v !== 'string') return fail(f, 'must be text');
  const n = normalizeEnum(name, v);
  if (!isValid(name, n)) fail(f, 'unknown value');
  return n;
}

/** Column-set + per-field validation (same rules as the services). Returns a normalised copy; throws Bad on the first problem. */
function rowChecks(table: BackupTable, r: BackupRow): BackupRow {
  const o: BackupRow = { id: uuid(r, 'id') };
  switch (table) {
    case 'accounts':
      o.name = text(r, 'name', FIELD_LIMITS.name); o.type = enumOf(r, 'type', 'account_type'); o.currency = currency(r, 'currency');
      o.opening_balance_minor = integer(r, 'opening_balance_minor'); o.is_archived = bool01(r, 'is_archived');
      o.sort_order = integer(r, 'sort_order');
      break;
    case 'categories':
      o.name = text(r, 'name', FIELD_LIMITS.name); o.kind = enumOf(r, 'kind', 'category_kind'); o.parent_id = uuidOrNull(r, 'parent_id');
      if (o.parent_id === o.id) fail('parent_id', 'cannot be itself');
      o.icon = textOrNull(r, 'icon', FIELD_LIMITS.icon); o.color = textOrNull(r, 'color', FIELD_LIMITS.color);
      o.is_archived = bool01(r, 'is_archived'); o.sort_order = integer(r, 'sort_order');
      break;
    case 'transactions': {
      o.account_id = uuid(r, 'account_id'); o.category_id = uuidOrNull(r, 'category_id');
      o.kind = enumOf(r, 'kind', 'transaction_kind'); o.amount_minor = minor(r, 'amount_minor');
      o.currency = currency(r, 'currency'); o.occurred_on = date(r, 'occurred_on');
      o.merchant = textOrNull(r, 'merchant', FIELD_LIMITS.merchant); o.note = textOrNull(r, 'note', FIELD_LIMITS.note);
      o.source = enumOf(r, 'source', 'transaction_source');
      o.account_amount_minor = minorOrNull(r, 'account_amount_minor');
      o.to_account_id = uuidOrNull(r, 'to_account_id'); o.to_amount_minor = minorOrNull(r, 'to_amount_minor');
      if (o.kind === 'transfer') {
        if (o.to_account_id === null) fail('to_account_id', 'required for transfers');
        if (o.to_account_id === o.account_id) fail('to_account_id', 'must differ from account');
        if (o.category_id !== null || o.merchant !== null || o.account_amount_minor !== null) fail('kind', 'invalid transfer fields');
      } else if (o.to_account_id !== null || o.to_amount_minor !== null) {
        fail('to_account_id', 'only for transfers');
      }
      break;
    }
    case 'transaction_items':
      o.transaction_id = uuid(r, 'transaction_id'); o.name = text(r, 'name', FIELD_LIMITS.itemName); o.amount_minor = minor(r, 'amount_minor');
      o.quantity = minor(r, 'quantity'); o.category_id = uuidOrNull(r, 'category_id');
      break;
    case 'budgets':
      o.category_id = uuidOrNull(r, 'category_id');
      if (!isPeriodStart(r.period_start)) fail('period_start', 'must be YYYY-MM-01');
      o.period_start = r.period_start as string; o.amount_minor = minor(r, 'amount_minor'); o.currency = currency(r, 'currency');
      break;
    case 'recurring_rules':
      o.kind = enumOf(r, 'kind', 'transaction_kind'); o.account_id = uuid(r, 'account_id');
      o.to_account_id = uuidOrNull(r, 'to_account_id'); o.category_id = uuidOrNull(r, 'category_id');
      o.amount_minor = minor(r, 'amount_minor'); o.currency = currency(r, 'currency');
      o.account_amount_minor = minorOrNull(r, 'account_amount_minor'); o.to_amount_minor = minorOrNull(r, 'to_amount_minor');
      o.merchant = textOrNull(r, 'merchant', FIELD_LIMITS.merchant); o.note = textOrNull(r, 'note', FIELD_LIMITS.note);
      o.frequency = enumOf(r, 'frequency', 'recurrence_frequency');
      if (!int(r.interval) || r.interval < 1) fail('interval', 'must be an integer >= 1');
      o.interval = r.interval as number; o.start_on = date(r, 'start_on');
      o.end_on = r.end_on === null ? null : date(r, 'end_on');
      if (o.end_on !== null && o.end_on < o.start_on) fail('end_on', 'before start_on');
      if (o.kind === 'transfer' && o.to_account_id === null) fail('to_account_id', 'required for transfers');
      o.auto_post = bool01(r, 'auto_post'); o.is_active = bool01(r, 'is_active');
      break;
    case 'recurring_occurrences':
      o.rule_id = uuid(r, 'rule_id'); o.due_on = date(r, 'due_on'); o.status = enumOf(r, 'status', 'occurrence_status');
      o.transaction_id = uuidOrNull(r, 'transaction_id');
      break;
  }
  o.created_at = integer(r, 'created_at'); o.updated_at = integer(r, 'updated_at');
  if (o.created_at < 0 || o.updated_at < 0) fail('timestamps', 'must be >= 0');
  if (r.deleted_at !== null && (!int(r.deleted_at) || r.deleted_at < 0)) fail('deleted_at', 'must be null or an integer');
  o.deleted_at = r.deleted_at;
  // Preserve declared column order.
  return Object.fromEntries(COLUMNS[table].map((c) => [c, o[c]])) as BackupRow;
}

export function validateRow(table: BackupTable, raw: unknown): BackupRow {
  if (!isObj(raw)) throw new Bad('row: must be an object');
  const keys = Object.keys(raw);
  const allowed = new Set(COLUMNS[table]);
  if (keys.some((k) => !allowed.has(k))) throw new Bad('row: unknown column');
  if (COLUMNS[table].some((c) => !Object.prototype.hasOwnProperty.call(raw, c))) throw new Bad('row: missing column');
  for (const v of Object.values(raw)) {
    if (v !== null && typeof v !== 'string' && typeof v !== 'number') throw new Bad('row: invalid value type');
  }
  return rowChecks(table, raw as BackupRow);
}

export function validateSetting(raw: unknown): BackupSettingRow {
  if (!isObj(raw)) throw new Bad('setting: must be an object');
  const keys = Object.keys(raw).sort().join(',');
  if (keys !== 'key,updated_at,value_json') throw new Bad('setting: unexpected columns');
  const { key, value_json: vj, updated_at: ts } = raw as Record<string, unknown>;
  if (typeof key !== 'string' || !SETTING_ALLOWLIST.has(key)) throw new Bad('setting: key not allowed');
  if (typeof vj !== 'string' || vj.length > 10_000) throw new Bad('setting: invalid value');
  let parsed: unknown;
  try { parsed = JSON.parse(vj); } catch { throw new Bad('setting: invalid value'); }
  if (typeof parsed !== 'string' || parsed.length > 200) throw new Bad('setting: invalid value');
  if (key === 'default_currency' && !isSupportedCurrency(parsed)) throw new Bad('setting: invalid value');
  if (key === 'default_account_id' && !UUID.test(parsed)) throw new Bad('setting: invalid value');
  if (!int(ts) || ts < 0) throw new Bad('setting: invalid timestamp');
  return { key, value_json: vj, updated_at: ts };
}

export interface ValidatedTables {
  rows: Record<BackupTable, BackupRow[]>;
  settings: BackupSettingRow[];
}

/** Whole-document validation. Returns problems as generic strings (table[index]: field reason), at most 25. */
export function validateTables(tables: unknown): { ok: true; value: ValidatedTables } | { ok: false; errors: string[] } {
  const errors: string[] = [];
  const add = (m: string) => { if (errors.length < 25) errors.push(m); };
  if (!isObj(tables)) return { ok: false, errors: ['tables: must be an object'] };
  const known = new Set<string>([...BACKUP_TABLES, 'app_settings']);
  for (const k of Object.keys(tables)) if (!known.has(k)) add(`tables: unknown table`);
  const rows = {} as Record<BackupTable, BackupRow[]>;
  for (const t of BACKUP_TABLES) {
    const list = (tables as Record<string, unknown>)[t];
    rows[t] = [];
    if (!Array.isArray(list)) { add(`${t}: missing or not an array`); continue; }
    if (list.length > MAX_ROWS_PER_TABLE) { add(`${t}: too many rows`); continue; }
    list.forEach((raw, i) => {
      try { rows[t].push(validateRow(t, raw)); } catch (e) { add(`${t}[${i}]: ${e instanceof Bad ? e.message : 'invalid'}`); }
    });
  }
  const settings: BackupSettingRow[] = [];
  const sl = (tables as Record<string, unknown>).app_settings;
  if (!Array.isArray(sl)) add('app_settings: missing or not an array');
  else sl.forEach((raw, i) => {
    try { settings.push(validateSetting(raw)); } catch (e) { add(`app_settings[${i}]: ${e instanceof Bad ? e.message : 'invalid'}`); }
  });
  if (errors.length) return { ok: false, errors };

  // File-level integrity: unique ids/keys, FK targets inside the file, cross-row money rules, unique live keys.
  const ids = {} as Record<BackupTable, Set<string>>;
  for (const t of BACKUP_TABLES) {
    ids[t] = new Set();
    rows[t].forEach((r, i) => {
      if (ids[t].has(r.id as string)) add(`${t}[${i}]: duplicate id`);
      ids[t].add(r.id as string);
    });
  }
  for (const t of BACKUP_TABLES) {
    rows[t].forEach((r, i) => {
      for (const [col, parent] of FKS[t]) {
        const v = r[col];
        if (v !== null && !ids[parent].has(v as string)) add(`${t}[${i}]: ${col} refers to a row that is not in the file`);
      }
    });
  }
  const acct = new Map(rows.accounts.map((a) => [a.id as string, a.currency as string]));
  const moneyCheck = (t: 'transactions' | 'recurring_rules', r: BackupRow, i: number) => {
    const from = acct.get(r.account_id as string);
    if (from === undefined) return;
    if (r.kind === 'transfer') {
      const to = acct.get(r.to_account_id as string);
      if (r.currency !== from) add(`${t}[${i}]: currency must equal the source account currency`);
      if (to !== undefined && (to !== from) !== (r.to_amount_minor !== null)) add(`${t}[${i}]: to_amount_minor must be set exactly when account currencies differ`);
    } else {
      if ((r.currency !== from) !== (r.account_amount_minor !== null)) add(`${t}[${i}]: account_amount_minor must be set exactly when currency differs from the account`);
      if (r.to_amount_minor !== null) add(`${t}[${i}]: to_amount_minor only for transfers`);
    }
  };
  rows.transactions.forEach((r, i) => moneyCheck('transactions', r, i));
  rows.recurring_rules.forEach((r, i) => moneyCheck('recurring_rules', r, i));
  const seenBudget = new Set<string>();
  rows.budgets.forEach((r, i) => {
    if (r.deleted_at !== null) return;
    const k = `${r.category_id ?? ''}|${r.period_start}`;
    if (seenBudget.has(k)) add(`budgets[${i}]: duplicate live budget for category and period`);
    seenBudget.add(k);
  });
  const seenOcc = new Set<string>();
  rows.recurring_occurrences.forEach((r, i) => {
    if (r.deleted_at !== null) return;
    const k = `${r.rule_id}|${r.due_on}`;
    if (seenOcc.has(k)) add(`recurring_occurrences[${i}]: duplicate live occurrence`);
    seenOcc.add(k);
  });
  const seenKeys = new Set<string>();
  settings.forEach((s, i) => { if (seenKeys.has(s.key)) add(`app_settings[${i}]: duplicate key`); seenKeys.add(s.key); });
  if (errors.length) return { ok: false, errors };
  return { ok: true, value: { rows, settings } };
}
