/**
 * Cloudflare D1 implementation of SyncStore.
 *
 * D1 semantics relied on (developers.cloudflare.com/d1/worker-api/d1-database, checked 2026-12):
 * - batch() runs its statements in order inside ONE SQLite transaction; if any statement fails, none apply.
 * - No interactive transactions and no BEGIN/COMMIT: so reads happen before the batch, and the batch carries
 *   optimistic-concurrency guards (sync_guard CHECK) that abort it if a row moved since it was read.
 * - Max 100 bound parameters per statement (IN lists are chunked); a batch counts as one query toward the
 *   per-invocation query limit (50 Free / 1000 Paid).
 * NOT verified against a live D1 instance: the maximum number of statements per batch (a 200-change push is
 * roughly 4-6 statements per change), and the exact error text of constraint failures (mapCommitError).
 */
import type { D1Database, D1PreparedStatement } from '@cloudflare/workers-types';
import type { SyncTable } from '../../../src/contracts/sync';
import type { CommitPlan, IdempotencyRecord, PulledRow, RetentionPolicy, StoredNotice, StoredRow, SyncStore } from '../core/types';
import * as q from './sql';

export class D1SyncStore implements SyncStore {
  constructor(private readonly db: D1Database) {}

  private prep(s: q.Stmt): D1PreparedStatement {
    return this.db.prepare(s.sql).bind(...s.params);
  }

  private async all(s: q.Stmt): Promise<Record<string, unknown>[]> {
    const res = await this.prep(s).all<Record<string, unknown>>();
    return res.results ?? [];
  }

  async getRows(userId: string, table: SyncTable, ids: readonly string[]): Promise<StoredRow[]> {
    const out: StoredRow[] = [];
    for (const part of q.chunk(ids)) out.push(...(await this.all(q.selectRows(userId, table, part))).map(q.toStoredRow));
    return out;
  }

  async getIdempotency(userId: string, deviceId: string, keys: readonly string[]): Promise<IdempotencyRecord[]> {
    const out: IdempotencyRecord[] = [];
    for (const part of q.chunk(keys)) {
      out.push(...(await this.all(q.selectIdempotency(userId, deviceId, part))).map(q.toIdempotency));
    }
    return out;
  }

  async getExistingRefs(userId: string, ids: readonly string[]): Promise<Set<string>> {
    const out = new Set<string>();
    for (const part of q.chunk(ids)) {
      for (const r of await this.all(q.selectExistingRefs(userId, part))) out.add(`${String(r.table_name)}/${String(r.id)}`);
    }
    return out;
  }

  async countRows(userId: string): Promise<number> {
    return Number((await this.all(q.countRowsStmt(userId)))[0]?.n ?? 0);
  }

  async commit(plan: CommitPlan): Promise<void> {
    const stmts = q.commitStatements(plan);
    if (stmts.length === 0) return;
    try {
      await this.db.batch(stmts.map((s) => this.prep(s)));
    } catch (e) {
      throw q.mapCommitError(e);
    }
  }

  async pullRows(userId: string, afterSeq: number, limit: number): Promise<PulledRow[]> {
    return (await this.all(q.selectPullRows(userId, afterSeq, limit))).map(q.toPulledRow);
  }

  async pullNotices(userId: string, deviceId: string, afterId: number, limit: number): Promise<StoredNotice[]> {
    return (await this.all(q.selectNotices(userId, deviceId, afterId, limit))).map(q.toNotice);
  }

  async touchDevice(userId: string, deviceId: string, now: number, maxDevices: number): Promise<boolean> {
    const res = await this.prep(q.upsertDevice(userId, deviceId, now, maxDevices)).run();
    return (res.meta?.changes ?? 0) > 0;
  }

  async purgeExpired(policy: RetentionPolicy): Promise<void> {
    await this.db.batch(q.purgeStatements(policy).map((s) => this.prep(s)));
  }
}
