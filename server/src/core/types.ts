/**
 * Server-side sync types. Framework-free: depends only on the wire contract (src/contracts/sync.ts).
 * Nothing in server/src/core may import Hono, Workers, D1, Node or Better Auth.
 */
import type { PushResultItem, SyncTable, WireRow } from '../../../src/contracts/sync';

/** Current server copy of one synced row, always scoped to one user. */
export interface StoredRow {
  table: SyncTable;
  id: string;
  row: WireRow;
  /** +1 on every accepted write; 0 never stored. */
  serverVersion: number;
  /** Server receipt time of the last accepted write (epoch ms). */
  serverUpdatedAt: number;
  /** Corrected (clamped) edited_at of the winning write (epoch ms). */
  editedAt: number;
  /** device_id of the last accepted writer. */
  deviceId: string;
  /** Global monotonic change sequence of the last accepted write (pull cursor). */
  seq: number;
}

export interface IdempotencyRecord {
  key: string;
  result: PushResultItem;
}

/**
 * Optimistic-concurrency guard: the whole commit must fail with ConcurrentWriteError unless the row is
 * still at `version` (0 = row must not exist). One guard per row touched by a decision, from the DB read.
 */
export interface VersionGuard { table: SyncTable; id: string; version: number }

/** One accepted write, applied in plan order (a row may be written more than once per plan). */
export interface RowWrite {
  table: SyncTable;
  id: string;
  newVersion: number;
  row: WireRow;
  editedAt: number;
  deviceId: string;
}

export interface ConflictLogEntry {
  table: SyncTable;
  id: string;
  /** The losing version of the row, kept for recovery/support. */
  losingRow: WireRow;
  losingEditedAt: number;
  losingDeviceId: string;
  winningDeviceId: string;
  serverVersion: number;
}

export interface NoticeEntry {
  /** Device that lost the conflict and should be told. */
  deviceId: string;
  table: SyncTable;
  id: string;
  message: string;
}

/** Everything one push decided, committed atomically (all or nothing). */
export interface CommitPlan {
  userId: string;
  deviceId: string;
  now: number;
  guards: VersionGuard[];
  writes: RowWrite[];
  idempotency: (IdempotencyRecord & { deviceId: string })[];
  conflicts: ConflictLogEntry[];
  notices: NoticeEntry[];
}

export interface PulledRow { table: SyncTable; id: string; row: WireRow; serverVersion: number; seq: number }
export interface StoredNotice { id: number; table: SyncTable; rowId: string; at: number; message: string }

export interface RetentionPolicy {
  idempotencyBefore: number;
  conflictLogBefore: number;
  noticesBefore: number;
  /** Superseded change-log entries older than this are dropped (never the latest version of a row). */
  changesBefore: number;
}

/**
 * Thrown by a store when `commit` lost a race (a row moved past `expectedVersion`, or a unique key was
 * taken concurrently). Nothing was written; the engine re-reads and re-decides.
 */
export class ConcurrentWriteError extends Error {
  constructor() {
    super('concurrent write');
    this.name = 'ConcurrentWriteError';
  }
}

/**
 * Persistence port. EVERY method is scoped by userId; implementations must never return or touch rows of
 * another user. The engine never passes a client-supplied user id.
 */
export interface SyncStore {
  getRows(userId: string, table: SyncTable, ids: readonly string[]): Promise<StoredRow[]>;
  getIdempotency(userId: string, deviceId: string, keys: readonly string[]): Promise<IdempotencyRecord[]>;
  /** Atomic. Throws ConcurrentWriteError on a version/unique race, any other error is internal. */
  commit(plan: CommitPlan): Promise<void>;
  pullRows(userId: string, afterSeq: number, limit: number): Promise<PulledRow[]>;
  pullNotices(userId: string, deviceId: string, afterId: number, limit: number): Promise<StoredNotice[]>;
  touchDevice(userId: string, deviceId: string, now: number): Promise<void>;
  purgeExpired(policy: RetentionPolicy): Promise<void>;
}
