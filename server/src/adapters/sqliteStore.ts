/**
 * better-sqlite3 implementation of SyncStore. TEST-ONLY: it exercises the same SQL as the D1 store
 * (D1 is SQLite) so engine + SQL behaviour is covered without Workers. Not bundled into the Worker.
 * A production Node adapter would follow the same shape (see docs/server.md).
 */
import { readFileSync } from 'fs';
import { join } from 'path';
import type BetterSqlite3 from 'better-sqlite3';
import type { SyncTable } from '../../../src/contracts/sync';
import type { CommitPlan, IdempotencyRecord, PulledRow, RetentionPolicy, StoredNotice, StoredRow, SyncStore } from '../core/types';
import * as q from './sql';

export class SqliteSyncStore implements SyncStore {
  /** Test hook: runs right before a commit's transaction, to simulate a concurrent writer. */
  beforeCommit?: () => void;

  constructor(readonly db: BetterSqlite3.Database) {}

  static migrate(db: BetterSqlite3.Database): void {
    // 0002 is Better Auth's tables (not needed by the store tests).
    for (const f of ['0001_init.sql', '0003_idempotency_payload_hash.sql']) {
      db.exec(readFileSync(join(__dirname, '../../migrations', f), 'utf8'));
    }
  }

  private all(s: q.Stmt): Record<string, unknown>[] {
    return this.db.prepare(s.sql).all(...s.params) as Record<string, unknown>[];
  }

  async getRows(userId: string, table: SyncTable, ids: readonly string[]): Promise<StoredRow[]> {
    return q.chunk(ids).flatMap((part) => this.all(q.selectRows(userId, table, part)).map(q.toStoredRow));
  }

  async getIdempotency(userId: string, deviceId: string, keys: readonly string[]): Promise<IdempotencyRecord[]> {
    return q.chunk(keys).flatMap((part) => this.all(q.selectIdempotency(userId, deviceId, part)).map(q.toIdempotency));
  }

  async getExistingRefs(userId: string, ids: readonly string[]): Promise<Set<string>> {
    const out = new Set<string>();
    for (const part of q.chunk(ids)) {
      for (const r of this.all(q.selectExistingRefs(userId, part))) out.add(`${String(r.table_name)}/${String(r.id)}`);
    }
    return out;
  }

  async countRows(userId: string): Promise<number> {
    return Number(this.all(q.countRowsStmt(userId))[0]?.n ?? 0);
  }

  async commit(plan: CommitPlan): Promise<void> {
    const hook = this.beforeCommit;
    this.beforeCommit = undefined;
    hook?.();
    const stmts = q.commitStatements(plan);
    const tx = this.db.transaction(() => {
      for (const s of stmts) this.db.prepare(s.sql).run(...s.params);
    });
    try {
      tx();
    } catch (e) {
      throw q.mapCommitError(e);
    }
  }

  async pullRows(userId: string, afterSeq: number, limit: number): Promise<PulledRow[]> {
    return this.all(q.selectPullRows(userId, afterSeq, limit)).map(q.toPulledRow);
  }

  async pullNotices(userId: string, deviceId: string, afterId: number, limit: number): Promise<StoredNotice[]> {
    return this.all(q.selectNotices(userId, deviceId, afterId, limit)).map(q.toNotice);
  }

  async touchDevice(userId: string, deviceId: string, now: number, maxDevices: number): Promise<boolean> {
    const s = q.upsertDevice(userId, deviceId, now, maxDevices);
    return this.db.prepare(s.sql).run(...s.params).changes > 0;
  }

  async purgeExpired(policy: RetentionPolicy): Promise<void> {
    this.db.transaction(() => {
      for (const s of q.purgeStatements(policy)) this.db.prepare(s.sql).run(...s.params);
    })();
  }
}
