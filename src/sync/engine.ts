import type { SqlDb } from '../contracts/db';
import {
  SYNC_DEFAULTS, SYNC_TABLES,
  type ClockWarning, type ConflictNotice, type PushChange, type PushResultItem, type SyncErrorInfo, type SyncReport,
  type SyncTable, type SyncTransport,
} from '../contracts/sync';
import { upsertOutbox } from '../db/outbox';
import { applyCanonical } from '../db/syncHelpers';
import { isSyncTable, toWireRow } from './columns';
import { SyncTransportError } from './errors';
import { readSyncState, writeClockOffset, writeCursor } from './syncState';

export interface SyncEngineOptions {
  pushBatchSize?: number;
  pullLimit?: number;
  /** Rejections after which an outbox row is parked (status 'failed'). */
  maxAttempts?: number;
  /** Force the ADR-014 edited_at correction on/off. Default: whatever the server's handshake asks for (else off). */
  applyClockOffset?: boolean;
  maxPullPages?: number;
}

export interface SyncEngineDeps {
  db: SqlDb;
  transport: SyncTransport;
  deviceId: string;
  now?: () => number;
  options?: SyncEngineOptions;
}

interface OutboxRow {
  id: number; entity: string; record_id: string; operation: 'insert' | 'update' | 'delete';
  payload_json: string; idempotency_key: string; attempts: number; created_at: number;
}
interface Group { table: SyncTable; recordId: string; rows: OutboxRow[]; change: PushChange; sentUpdatedAt: number | null }

type Row = Record<string, unknown>;

export function clockWarningFor(offsetMs: number): ClockWarning {
  const a = Math.abs(offsetMs);
  if (a >= SYNC_DEFAULTS.clockStrongWarnMs) return 'strong';
  if (a >= SYNC_DEFAULTS.clockWarnMs) return 'warn';
  return 'none';
}

/** No timers in here: scheduling is the SyncScheduler's job. run() never throws; failures are in the report. */
export class SyncEngine {
  private inflight: Promise<SyncReport> | null = null;
  private readonly now: () => number;
  private readonly batch: number;
  private readonly pullLimit: number;
  private readonly maxAttempts: number;
  private readonly maxPages: number;

  constructor(private readonly d: SyncEngineDeps) {
    this.now = d.now ?? Date.now;
    this.batch = Math.min(d.options?.pushBatchSize ?? 200, 200);
    this.pullLimit = d.options?.pullLimit ?? 200;
    this.maxAttempts = d.options?.maxAttempts ?? 5;
    this.maxPages = d.options?.maxPullPages ?? 10_000;
  }

  /** Single-flight: a call while a run is active returns that run's promise. */
  run(): Promise<SyncReport> {
    if (this.inflight) return this.inflight;
    const p = this.runOnce().finally(() => { this.inflight = null; });
    this.inflight = p;
    return p;
  }

  private async runOnce(): Promise<SyncReport> {
    const rep: SyncReport = {
      ok: true, startedAt: this.now(), finishedAt: 0, pushed: 0, conflictsWon: 0, conflictsLost: 0, rejected: 0,
      parked: 0, pulled: 0, pullSkipped: 0, pullPages: 0, notices: [], errors: [], clockWarning: 'none', clockOffsetMs: null,
    };
    const fail = (stage: SyncErrorInfo['stage'], e: unknown) => {
      rep.errors.push(e instanceof SyncTransportError
        ? { stage, code: e.kind, retryable: e.retryable }
        : { stage, code: stage === 'apply' ? 'apply_failed' : 'unexpected', retryable: false });
    };
    try {
      let applyOffset = this.d.options?.applyClockOffset;
      let offset = 0;
      try {
        const t0 = this.now();
        const hs = await this.d.transport.handshake();
        const t1 = this.now();
        offset = Math.round(hs.serverTime - (t0 + t1) / 2);
        rep.clockOffsetMs = offset;
        rep.clockWarning = clockWarningFor(offset);
        applyOffset ??= hs.applyClockOffset === true;
        writeClockOffset(this.d.db, offset, t1);
      } catch (e) { fail('handshake', e); return rep; }

      try { await this.pushAll(rep, applyOffset ? offset : 0); } catch (e) { fail('push', e); return rep; }
      try { await this.pullAll(rep); } catch (e) { fail(e instanceof SyncTransportError ? 'pull' : 'apply', e); }
      return rep;
    } finally {
      rep.ok = rep.errors.length === 0;
      rep.finishedAt = this.now();
    }
  }

  // ---------------------------------------------------------------- push

  private nextGroups(stuck: Set<string>): Group[] {
    const ph = SYNC_TABLES.map(() => '?').join(',');
    const heads = this.d.db.all<{ entity: string; record_id: string }>(
      `SELECT entity, record_id FROM outbox WHERE status = 'pending' AND entity IN (${ph})
       GROUP BY entity, record_id ORDER BY MIN(created_at), MIN(id) LIMIT ?`,
      [...SYNC_TABLES, this.batch + stuck.size]);
    const out: Group[] = [];
    for (const h of heads) {
      if (out.length >= this.batch) break;
      if (stuck.has(`${h.entity}/${h.record_id}`) || !isSyncTable(h.entity)) continue;
      const rows = this.d.db.all<OutboxRow>(
        "SELECT * FROM outbox WHERE status = 'pending' AND entity = ? AND record_id = ? ORDER BY id", [h.entity, h.record_id]);
      out.push({ table: h.entity, recordId: h.record_id, rows, ...this.buildChange(h.entity, h.record_id, rows, this.curOffset) });
    }
    return out;
  }

  private curOffset = 0;

  private buildChange(table: SyncTable, id: string, rows: OutboxRow[], offset: number): { change: PushChange; sentUpdatedAt: number | null } {
    const latest = rows[rows.length - 1];
    // Freshest local row wins over the (possibly older) payload snapshot.
    const cur = this.d.db.get<Row>(`SELECT * FROM ${table} WHERE id = ?`, [id]) ?? (JSON.parse(latest.payload_json) as Row);
    const updatedAt = typeof cur.updated_at === 'number' ? cur.updated_at : this.now();
    const base = typeof cur.base_version === 'number' ? cur.base_version : 0;
    return {
      sentUpdatedAt: updatedAt,
      change: {
        table, id,
        operation: latest.operation === 'delete' ? 'delete' : 'upsert',
        row: toWireRow(table, cur),
        baseVersion: base,
        editedAt: updatedAt + offset,
        idempotencyKey: latest.idempotency_key,
      },
    };
  }

  private async pushAll(rep: SyncReport, offset: number): Promise<void> {
    this.curOffset = offset;
    const stuck = new Set<string>();
    for (;;) {
      const groups = this.nextGroups(stuck);
      if (groups.length === 0) return;
      const res = await this.d.transport.push({ deviceId: this.d.deviceId, changes: groups.map((g) => g.change) });
      const byKey = new Map<string, PushResultItem>(res.results.map((r) => [r.idempotencyKey, r]));
      for (const g of groups) {
        try {
          const r = byKey.get(g.change.idempotencyKey);
          if (!r) throw new Error('missing result');
          this.applyResult(g, r, rep);
        } catch {
          rep.errors.push({ stage: 'apply', code: 'push_result_invalid', retryable: true });
        }
        const still = this.d.db.get('SELECT 1 AS x FROM outbox WHERE status = \'pending\' AND entity = ? AND record_id = ?', [g.table, g.recordId]);
        if (still) stuck.add(`${g.table}/${g.recordId}`);
      }
      if (rep.errors.length > 0) return;
    }
  }

  /** One DB transaction per record: canonical write + outbox cleanup happen together or not at all. */
  private applyResult(g: Group, r: PushResultItem, rep: SyncReport): void {
    const db = this.d.db;
    if (r.status === 'rejected') {
      db.transaction(() => {
        for (const o of g.rows) {
          const attempts = o.attempts + 1;
          const parked = attempts >= this.maxAttempts;
          db.run('UPDATE outbox SET attempts = ?, last_error = ?, status = ? WHERE id = ?',
            [attempts, shortError(r.error), parked ? 'failed' : 'pending', o.id]);
          if (parked) rep.parked++;
        }
      });
      rep.rejected++;
      return;
    }
    const c = r.canonical;
    if (!c || c.table !== g.table || c.id !== g.recordId || !Number.isSafeInteger(c.serverVersion) || c.serverVersion < 1) {
      throw new Error('invalid canonical');
    }
    let applied = false;
    db.transaction(() => {
      const local = db.get<Row>(`SELECT updated_at, base_version FROM ${g.table} WHERE id = ?`, [g.recordId]);
      const editedMeanwhile = local !== undefined && local.updated_at !== g.sentUpdatedAt;
      if (!editedMeanwhile) {
        applyCanonical(db, g.table, g.recordId, c.row, c.serverVersion);
        db.run('DELETE FROM outbox WHERE id IN (' + g.rows.map(() => '?').join(',') + ')', g.rows.map((o) => o.id));
        applied = true;
        return;
      }
      // The user edited this record while the request was in flight: keep that edit, move it onto the new base.
      db.run(`UPDATE ${g.table} SET base_version = ? WHERE id = ? AND base_version < ?`, [c.serverVersion, g.recordId, c.serverVersion]);
      db.run("DELETE FROM outbox WHERE status = 'pending' AND entity = ? AND record_id = ?", [g.table, g.recordId]);
      const cur = db.get<Row>(`SELECT * FROM ${g.table} WHERE id = ?`, [g.recordId])!;
      upsertOutbox(db, {
        entity: g.table, recordId: g.recordId, operation: cur.deleted_at === null ? 'update' : 'delete',
        payload: cur, baseVersion: cur.base_version as number, createdAt: this.now(),
      });
    });
    if (r.status === 'applied') rep.pushed++;
    else if (r.status === 'conflict_won') { rep.pushed++; rep.conflictsWon++; }
    else if (r.status === 'conflict_lost') {
      rep.conflictsLost++;
      if (applied) rep.notices.push({ table: g.table, id: g.recordId, at: this.now(), message: 'Your change was replaced by a newer edit from another device.' });
    }
  }

  // ---------------------------------------------------------------- pull

  private async pullAll(rep: SyncReport): Promise<void> {
    const db = this.d.db;
    let cursor = readSyncState(db).cursor;
    for (let page = 0; page < this.maxPages; page++) {
      const resp = await this.d.transport.pull({ cursor, limit: this.pullLimit });
      rep.pullPages++;
      let pulled = 0; let skipped = 0;
      db.transaction(() => {
        for (const ch of resp.changes) {
          if (!isSyncTable(ch.table)) { skipped++; continue; }
          const local = db.get<{ base_version: number }>(`SELECT base_version FROM ${ch.table} WHERE id = ?`, [ch.id]);
          const pending = db.get("SELECT 1 AS x FROM outbox WHERE status = 'pending' AND entity = ? AND record_id = ?", [ch.table, ch.id]);
          if (pending || (local && local.base_version >= ch.serverVersion)) { skipped++; continue; }
          applyCanonical(db, ch.table, ch.id, ch.row, ch.serverVersion); // deletes arrive as rows with deleted_at set
          pulled++;
        }
        writeCursor(db, resp.nextCursor, this.now());
      });
      rep.pulled += pulled; rep.pullSkipped += skipped;
      for (const n of resp.notices) rep.notices.push(n as ConflictNotice);
      if (!resp.hasMore) return;
      if (resp.nextCursor === cursor && resp.changes.length === 0) {
        rep.errors.push({ stage: 'pull', code: 'no_progress', retryable: false });
        return;
      }
      cursor = resp.nextCursor;
    }
  }
}

function shortError(e: string | undefined): string {
  return (e ?? 'rejected').replace(/[^\x20-\x7e]/g, '').slice(0, 120);
}
