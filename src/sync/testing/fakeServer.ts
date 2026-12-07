import {
  SYNC_DEFAULTS, type CanonicalRow, type HandshakeResponse, type PullRequest, type PullResponse, type PushChange,
  type PushRequest, type PushResponse, type PushResultItem, type SyncTransport, type WireRow, type SyncTable,
} from '../../contracts/sync';

/** TEST ONLY. In-memory server implementing the ADR-014 rules (mirrors server/src/core/syncEngine.ts decisions). */
interface Stored { table: SyncTable; id: string; row: WireRow; version: number; editedAt: number; seq: number }

export class FakeServer {
  rows = new Map<string, Stored>();
  private idem = new Map<string, PushResultItem>();
  private seq = 0;
  pushCalls = 0;
  constructor(public now: () => number = Date.now) {}

  /** Seeds server rows as if another device had pushed them. */
  seed(table: SyncTable, id: string, row: WireRow, editedAt = this.now()): void {
    const cur = this.rows.get(`${table}/${id}`);
    this.rows.set(`${table}/${id}`, { table, id, row, version: (cur?.version ?? 0) + 1, editedAt, seq: ++this.seq });
  }
  hasData(): boolean { return this.rows.size > 0; }
  get(table: SyncTable, id: string): Stored | undefined { return this.rows.get(`${table}/${id}`); }

  transport(deviceId: string, hooks: FakeTransportHooks = {}): SyncTransport & { hooks: FakeTransportHooks } {
    const self = this;
    return {
      hooks,
      async handshake(): Promise<HandshakeResponse> {
        if (hooks.failHandshake) throw new Error('net');
        return { serverTime: self.now() + (hooks.serverSkewMs ?? 0), ...(hooks.applyClockOffset ? { applyClockOffset: true } : {}) };
      },
      async push(req: PushRequest): Promise<PushResponse> {
        if (hooks.failPushBefore) { hooks.failPushBefore = false; throw new Error('net'); }
        const res = self.push(deviceId, req);
        if (hooks.failPushAfter) { hooks.failPushAfter = false; throw new Error('net'); } // applied server-side, response lost
        return res;
      },
      async pull(req: PullRequest): Promise<PullResponse> { return self.pull(req); },
    };
  }

  push(deviceId: string, req: PushRequest): PushResponse {
    this.pushCalls++;
    const receivedAt = this.now();
    return { results: req.changes.map((c) => this.one(deviceId, c, receivedAt)) };
  }

  private one(deviceId: string, c: PushChange, receivedAt: number): PushResultItem {
    const ik = `${deviceId}|${c.idempotencyKey}`;
    const prior = this.idem.get(ik);
    if (prior) return prior;
    const k = `${c.table}/${c.id}`;
    const cur = this.rows.get(k);
    const curV = cur?.version ?? 0;
    const editedAt = c.editedAt > receivedAt + SYNC_DEFAULTS.futureToleranceMs ? receivedAt : c.editedAt;
    if (c.baseVersion > curV) return { idempotencyKey: c.idempotencyKey, status: 'rejected', error: 'unknown baseVersion' };
    const canon = (s: Stored): CanonicalRow => ({ table: s.table, id: s.id, row: s.row, serverVersion: s.version, editedAt: s.editedAt });
    const accept = (status: 'applied' | 'conflict_won'): PushResultItem => {
      const s: Stored = { table: c.table, id: c.id, row: c.row, version: curV + 1, editedAt, seq: ++this.seq };
      this.rows.set(k, s);
      return { idempotencyKey: c.idempotencyKey, status, canonical: canon(s) };
    };
    let r: PushResultItem;
    if (c.baseVersion === curV) r = accept('applied');
    else if (editedAt > cur!.editedAt) r = accept('conflict_won');
    else r = { idempotencyKey: c.idempotencyKey, status: 'conflict_lost', canonical: canon(cur!) };
    this.idem.set(ik, r);
    return r;
  }

  pull(req: PullRequest): PullResponse {
    const from = req.cursor === null ? 0 : Number(req.cursor);
    const sorted = [...this.rows.values()].filter((s) => s.seq > from).sort((a, b) => a.seq - b.seq);
    const page = sorted.slice(0, req.limit);
    const last = page.length ? page[page.length - 1].seq : from;
    return {
      changes: page.map((s) => ({ table: s.table, id: s.id, row: s.row, serverVersion: s.version, seq: s.seq })),
      nextCursor: String(last), hasMore: sorted.length > page.length, notices: [],
    };
  }
}

export interface FakeTransportHooks {
  failHandshake?: boolean;
  failPushBefore?: boolean;
  /** Server applies the push but the response never reaches the device. */
  failPushAfter?: boolean;
  serverSkewMs?: number;
  applyClockOffset?: boolean;
}
