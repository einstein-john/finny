/**
 * Shared field limits and sync wire constraints. ONE source of truth for the app services
 * (src/services/support.ts), the backup importer (src/backup/schema.ts) and the sync server validators
 * (server/src/core/validators.ts). Additive: raising a limit is safe, lowering one needs a data check first.
 *
 * Existing local data longer than a limit is never rewritten by the app; services only enforce the limit on
 * values being written now (a patch that does not touch the field keeps the old value).
 */
export const FIELD_LIMITS = {
  /** Account, category (and transaction item) display names. */
  name: 100,
  icon: 64,
  color: 32,
  merchant: 200,
  note: 2000,
  /** Transaction item names (receipt line text) are longer than account/category names. */
  itemName: 200,
} as const;
export type FieldLimit = keyof typeof FIELD_LIMITS;

/**
 * Foreign-key-like columns of the synced tables and the table each one points at. Used by the server to
 * reject a row whose parent does not exist for the user ('missing_parent') and by the app to park pulled
 * rows whose parent has not arrived. Keep in step with src/db/migrations.ts.
 */
export const SYNC_FOREIGN_KEYS: Readonly<Record<string, readonly (readonly [column: string, parent: string])[]>> = {
  accounts: [],
  categories: [['parent_id', 'categories']],
  transactions: [['account_id', 'accounts'], ['category_id', 'categories'], ['to_account_id', 'accounts']],
  transaction_items: [['transaction_id', 'transactions'], ['category_id', 'categories']],
  budgets: [['category_id', 'categories']],
  recurring_rules: [['account_id', 'accounts'], ['to_account_id', 'accounts'], ['category_id', 'categories']],
  recurring_occurrences: [['rule_id', 'recurring_rules'], ['transaction_id', 'transactions']],
};

/** Abuse limits enforced by the sync server on push (per user). */
export const SYNC_QUOTAS = {
  maxRowsPerUser: 200_000,
  maxDevicesPerUser: 20,
} as const;
