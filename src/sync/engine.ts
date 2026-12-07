import type { SqlDb } from '../contracts/db';
import {
  SYNC_DEFAULTS, SYNC_TABLES,
  type ClockWarning, type ConflictNotice, type PushChange, type PushResultItem, type SyncErrorInfo, type SyncReport,
  type SyncTable, type SyncTransport, type WireRow,
} from '../contracts/sync';
import { SYNC_FOREIGN_KEYS } from '../contracts/limits';
import { upsertOutbox } from '../db/outbox';
import { applyCanonical } from '../db/syncHelpers';
import { isSyncTable, isUuid, sanitizeWireRow, toWireRow } from './columns';
import { SyncTransportError } from './errors';
import { PARKED_KEY, readSyncState, writeClockOffset, writeCursor } from './syncState';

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

/** Pages fetched per run. The server cannot keep a client busy forever with hasMore:true; the next run continues. */
export const DEFAULT_MAX_PULL_PAGES = 50;
const MAX_PAGE_ROWS = 2000;
const MAX_PARKED = 200;

/** A validated pulled row waiting to be applied. */
interface Cand { table: SyncTable; id: string; row: WireRow; version: number }
interface PageData { nextCursor: string; notices: ConflictNotice[]; cands: Cand[]; invalid: number; unknownTable: number }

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
    this.maxPages = d.options?.maxPullPages ?? DEFAULT_MAX_PULL_PAGES;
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

  /**
   * Pull design (fixes the "FK across page boundaries wedges a new device" bug).
   *
   * Chosen: fetch up to `maxPages` pages FIRST (network, async), then apply them in ONE synchronous DB
   * transaction and persist the cursor in that same transaction. Why: a db.transaction cannot span awaits (other
   * writes would join it), a per-page transaction can see a child before its parent, and rolling the cursor back
   * on an FK failure repeats the same page forever. Inside the transaction foreign keys are deferred, and before
   * applying we resolve parents ourselves (SYNC_FOREIGN_KEYS): a row whose parent exists neither locally nor in
   * the rows being applied is PARKED (persisted in app_settings, retried every run, reported once), never applied,
   * never blocking the cursor. SQLite re-checks deferred FKs at COMMIT as the final safety net.
   * If the page cap is hit with more data pending, we cut at the last page boundary where everything resolves
   * (a parent may be on the next page); only if no such boundary exists are the orphans parked.
   * Rows that fail validation or a constraint are dropped individually (savepoint) and counted, not fatal.
   */
  private async pullAll(rep: SyncReport): Promise<void> {
    const db = this.d.db;
    let cursor = readSyncState(db).cursor;
    const pages: PageData[] = [];
    let more = false;
    let fetchError: unknown = null;
    let stopError: SyncErrorInfo | null = null;
    for (let page = 0; page < this.maxPages; page++) {
      let resp: Awaited<ReturnType<SyncTransport['pull']>>;
      try { resp = await this.d.transport.pull({ cursor, limit: this.pullLimit }); } catch (e) { fetchError = e; break; }
      rep.pullPages++;
      if (!resp || !Array.isArray(resp.changes) || typeof resp.nextCursor !== 'string' || resp.nextCursor === '') {
        stopError = { stage: 'pull', code: 'invalid_response', retryable: false }; break;
      }
      if (resp.changes.length > MAX_PAGE_ROWS) { stopError = { stage: 'pull', code: 'page_too_large', retryable: false }; break; }
      pages.push(this.validatePage(resp));
      more = resp.hasMore === true;
      if (!more) break;
      if (resp.nextCursor === cursor && resp.changes.length === 0) {
        stopError = { stage: 'pull', code: 'no_progress', retryable: false };
        more = false;
        break;
      }
      cursor = resp.nextCursor;
    }
    if (pages.length > 0) this.applyPages(pages, more, rep);
    if (stopError) rep.errors.push(stopError);
    if (fetchError !== null) throw fetchError;
  }

  private validatePage(resp: Awaited<ReturnType<SyncTransport['pull']>>): PageData {
    const cands: Cand[] = [];
    let invalid = 0; let unknownTable = 0;
    for (const ch of resp.changes) {
      // A table this app version does not know (newer server): ignored, not an error (forward compatibility).
      if (ch && typeof ch.table === 'string' && !isSyncTable(ch.table)) { unknownTable++; continue; }
      const row = ch && isSyncTable(ch.table) && isUuid(ch.id) && Number.isSafeInteger(ch.serverVersion) && ch.serverVersion >= 1
        ? sanitizeWireRow(ch.table, ch.id, ch.row) : null;
      if (!row) { invalid++; continue; }
      cands.push({ table: ch.table, id: ch.id, row, version: ch.serverVersion });
    }
    const notices = Array.isArray(resp.notices) ? resp.notices.filter((n) => n && isSyncTable(n.table) && typeof n.message === 'string') : [];
    return { nextCursor: resp.nextCursor, notices: notices as ConflictNotice[], cands, invalid, unknownTable };
  }

  private readParked(): Cand[] {
    const r = this.d.db.get<{ value_json: string }>('SELECT value_json FROM app_settings WHERE key = ?', [PARKED_KEY]);
    if (!r) return [];
    try {
      const arr: unknown = JSON.parse(r.value_json);
      if (!Array.isArray(arr)) return [];
      const out: Cand[] = [];
      for (const p of arr as Row[]) {
        const row = isSyncTable(p?.table) && isUuid(p?.id) && Number.isSafeInteger(p?.version) ? sanitizeWireRow(p.table, p.id as string, p.row) : null;
        if (row) out.push({ table: p.table as SyncTable, id: p.id as string, row, version: p.version as number });
      }
      return out;
    } catch { return []; }
  }

  /** True when the row would be ignored: a local edit is pending, or local is already at that version or newer. */
  private isStale(c: Cand): boolean {
    const db = this.d.db;
    const local = db.get<{ base_version: number }>(`SELECT base_version FROM ${c.table} WHERE id = ?`, [c.id]);
    const pending = db.get("SELECT 1 AS x FROM outbox WHERE status = 'pending' AND entity = ? AND record_id = ?", [c.table, c.id]);
    return pending !== undefined || (local !== undefined && local.base_version >= c.version);
  }

  /** Splits candidates into appliable rows and orphans (parent exists neither locally nor among the appliable rows). */
  private resolve(cands: Cand[]): { apply: Cand[]; orphans: Cand[] } {
    const db = this.d.db;
    let apply = cands;
    const orphans: Cand[] = [];
    const localHas = new Map<string, boolean>();
    const exists = (table: string, id: string) => {
      const k = `${table}/${id}`;
      let v = localHas.get(k);
      if (v === undefined) { v = db.get(`SELECT 1 AS x FROM ${table} WHERE id = ?`, [id]) !== undefined; localHas.set(k, v); }
      return v;
    };
    for (let changed = true; changed;) {
      changed = false;
      const inRun = new Set(apply.map((c) => `${c.table}/${c.id}`));
      const next: Cand[] = [];
      for (const c of apply) {
        const missing = (SYNC_FOREIGN_KEYS[c.table] ?? []).some(([col, parent]) => {
          const v = c.row[col];
          return typeof v === 'string' && !inRun.has(`${parent}/${v}`) && !exists(parent, v);
        });
        if (missing) { orphans.push(c); changed = true; } else next.push(c);
      }
      apply = next;
    }
    return { apply, orphans };
  }

  private applyPages(pages: PageData[], more: boolean, rep: SyncReport): void {
    const db = this.d.db;
    const parked = this.readParked();
    const parkedKeys = new Set(parked.map((c) => `${c.table}/${c.id}`));

    // Build the candidate list for the first k pages (parked rows first, newer versions override older ones).
    const build = (k: number): { cands: Cand[]; fromPages: Set<string>; skipped: number } => {
      const map = new Map<string, Cand>();
      for (const c of parked) map.set(`${c.table}/${c.id}`, c);
      const fromPages = new Set<string>();
      let skipped = 0;
      for (const pg of pages.slice(0, k)) {
        for (const c of pg.cands) {
          const key = `${c.table}/${c.id}`;
          const prev = map.get(key);
          if (prev && prev.version > c.version) { skipped++; continue; }
          map.set(key, c);
          fromPages.add(key);
        }
      }
      const cands: Cand[] = [];
      for (const [key, c] of map) {
        if (this.isStale(c)) { if (fromPages.has(key)) skipped++; continue; }
        cands.push(c);
      }
      return { cands, fromPages, skipped };
    };

    let k = pages.length;
    let built = build(k);
    let res = this.resolve(built.cands);
    const pageOrphans = (r: { orphans: Cand[] }, b: { fromPages: Set<string> }) => r.orphans.filter((o) => b.fromPages.has(`${o.table}/${o.id}`));
    if (more && pageOrphans(res, built).length > 0) {
      // Page cap hit: cut at the last page boundary where every row's parent is present, so nothing has to be parked.
      for (let j = pages.length - 1; j >= 1; j--) {
        const b = build(j);
        const r = this.resolve(b.cands);
        if (pageOrphans(r, b).length === 0) { k = j; built = b; res = r; break; }
      }
    }

    let applied = 0; let dropped = 0;
    let unknown = 0;
    for (const pg of pages.slice(0, k)) { dropped += pg.invalid; unknown += pg.unknownTable; }
    const stillParked = res.orphans;
    db.transaction(() => {
      for (const c of res.apply) {
        db.run('SAVEPOINT pull_row');
        try {
          applyCanonical(db, c.table, c.id, c.row, c.version); // deletes arrive as rows with deleted_at set
          db.run('RELEASE pull_row');
          applied++;
        } catch {
          db.run('ROLLBACK TO pull_row');
          db.run('RELEASE pull_row');
          dropped++;
        }
      }
      if (stillParked.length > 0 || parked.length > 0) {
        const keep = stillParked.slice(0, MAX_PARKED).map((c) => ({ table: c.table, id: c.id, row: c.row, version: c.version }));
        if (keep.length === 0) db.run('DELETE FROM app_settings WHERE key = ?', [PARKED_KEY]);
        else {
          db.run(
            `INSERT INTO app_settings (key, value_json, updated_at) VALUES (?, ?, ?)
             ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at`,
            [PARKED_KEY, JSON.stringify(keep), this.now()]);
        }
      }
      writeCursor(db, pages[k - 1].nextCursor, this.now());
    });

    rep.pulled += applied;
    rep.pullSkipped += built.skipped + unknown;
    for (const pg of pages.slice(0, k)) for (const n of pg.notices) rep.notices.push(n);
    const newlyParked = stillParked.filter((c) => !parkedKeys.has(`${c.table}/${c.id}`)).length;
    if (newlyParked > 0) rep.errors.push({ stage: 'apply', code: 'missing_parent', retryable: false, count: newlyParked });
    if (stillParked.length > MAX_PARKED) rep.errors.push({ stage: 'apply', code: 'parked_overflow', retryable: false, count: stillParked.length - MAX_PARKED });
    if (dropped > 0) rep.errors.push({ stage: 'apply', code: 'invalid_row', retryable: false, count: dropped });
    rep.pullMore = more || k < pages.length;
  }
}

function shortError(e: string | undefined): string {
  return (e ?? 'rejected').replace(/[^\x20-\x7e]/g, '').slice(0, 120);
}
