/**
 * Export / backup / import contracts. A backup file contains ALL of the user's financial data: treat it as a secret.
 * v1 scope: accounts, categories, transactions, transaction_items, budgets, recurring_rules, recurring_occurrences and
 * an allowlisted subset of app_settings. NOT included: receipt images, receipts/OCR text, chat history, PIN data,
 * DB key, tokens, device ids, lockout state, exchange-rate caches, outbox, sync state.
 */
export const BACKUP_FORMAT = 'finny-backup' as const;
export const BACKUP_VERSION = 1 as const;

export const BACKUP_TABLES = [
  'accounts', 'categories', 'transactions', 'transaction_items', 'budgets', 'recurring_rules', 'recurring_occurrences',
] as const;
export type BackupTable = (typeof BACKUP_TABLES)[number];

/** Only these app_settings keys are ever exported or imported. Everything else is dropped (export) or rejected (import). */
export const BACKUP_SETTING_KEYS = ['ui_language', 'default_currency', 'default_account_id'] as const;

export type BackupRow = Record<string, string | number | null>;
export interface BackupSettingRow { key: string; value_json: string; updated_at: number }

export interface BackupDocument {
  format: typeof BACKUP_FORMAT;
  version: typeof BACKUP_VERSION;
  /** Highest DB migration version the file was produced from. */
  schemaVersion: number;
  /** Epoch ms. */
  createdAt: number;
  appVersion: string;
  includes: { receiptImages: false; chatHistory: false };
  tables: Record<BackupTable, BackupRow[]> & { app_settings: BackupSettingRow[] };
  /** sha256 (hex) of JSON.stringify(tables): integrity against corruption, not authentication (encryption provides that). */
  checksum: string;
}

export type BackupErrorCode =
  | 'unencrypted_not_acknowledged' | 'weak_passphrase' | 'passphrase_required' | 'decrypt_failed'
  | 'file_too_large' | 'invalid_file' | 'unsupported_version' | 'validation_failed'
  | 'confirm_replace_required' | 'blocked' | 'import_failed';

/** Messages are generic and never contain file contents or passphrases. */
export class BackupError extends Error {
  constructor(public readonly code: BackupErrorCode, message: string, public readonly details?: readonly string[]) {
    super(message);
    this.name = 'BackupError';
  }
}

export interface ExportOptions {
  /** Encrypts with AES-256-GCM (scrypt-derived key) when set. Minimum 8 characters. */
  passphrase?: string;
  /** REQUIRED (true) when no passphrase is given, so the UI must warn that the file is readable by anyone. */
  acknowledgeUnencrypted?: boolean;
}

export type TableCounts = Record<BackupTable | 'app_settings', number>;

export interface ExportResult {
  bytes: Uint8Array;
  fileName: string;
  mimeType: string;
  encrypted: boolean;
  createdAt: number;
  counts: TableCounts;
}

export interface CsvExportOptions {
  /** Required: a CSV is always unencrypted. */
  acknowledgeUnencrypted: boolean;
  /** Prepend a UTF-8 BOM so Excel detects the encoding. Default false. */
  bom?: boolean;
}
export interface CsvResult { bytes: Uint8Array; fileName: string; mimeType: string; rows: number }

export type ImportMode = 'merge' | 'replace';

export interface ImportIssue {
  code: string;
  table?: BackupTable | 'app_settings';
  id?: string;
  /** Generic text. Never includes field values from the file. */
  message: string;
}

export interface TableImportCounts { insert: number; update: number; unchanged: number; skipped: number; softDelete: number }

export interface ImportSummary {
  mode: ImportMode;
  fileCreatedAt: number;
  fileAppVersion: string;
  fileSchemaVersion: number;
  counts: Record<BackupTable | 'app_settings', TableImportCounts>;
  warnings: ImportIssue[];
  /** Rows not taken because of the merge rules (e.g. local row is newer). Informational. */
  conflicts: ImportIssue[];
  /** Non-empty => applyImport refuses (e.g. currency lock). */
  blocking: ImportIssue[];
}

declare const preparedBrand: unique symbol;
/** Opaque handle holding the decrypted + validated file in memory. Not serialisable on purpose. */
export interface PreparedImport { readonly [preparedBrand]: true }

export interface ImportPreview extends ImportSummary {
  /** Pass to applyImport so the file is not decrypted (slow KDF) twice. */
  prepared: PreparedImport;
}

export interface ApplyImportOptions {
  mode: ImportMode;
  /** Required (true) for mode 'replace'. */
  confirmReplace?: boolean;
}

export interface BackupSnapshot {
  createdAt: number;
  counts: TableCounts;
  /** Unencrypted JSON backup bytes of the pre-import state. Keep in memory only; use exportSnapshot to save it. */
  bytes: Uint8Array;
}

export interface ImportResult extends ImportSummary {
  /** Present for mode 'replace': the state before the import, so the UI can offer 'save backup first'. */
  snapshot?: BackupSnapshot;
  outboxQueued: number;
}

export interface BackupService {
  exportBackup(opts?: ExportOptions): Promise<ExportResult>;
  exportTransactionsCsv(opts: CsvExportOptions): CsvResult;
  exportAccountsCsv(opts: CsvExportOptions): CsvResult;
  previewImport(bytes: Uint8Array, passphrase?: string, mode?: ImportMode): Promise<ImportPreview>;
  applyImport(source: ImportPreview | PreparedImport, opts: ApplyImportOptions): ImportResult;
  /** Serialises (and optionally encrypts) a snapshot returned by a replace-import. */
  exportSnapshot(snapshot: BackupSnapshot, opts?: ExportOptions): Promise<ExportResult>;
}
