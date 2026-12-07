/**
 * Sync engine (ADR-007 + ADR-014). Pure TypeScript: depends only on the SyncStore port and the wire contract.
 *
 * Ordering is decided by server versions and server sequence numbers. Device clocks are only consulted to
 * break a REAL conflict (baseVersion < serverVersion), and only after clamping stamps from the future.
 * userId always comes from the authenticated session (adapter), never from the request body.
 */
import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex } from '@noble/hashes/utils.js';
import { SYNC_FOREIGN_KEYS, SYNC_QUOTAS } from '../../../src/contracts/limits';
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
  constructor(public readonly status: 400 | 403 | 413, message: string) {
    super(message);
    this.name = 'RequestError';
  }
}

export interface SyncEngineOptions {
  now?: () => number;
  maxRowsPerUser?: number;
  maxDevicesPerUser?: number;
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
  private readonly maxRows: number;
  private readonly maxDevices: number;

  constructor(private readonly store: SyncStore, opts: SyncEngineOptions = {}) {
    this.maxRows = opts.maxRowsPerUser ?? SYNC_QUOTAS.maxRowsPerUser;
    this.maxDevices = opts.maxDevicesPerUser ?? SYNC_QUOTAS.maxDevicesPerUser;
    this.now = opts.now ?? Date.now;
    this.futureToleranceMs = opts.futureToleranceMs ?? SYNC_DEFAULTS.futureToleranceMs;
    this.maxAttempts = opts.maxCommitAttempts ?? 3;
  }

  async handshake(userId: string, deviceId: string | null): Promise<HandshakeResponse> {
    const serverTime = this.now();
    if (deviceId !== null) {
      if (!isDeviceId(deviceId)) throw new RequestError(400, 'invalid deviceId');
      if ((await this.store.touchDevice(userId, deviceId, serverTime, this.maxDevices)) === false) {
        throw new RequestError(403, 'quota_exceeded');
      }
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
    if ((await this.store.touchDevice(userId, deviceId, receivedAt, this.maxDevices)) === false) {
      return {
        results: validated.map((v): PushResultItem => ({
          idempotencyKey: v.ok ? v.change.idempotencyKey : v.idempotencyKey,
          status: 'rejected',
          error: v.ok ? 'quota_exceeded' : v.error,
        })),
      };
    }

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

    // Idempotency (ADR-014 rule 7): a stored result is only replayed for the SAME payload. The same key with a
    // different payload (e.g. an insert re-queued after sign-out/sign-in, with local edits made meanwhile) is a
    // NEW change, evaluated normally and recorded under the new hash.
    const hashes = new Map<PushChange, string>(ok.map((c) => [c, payloadHash(c)]));
    const stored = new Map<string, IdempotencyRecord>();
    const keys = [...new Set(ok.map((c) => c.idempotencyKey))];
    for (const rec of await this.store.getIdempotency(userId, deviceId, keys)) stored.set(rec.key, rec);
    const isReplay = (c: PushChange) => {
      const rec = stored.get(c.idempotencyKey);
      return rec !== undefined && rec.payloadHash !== null && rec.payloadHash === hashes.get(c);
    };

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

    const fresh = ok.filter((c) => !isReplay(c));
    const rejects = await this.preChecks(userId, fresh, state);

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
      if (isReplay(c)) return stored.get(c.idempotencyKey)!.result; // retry of the same payload: same result, no second version bump
      const why = rejects.get(c);
      if (why) return { idempotencyKey: c.idempotencyKey, status: 'rejected', error: why };
      guard(c.table, c.id);
      const result = this.decideOne(c, deviceId, receivedAt, state, plan);
      if (result.status !== 'rejected') {
        const payloadHashHex = hashes.get(c)!;
        stored.set(c.idempotencyKey, { key: c.idempotencyKey, result, payloadHash: payloadHashHex });
        plan.idempotency.push({ key: c.idempotencyKey, result, deviceId, payloadHash: payloadHashHex });
      }
      return result;
    });
    return { plan, results };
  }

  /**
   * Cheap per-batch checks that need the DB: per-user row quota and parent existence ('missing_parent').
   * Returns the changes to reject with their error. Parents may live in the same batch (accepted), but a parent
   * that is itself rejected does not count, so rejection is resolved to a fixpoint.
   */
  private async preChecks(
    userId: string, changes: PushChange[], state: Map<string, StoredRow>,
  ): Promise<Map<PushChange, string>> {
    const rejects = new Map<PushChange, string>();

    // Quota: only NEW rows count, and the count query only runs when the batch has any.
    const seenNew = new Set<string>();
    const newChanges = changes.filter((c) => !state.has(rowKey(c.table, c.id)));
    const newKeys = newChanges.filter((c) => !seenNew.has(rowKey(c.table, c.id)) && seenNew.add(rowKey(c.table, c.id)));
    if (newKeys.length > 0) {
      const room = Math.max(0, this.maxRows - (await this.store.countRows(userId)));
      const allowed = new Set(newKeys.slice(0, room).map((c) => rowKey(c.table, c.id)));
      for (const c of newChanges) if (!allowed.has(rowKey(c.table, c.id))) rejects.set(c, 'quota_exceeded');
    }

    // Parents.
    const refsOf = (c: PushChange): string[] => {
      const out: string[] = [];
      for (const [col, parent] of SYNC_FOREIGN_KEYS[c.table] ?? []) {
        const v = c.row[col];
        if (typeof v === 'string') out.push(`${parent}/${v}`);
      }
      return out;
    };
    const wanted = new Set<string>();
    for (const c of changes) for (const r of refsOf(c)) wanted.add(r.slice(r.indexOf('/') + 1));
    if (wanted.size === 0) return rejects;
    const existing = await this.store.getExistingRefs(userId, [...wanted]);
    for (let changed = true; changed;) {
      changed = false;
      const inBatch = new Set(changes.filter((c) => !rejects.has(c)).map((c) => rowKey(c.table, c.id)));
      for (const c of changes) {
        if (rejects.has(c)) continue;
        if (refsOf(c).some((r) => !existing.has(r) && !inBatch.has(r))) {
          rejects.set(c, 'missing_parent');
          changed = true;
        }
      }
    }
    return rejects;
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

/** Stable JSON: object keys sorted recursively, so the hash does not depend on key order. */
function canonicalJson(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canonicalJson).join(',')}]`;
  if (typeof v === 'object' && v !== null) {
    const o = v as Record<string, unknown>;
    return `{${Object.keys(o).sort().map((k) => `${JSON.stringify(k)}:${canonicalJson(o[k])}`).join(',')}}`;
  }
  return JSON.stringify(v) ?? 'null';
}

/** SHA-256 hex over the canonical change identity + content (editedAt/idempotencyKey excluded: they do not change meaning). */
export function payloadHash(c: PushChange): string {
  const text = canonicalJson({ table: c.table, id: c.id, operation: c.operation, row: c.row, baseVersion: c.baseVersion });
  return bytesToHex(sha256(new TextEncoder().encode(text)));
}

function canonicalOf(r: StoredRow): CanonicalRow {
  return { table: r.table, id: r.id, row: r.row, serverVersion: r.serverVersion, editedAt: r.editedAt };
}
