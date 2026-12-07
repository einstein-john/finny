import type { SqlDb } from '../contracts/db';
import { uuidv4 } from '../domain/ids';

export interface Ctx {
  db: SqlDb;
  now: () => number;
  newId: () => string;
}

export function makeCtx(db: SqlDb, opts?: { now?: () => number; newId?: () => string }): Ctx {
  return { db, now: opts?.now ?? Date.now, newId: opts?.newId ?? uuidv4 };
}

/** updated_at must strictly increase per record so outbox keys `${id}:${updatedAt}` never collide. */
export function nextStamp(ctx: Ctx, previous: number | null): number {
  const now = ctx.now();
  return previous !== null && now <= previous ? previous + 1 : now;
}

export type Operation = 'insert' | 'update' | 'delete';

/**
 * Adds an outbox row. MUST be called inside the same db.transaction() as the data write.
 * insert -> idempotency_key = recordId; update/delete -> `${recordId}:${updatedAt}`.
 */
export function enqueue(
  ctx: Ctx, entity: string, recordId: string, operation: Operation, payload: unknown, updatedAt: number,
): void {
  const key = operation === 'insert' ? recordId : `${recordId}:${updatedAt}`;
  ctx.db.run(
    `INSERT INTO outbox (entity, record_id, operation, payload_json, idempotency_key, created_at)
     VALUES (?, ?, ?, ?, ?, ?)`,
    [entity, recordId, operation, JSON.stringify(payload), key, ctx.now()],
  );
}

/** Snapshot of a row (incl. soft-deleted) for outbox payloads. */
export function snapshot(ctx: Ctx, table: string, id: string): unknown {
  return ctx.db.get(`SELECT * FROM ${table} WHERE id = ?`, [id]);
}

export class NotFoundError extends Error {}
export class ValidationError extends Error {}

export function requireText(value: unknown, field: string, max = 200): string {
  if (typeof value !== 'string' || value.trim() === '') throw new ValidationError(`${field} is required`);
  const v = value.trim();
  if (v.length > max) throw new ValidationError(`${field} is too long`);
  return v;
}

export function optionalText(value: unknown, field: string, max: number): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'string') throw new ValidationError(`${field} must be text`);
  const v = value.trim();
  if (v.length > max) throw new ValidationError(`${field} is too long`);
  return v === '' ? null : v;
}
