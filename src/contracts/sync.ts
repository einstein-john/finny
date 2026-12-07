/**
 * Sync wire contract between the app (src/sync) and the server (server/). ADR-007 + ADR-014.
 * Order is decided by SERVER sequence numbers and server versions, never by device clocks.
 * Rows travel in wire format: snake_case column names exactly as in the local DB, JSON-serialisable.
 * Receipts, chat and enum tables are NOT synced in this iteration (see docs/adr/mvp-0002-*).
 */
export const SYNC_TABLES = [
  'accounts', 'categories', 'transactions', 'transaction_items', 'budgets',
  'recurring_rules', 'recurring_occurrences',
] as const;
export type SyncTable = (typeof SYNC_TABLES)[number];

export type WireRow = Record<string, string | number | null>;

export interface HandshakeResponse {
  serverTime: number;
  /** Optional (additive): when true the client sends editedAt = updated_at + measured clock offset (ADR-014 rule 3). */
  applyClockOffset?: boolean;
}

export interface PushChange {
  table: SyncTable;
  id: string;
  operation: 'upsert' | 'delete';
  /** Full current row (including deleted_at for deletes). */
  row: WireRow;
  /** server_version this row was last synced at; 0 = never synced. */
  baseVersion: number;
  /** Device updated_at + measured clock offset (ADR-014 rule 3). */
  editedAt: number;
  /** insert: record id. update/delete: `${id}:${baseVersion}:${operation}` (ADR-014 rule 7). */
  idempotencyKey: string;
}
export interface PushRequest { deviceId: string; changes: PushChange[] }

export interface CanonicalRow { table: SyncTable; id: string; row: WireRow; serverVersion: number; editedAt: number }
export type PushStatus = 'applied' | 'conflict_won' | 'conflict_lost' | 'rejected';
export interface PushResultItem {
  idempotencyKey: string;
  status: PushStatus;
  /** Present unless rejected. The device replaces its local row/timestamps/base_version with this. */
  canonical?: CanonicalRow;
  /** Short, non-leaky reason when rejected (validation), never internal details. */
  error?: string;
}
export interface PushResponse { results: PushResultItem[] }

export interface ConflictNotice { table: SyncTable; id: string; at: number; message: string }
export interface PullRequest { cursor: string | null; limit: number }
export interface PullChange { table: SyncTable; id: string; row: WireRow; serverVersion: number; seq: number }
export interface PullResponse { changes: PullChange[]; nextCursor: string; hasMore: boolean; notices: ConflictNotice[] }

/** Thresholds proposed in ADR-014 (all configurable). */
export const SYNC_DEFAULTS = {
  clockWarnMs: 2 * 60_000,
  clockStrongWarnMs: 60 * 60_000,
  futureToleranceMs: 5 * 60_000,
  conflictLogRetentionDays: 30,
  idempotencyRetentionDays: 14,
} as const;

/** Client-side port; the HTTP implementation lives in src/sync. */
export interface SyncTransport {
  handshake(): Promise<HandshakeResponse>;
  push(req: PushRequest): Promise<PushResponse>;
  pull(req: PullRequest): Promise<PullResponse>;
}

// ---- Additive: client-side sync types (src/sync). Not part of the HTTP wire format. ----

export type ClockWarning = 'none' | 'warn' | 'strong';
export interface SyncErrorInfo {
  stage: 'handshake' | 'push' | 'pull' | 'apply';
  /** Short machine code, never contains tokens, URLs or server internals. */
  code: string;
  retryable: boolean;
  /** Additive: how many rows/items this entry stands for (e.g. 3 dropped invalid rows). Default 1. */
  count?: number;
}
export interface SyncReport {
  ok: boolean;
  startedAt: number;
  finishedAt: number;
  pushed: number;
  conflictsWon: number;
  conflictsLost: number;
  rejected: number;
  /** Outbox groups that reached the max attempt count and are parked (status 'failed'). */
  parked: number;
  pulled: number;
  /** Pulled changes ignored (local row already at that version or newer, or pending local edit, or unknown table). */
  pullSkipped: number;
  pullPages: number;
  /** Additive: true when the page cap of this run was hit and the server still has more; run again to continue. */
  pullMore?: boolean;
  notices: ConflictNotice[];
  errors: SyncErrorInfo[];
  clockWarning: ClockWarning;
  clockOffsetMs: number | null;
}

/** Holds the session token. Implementations MUST use secure storage; never SQLite or app_settings. */
export interface TokenStore {
  get(): Promise<string | null>;
  set(token: string): Promise<void>;
  clear(): Promise<void>;
}
