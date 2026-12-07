import { SYNC_TABLES, type SyncTable, type WireRow } from '../contracts/sync';

const COMMON = ['id', 'created_at', 'updated_at', 'deleted_at'] as const;

/**
 * Columns that travel on the wire, per synced table. Explicit whitelist: local-only columns (sync_status,
 * base_version) and any column added locally later are NOT sent until listed here (and on the server).
 * columns.test.ts compares this with the real schema so drift is caught.
 */
export const WIRE_COLUMNS: Record<SyncTable, readonly string[]> = {
  accounts: [...COMMON, 'name', 'type', 'currency', 'opening_balance_minor', 'is_archived', 'sort_order'],
  categories: [...COMMON, 'name', 'kind', 'parent_id', 'icon', 'color', 'is_archived', 'sort_order'],
  transactions: [...COMMON, 'account_id', 'category_id', 'kind', 'amount_minor', 'currency', 'occurred_on', 'merchant',
    'note', 'source', 'account_amount_minor', 'to_account_id', 'to_amount_minor'],
  transaction_items: [...COMMON, 'transaction_id', 'name', 'amount_minor', 'quantity', 'category_id'],
  budgets: [...COMMON, 'category_id', 'period_start', 'amount_minor', 'currency'],
  recurring_rules: [...COMMON, 'kind', 'account_id', 'to_account_id', 'category_id', 'amount_minor', 'currency',
    'account_amount_minor', 'to_amount_minor', 'merchant', 'note', 'frequency', 'interval', 'start_on', 'end_on',
    'auto_post', 'is_active'],
  recurring_occurrences: [...COMMON, 'rule_id', 'due_on', 'status', 'transaction_id'],
};

export const isSyncTable = (v: unknown): v is SyncTable =>
  typeof v === 'string' && (SYNC_TABLES as readonly string[]).includes(v);

/** Projects a local DB row onto the wire whitelist. Missing columns become null. */
export function toWireRow(table: SyncTable, row: Record<string, unknown>): WireRow {
  const out: WireRow = {};
  for (const c of WIRE_COLUMNS[table]) {
    const v = row[c];
    out[c] = typeof v === 'string' || typeof v === 'number' ? v : null;
  }
  return out;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isUuid = (v: unknown): v is string => typeof v === 'string' && UUID_RE.test(v);
const MAX_WIRE_STRING = 10_000;

/**
 * The server is NOT trusted by the client (a compromised or buggy server must not be able to wedge or corrupt a
 * device). Returns a copy holding only whitelisted own columns with primitive values, or null when the row is
 * unusable: not a plain object, id mismatch, a non-finite number, an oversized string or a non-primitive value.
 * Unknown extra columns are ignored (a newer server may add some), never written.
 */
export function sanitizeWireRow(table: SyncTable, id: string, raw: unknown): WireRow | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null;
  const src = raw as Record<string, unknown>;
  if (Object.hasOwn(src, 'id') && src.id !== id) return null;
  const out: WireRow = {};
  for (const c of WIRE_COLUMNS[table]) {
    if (!Object.hasOwn(src, c)) continue;
    const v = src[c];
    if (v === null) out[c] = null;
    else if (typeof v === 'string') { if (v.length > MAX_WIRE_STRING) return null; out[c] = v; }
    else if (typeof v === 'number') { if (!Number.isFinite(v)) return null; out[c] = v; }
    else return null;
  }
  out.id = id;
  return out;
}
