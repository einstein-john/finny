/**
 * Hand-written per-table validators for pushed rows (no schema library: small, auditable, zero deps).
 * Column whitelist mirrors the app's local schema (src/db/migrations.ts). Unknown columns are REJECTED.
 * Enum codes are accepted as any well-formed code string (ADR-010: newer clients may send newer codes).
 * Business rules (FK existence, one budget per month, ...) stay in the app's service layer: the server only
 * guarantees shape, size and per-user isolation.
 */
import { FIELD_LIMITS } from '../../../src/contracts/limits';
import { SYNC_TABLES, type PushChange, type SyncTable, type WireRow } from '../../../src/contracts/sync';

export const LIMITS = {
  maxChangesPerPush: 200,
  maxBodyBytes: 1_000_000,
  maxRowJsonChars: 16_000,
  maxIdempotencyKeyLength: 200,
  maxPullLimit: 500,
  defaultPullLimit: 200,
  maxNoticesPerPull: 100,
} as const;

/**
 * Local-only columns the client may include in wire rows; accepted and dropped, never stored.
 * (base_version travels as PushChange.baseVersion; the server's version is authoritative.)
 */
const LOCAL_ONLY_COLUMNS = new Set(['sync_status', 'base_version']);

type Check = (v: unknown) => string | null; // returns error or null
interface ColumnSpec { check: Check; required: boolean }

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DEVICE_ID_RE = /^[A-Za-z0-9_-]{8,64}$/;
const ENUM_CODE_RE = /^[a-z][a-z0-9_]{0,31}$/;
const CURRENCY_RE = /^[A-Z]{3}$/;
const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const SAFE_NAME_RE = /^[a-z_][a-z0-9_]{0,63}$/;
/** 2100-01-01: generous upper bound for epoch-ms timestamps; anything later is garbage. */
const MAX_EPOCH_MS = 4_102_444_800_000;

export const isUuid = (v: unknown): v is string => typeof v === 'string' && UUID_RE.test(v);
export const isDeviceId = (v: unknown): v is string => typeof v === 'string' && DEVICE_ID_RE.test(v);
export const isSyncTable = (v: unknown): v is SyncTable =>
  typeof v === 'string' && (SYNC_TABLES as readonly string[]).includes(v);
export const isEpochMs = (v: unknown): v is number =>
  typeof v === 'number' && Number.isSafeInteger(v) && v >= 0 && v <= MAX_EPOCH_MS;

function isCalendarDate(s: string): boolean {
  const m = DATE_RE.exec(s);
  if (!m) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const dt = new Date(Date.UTC(y, mo - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d;
}

const uuid: Check = (v) => (isUuid(v) ? null : 'must be a UUID');
const text = (max: number): Check => (v) =>
  typeof v === 'string' && v.length >= 1 && v.length <= max ? null : `must be text (1-${max} chars)`;
const enumCode: Check = (v) => (typeof v === 'string' && ENUM_CODE_RE.test(v) ? null : 'must be an enum code');
const currency: Check = (v) => (typeof v === 'string' && CURRENCY_RE.test(v) ? null : 'must be an ISO 4217 code');
const date: Check = (v) => (typeof v === 'string' && isCalendarDate(v) ? null : 'must be a YYYY-MM-DD date');
const int: Check = (v) => (typeof v === 'number' && Number.isSafeInteger(v) ? null : 'must be an integer');
const positiveInt: Check = (v) =>
  typeof v === 'number' && Number.isSafeInteger(v) && v > 0 ? null : 'must be a positive integer';
const bool01: Check = (v) => (v === 0 || v === 1 ? null : 'must be 0 or 1');
const epoch: Check = (v) => (isEpochMs(v) ? null : 'must be an epoch-ms timestamp');
const nullable = (c: Check): Check => (v) => (v === null ? null : c(v));

const req = (check: Check): ColumnSpec => ({ check, required: true });
const opt = (check: Check): ColumnSpec => ({ check: nullable(check), required: false });

const SYNC_COLUMNS: Record<string, ColumnSpec> = {
  id: req(uuid),
  created_at: req(epoch),
  updated_at: req(epoch),
  deleted_at: opt(epoch),
};

/** Column whitelists. Keep in step with src/db/migrations.ts (additive changes only). */
const TABLE_SPECS: Record<SyncTable, Record<string, ColumnSpec>> = {
  accounts: {
    ...SYNC_COLUMNS,
    name: req(text(FIELD_LIMITS.name)),
    type: req(enumCode),
    currency: req(currency),
    opening_balance_minor: req(int),
    is_archived: req(bool01),
    sort_order: req(int),
  },
  categories: {
    ...SYNC_COLUMNS,
    name: req(text(FIELD_LIMITS.name)),
    kind: req(enumCode),
    parent_id: opt(uuid),
    icon: opt(text(FIELD_LIMITS.icon)),
    color: opt(text(FIELD_LIMITS.color)),
    is_archived: req(bool01),
    sort_order: req(int),
  },
  transactions: {
    ...SYNC_COLUMNS,
    account_id: req(uuid),
    category_id: opt(uuid),
    kind: req(enumCode),
    amount_minor: req(positiveInt),
    currency: req(currency),
    occurred_on: req(date),
    merchant: opt(text(FIELD_LIMITS.merchant)),
    note: opt(text(FIELD_LIMITS.note)),
    source: req(enumCode),
    // ADR-012 / ADR-016 (app migration v2)
    account_amount_minor: opt(positiveInt),
    to_account_id: opt(uuid),
    to_amount_minor: opt(positiveInt),
  },
  transaction_items: {
    ...SYNC_COLUMNS,
    transaction_id: req(uuid),
    name: req(text(FIELD_LIMITS.itemName)),
    amount_minor: req(positiveInt),
    quantity: req(positiveInt),
    category_id: opt(uuid),
  },
  budgets: {
    ...SYNC_COLUMNS,
    category_id: opt(uuid),
    period_start: req(date),
    amount_minor: req(positiveInt),
    currency: req(currency),
  },
  // ADR-016 (app migration v2)
  recurring_rules: {
    ...SYNC_COLUMNS,
    kind: req(enumCode),
    account_id: req(uuid),
    to_account_id: opt(uuid),
    category_id: opt(uuid),
    amount_minor: req(positiveInt),
    currency: req(currency),
    account_amount_minor: opt(positiveInt),
    to_amount_minor: opt(positiveInt),
    merchant: opt(text(FIELD_LIMITS.merchant)),
    note: opt(text(FIELD_LIMITS.note)),
    frequency: req(enumCode),
    interval: req(positiveInt),
    start_on: req(date),
    end_on: opt(date),
    auto_post: req(bool01),
    is_active: req(bool01),
  },
  recurring_occurrences: {
    ...SYNC_COLUMNS,
    rule_id: req(uuid),
    due_on: req(date),
    status: req(enumCode),
    transaction_id: opt(uuid),
  },
};

export type ValidationResult =
  | { ok: true; change: PushChange; row: WireRow }
  | { ok: false; error: string; idempotencyKey: string };

const isPlainObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

const colLabel = (name: string) => (SAFE_NAME_RE.test(name) ? name : 'column');

function validateRow(table: SyncTable, raw: unknown): { row: WireRow } | { error: string } {
  const spec = TABLE_SPECS[table];
  if (!spec) return { error: 'unknown table' };
  if (!isPlainObject(raw)) return { error: 'row must be an object' };
  const row: WireRow = {}; // only whitelisted own keys are ever assigned, so no prototype keys can land here
  for (const [name, value] of Object.entries(raw)) {
    if (LOCAL_ONLY_COLUMNS.has(name)) continue;
    // Own-property lookup: '__proto__', 'constructor', 'toString' ... must be unknown columns, never inherited members.
    const col = Object.hasOwn(spec, name) ? spec[name] : undefined;
    if (!col) return { error: `unknown column: ${colLabel(name)}` };
    const err = col.check(value);
    if (err) return { error: `${colLabel(name)} ${err}` };
    row[name] = value as string | number | null;
  }
  for (const [name, col] of Object.entries(spec)) {
    if (col.required && !Object.hasOwn(row, name)) return { error: `missing column: ${name}` };
    if (!col.required && !Object.hasOwn(row, name)) row[name] = null; // full-row semantics: absent nullable = null
  }
  return { row };
}

/** Validates one untrusted change. Never throws. */
export function validateChange(raw: unknown): ValidationResult {
  const keyOf = (v: unknown) =>
    isPlainObject(v) && typeof v.idempotencyKey === 'string' ? v.idempotencyKey.slice(0, LIMITS.maxIdempotencyKeyLength) : '';
  const fail = (error: string): ValidationResult => ({ ok: false, error, idempotencyKey: keyOf(raw) });
  if (!isPlainObject(raw)) return fail('change must be an object');

  const { table, id, operation, row, baseVersion, editedAt, idempotencyKey } = raw;
  for (const k of Object.keys(raw)) {
    if (!['table', 'id', 'operation', 'row', 'baseVersion', 'editedAt', 'idempotencyKey'].includes(k)) {
      return fail('unknown change field');
    }
  }
  if (!isSyncTable(table)) return fail('unknown table');
  if (!isUuid(id)) return fail('id must be a UUID');
  if (operation !== 'upsert' && operation !== 'delete') return fail('invalid operation');
  if (typeof baseVersion !== 'number' || !Number.isSafeInteger(baseVersion) || baseVersion < 0) {
    return fail('invalid baseVersion');
  }
  if (!isEpochMs(editedAt)) return fail('invalid editedAt');
  if (
    typeof idempotencyKey !== 'string' ||
    idempotencyKey.length > LIMITS.maxIdempotencyKeyLength ||
    !/^[\x21-\x7e]+$/.test(idempotencyKey) ||
    !(idempotencyKey === id || idempotencyKey.startsWith(`${id}:`))
  ) {
    return fail('invalid idempotencyKey');
  }
  if (isPlainObject(row) && JSON.stringify(row).length > LIMITS.maxRowJsonChars) return fail('row too large');

  const v = validateRow(table, row);
  if ('error' in v) return fail(v.error);
  if (v.row.id !== id) return fail('row id does not match change id');
  if (operation === 'delete' && v.row.deleted_at === null) return fail('delete requires deleted_at');

  return {
    ok: true,
    row: v.row,
    change: { table, id, operation, row: v.row, baseVersion, editedAt, idempotencyKey },
  };
}
