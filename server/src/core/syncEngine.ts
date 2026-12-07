/**
 * Sync engine (ADR-007 + ADR-014). Pure TypeScript: depends only on the SyncStore port and the wire contract.
 *
 * Ordering is decided by server versions and server sequence numbers. Device clocks are only consulted to
 * break a REAL conflict (baseVersion < serverVersion), and only after clamping stamps from the future.
 * userId always comes from the authenticated session (adapter), never from the request body.
 */
import {
  SYNC_DEFAULTS,
  type CanonicalRow, type ConflictNotice, type HandshakeResponse, type PullResponse,
  type PushChange, type PushResponse, type PushResultItem, type SyncTable,
} from '../../../src/contracts/sync';
import {
  ConcurrentWriteError,
  type CommitPlan, type IdempotencyRecord, type StoredRow, type SyncStore, type VersionGuard,
} from './types';
import { LIMITS, isDeviceId, validateChange } from './validators';

/** Malformed request as a whole (bad envelope). Per-change problems are reported per change instead. */
export class RequestError extends Error {
  constructor(public readonly status: 400 | 413, message: string) {
    super(message);
    this.name = 'RequestError';
  }
}

export interface SyncEngineOptions {
  now?: () => number;
  futureToleranceMs?: number;
  maxCommitAttempts?: number;
}

const DAY_MS = 86_400_000;
const CURSOR_RE = /^(\d{1,15})\.(\d{1,15})$/;
const rowKey = (table: SyncTable, id: string) => `${table}/${id}`;
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

export function encodeCursor(seq: number, noticeId: number): string {
  return `${seq}.${noticeId}`;
}
export function decodeCursor(cursor: string | null): { seq: number; noticeId: number } {
  if (cursor === null) return { seq: 0, noticeId: 0 };
  const m = CURSOR_RE.exec(cursor);
  if (!m) throw new RequestError(400, 'invalid cursor');
  return { seq: Number(m[1]), noticeId: Number(m[2]) };
}

export class SyncEngine {
  private readonly now: () => number;
  private readonly futureToleranceMs: number;
  private readonly maxAttempts: number;

  constructor(private readonly store: SyncStore, opts: SyncEngineOptions = {}) {
    this.now = opts.now ?? Date.now;
    this.futureToleranceMs = opts.futureToleranceMs ?? SYNC_DEFAULTS.futureToleranceMs;
    this.maxAttempts = opts.maxCommitAttempts ?? 3;
  }

  async handshake(userId: string, deviceId: string | null): Promise<HandshakeResponse> {
    const serverTime = this.now();
    if (deviceId !== null) {
      if (!isDeviceId(deviceId)) throw new RequestError(400, 'invalid deviceId');
      await this.store.touchDevice(userId, deviceId, serverTime);
    }
    return { serverTime };
  }

  async push(userId: string, body: unknown): Promise<PushResponse> {
    if (!isObj(body)) throw new RequestError(400, 'invalid request');
    const { deviceId, changes } = body;
    if (!isDeviceId(deviceId)) throw new RequestError(400, 'invalid deviceId');
    if (!Array.isArray(changes)) throw new RequestError(400, 'invalid request');
    if (changes.length > LIMITS.maxChangesPerPush) throw new RequestError(413, 'too many changes');

    const receivedAt = this.now();
    const validated = changes.map(validateChange);
    if (changes.length === 0) return { results: [] };
    await this.store.touchDevice(userId, deviceId, receivedAt);

    for (let attempt = 1; ; attempt++) {
      const { plan, results } = await this.decide(userId, deviceId, receivedAt, validated);
      try {
        if (plan.guards.length > 0 || plan.idempotency.length > 0) await this.store.commit(plan);
        return { results };
      } catch (e) {
        if (e instanceof ConcurrentWriteError && attempt < this.maxAttempts) continue;
        throw e;
      }
    }
  }

  /** Reads current state and decides every change in order. No writes happen here. */
  private async decide(
    userId: string, deviceId: string, receivedAt: number, validated: ReturnType<typeof validateChange>[],
  ): Promise<{ plan: CommitPlan; results: PushResultItem[] }> {
    const ok = validated.flatMap((v) => (v.ok ? [v.change] : []));

    const stored = new Map<string, PushResultItem>();
    const keys = [...new Set(ok.map((c) => c.idempotencyKey))];
    for (const rec of await this.store.getIdempotency(userId, deviceId, keys)) stored.set(rec.key, rec.result);

    const state = new Map<string, StoredRow>();
    const byTable = new Map<SyncTable, Set<string>>();
    for (const c of ok) {
      if (!byTable.has(c.table)) byTable.set(c.table, new Set());
      byTable.get(c.table)!.add(c.id);
    }
    for (const [table, ids] of byTable) {
      for (const r of await this.store.getRows(userId, table, [...ids])) {
        if (r.table === table && ids.has(r.id)) state.set(rowKey(r.table, r.id), r);
      }
    }

    const plan: CommitPlan = {
      userId, deviceId, now: receivedAt, guards: [], writes: [], idempotency: [], conflicts: [], notices: [],
    };
    const guarded = new Set<string>();
    const guard = (table: SyncTable, id: string) => {
      const k = rowKey(table, id);
      if (guarded.has(k)) return;
      guarded.add(k);
      const g: VersionGuard = { table, id, version: state.get(k)?.serverVersion ?? 0 };
      plan.guards.push(g);
    };

    const results: PushResultItem[] = validated.map((v) => {
      if (!v.ok) return { idempotencyKey: v.idempotencyKey, status: 'rejected', error: v.error };
      const c = v.change;
      const prior = stored.get(c.idempotencyKey);
      if (prior) return prior; // retry: same result, no second version bump
      guard(c.table, c.id);
      const result = this.decideOne(c, deviceId, receivedAt, state, plan);
      if (result.status !== 'rejected') {
        stored.set(c.idempotencyKey, result);
        const rec: IdempotencyRecord & { deviceId: string } = { key: c.idempotencyKey, result, deviceId };
        plan.idempotency.push(rec);
      }
      return result;
    });
    return { plan, results };
  }

  private decideOne(
    c: PushChange, deviceId: string, receivedAt: number, state: Map<string, StoredRow>, plan: CommitPlan,
  ): PushResultItem {
    const k = rowKey(c.table, c.id);
    const cur = state.get(k);
    const curVersion = cur?.serverVersion ?? 0;
    // ADR-014: clamp stamps from the future to server receipt time (clamp, don't reject).
    const editedAt = c.editedAt > receivedAt + this.futureToleranceMs ? receivedAt : c.editedAt;

    if (c.baseVersion > curVersion) {
      return { idempotencyKey: c.idempotencyKey, status: 'rejected', error: 'unknown baseVersion' };
    }

    const accept = (status: 'applied' | 'conflict_won'): PushResultItem => {
      const next: StoredRow = {
        table: c.table, id: c.id, row: c.row, serverVersion: curVersion + 1,
        serverUpdatedAt: receivedAt, editedAt, deviceId, seq: cur?.seq ?? 0,
      };
      state.set(k, next);
      plan.writes.push({ table: c.table, id: c.id, newVersion: next.serverVersion, row: c.row, editedAt, deviceId });
      return { idempotencyKey: c.idempotencyKey, status, canonical: canonicalOf(next) };
    };

    // Sequential edit: the device saw the latest version. No clock comparison at all.
    if (c.baseVersion === curVersion) return accept('applied');

    // Real concurrent edit (cur exists because curVersion > baseVersion >= 0). Later corrected edited_at
    // wins the WHOLE row, deleted_at included (so a later edit revives a delete, a later delete wins).
    // Tie: the stored version stays (deterministic; the server is the single arbiter).
    const existing = cur as StoredRow;
    if (editedAt > existing.editedAt) {
      const result = accept('conflict_won');
      plan.conflicts.push({
        table: c.table, id: c.id, losingRow: existing.row, losingEditedAt: existing.editedAt,
        losingDeviceId: existing.deviceId, winningDeviceId: deviceId, serverVersion: existing.serverVersion,
      });
      plan.notices.push({
        deviceId: existing.deviceId, table: c.table, id: c.id,
        message: 'Your earlier change was replaced by a newer edit from another device.',
      });
      return result;
    }
    plan.conflicts.push({
      table: c.table, id: c.id, losingRow: c.row, losingEditedAt: editedAt,
      losingDeviceId: deviceId, winningDeviceId: existing.deviceId, serverVersion: existing.serverVersion,
    });
    plan.notices.push({
      deviceId, table: c.table, id: c.id,
      message: 'Your change was not applied because a newer edit from another device exists.',
    });
    return { idempotencyKey: c.idempotencyKey, status: 'conflict_lost', canonical: canonicalOf(existing) };
  }

  async pull(userId: string, deviceId: string | null, body: unknown): Promise<PullResponse> {
    if (!isDeviceId(deviceId)) throw new RequestError(400, 'invalid deviceId');
    if (!isObj(body)) throw new RequestError(400, 'invalid request');
    const { cursor, limit } = body;
    if (cursor !== null && typeof cursor !== 'string') throw new RequestError(400, 'invalid cursor');
    let max: number = LIMITS.defaultPullLimit;
    if (limit !== undefined) {
      if (typeof limit !== 'number' || !Number.isSafeInteger(limit) || limit < 1) {
        throw new RequestError(400, 'invalid limit');
      }
      max = Math.min(limit, LIMITS.maxPullLimit);
    }
    const from = decodeCursor(cursor as string | null);

    const rows = await this.store.pullRows(userId, from.seq, max + 1);
    const notices = await this.store.pullNotices(userId, deviceId, from.noticeId, LIMITS.maxNoticesPerPull + 1);
    const pageRows = rows.slice(0, max);
    const pageNotices = notices.slice(0, LIMITS.maxNoticesPerPull);
    const lastSeq = pageRows.length ? pageRows[pageRows.length - 1].seq : from.seq;
    const lastNotice = pageNotices.length ? pageNotices[pageNotices.length - 1].id : from.noticeId;

    return {
      changes: pageRows.map((r) => ({ table: r.table, id: r.id, row: r.row, serverVersion: r.serverVersion, seq: r.seq })),
      nextCursor: encodeCursor(lastSeq, lastNotice),
      hasMore: rows.length > max || notices.length > LIMITS.maxNoticesPerPull,
      notices: pageNotices.map((n): ConflictNotice => ({ table: n.table, id: n.rowId, at: n.at, message: n.message })),
    };
  }

  /** Retention (ADR-014): idempotency 14 days, conflict log 30 days. Run from a scheduled job. */
  async purge(): Promise<void> {
    const now = this.now();
    await this.store.purgeExpired({
      idempotencyBefore: now - SYNC_DEFAULTS.idempotencyRetentionDays * DAY_MS,
      conflictLogBefore: now - SYNC_DEFAULTS.conflictLogRetentionDays * DAY_MS,
      noticesBefore: now - SYNC_DEFAULTS.conflictLogRetentionDays * DAY_MS,
      changesBefore: now - SYNC_DEFAULTS.conflictLogRetentionDays * DAY_MS,
    });
  }
}

function canonicalOf(r: StoredRow): CanonicalRow {
  return { table: r.table, id: r.id, row: r.row, serverVersion: r.serverVersion, editedAt: r.editedAt };
}
