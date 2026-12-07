import type { SqlDb } from '../contracts/db';
import { upsertOutbox, type OutboxOperation } from '../db/outbox';
import { FIELD_LIMITS } from '../contracts/limits';
import { uuidv4 } from '../domain/ids';

export interface Ctx {
  db: SqlDb;
  now: () => number;
  newId: () => string;
}

export function makeCtx(db: SqlDb, opts?: { now?: () => number; newId?: () => string }): Ctx {
  return { db, now: opts?.now ?? Date.now, newId: opts?.newId ?? uuidv4 };
}

/**
 * Per-row monotonic stamp (ADR-014): max(now, previous updated_at + 1), so an edit always sorts after the
 * previous one even if the device clock moved backwards. `now` is the injected clock.
 */
export function nextStamp(ctx: Ctx, previous: number | null): number {
  const now = ctx.now();
  return previous !== null && now <= previous ? previous + 1 : now;
}

export type Operation = OutboxOperation;

/**
 * Adds (or collapses into) an outbox row. MUST be called inside the same db.transaction() as the data write.
 * insert -> idempotency_key = record id; update/delete -> `${id}:${base_version}:${operation}` where base_version
 * is read from the row payload (a later sync step updates it). Repeated local edits share a key: one pending row.
 */
export function enqueue(
  ctx: Ctx, entity: string, recordId: string, operation: Operation, payload: unknown, _updatedAt?: number,
): void {
  const bv = (payload as { base_version?: unknown } | null)?.base_version;
  upsertOutbox(ctx.db, {
    entity, recordId, operation, payload,
    baseVersion: typeof bv === 'number' && Number.isSafeInteger(bv) ? bv : 0,
    createdAt: ctx.now(),
  });
}

/** Snapshot of a row (incl. soft-deleted) for outbox payloads. */
export function snapshot(ctx: Ctx, table: string, id: string): unknown {
  return ctx.db.get(`SELECT * FROM ${table} WHERE id = ?`, [id]);
}

export class NotFoundError extends Error {}
export class ValidationError extends Error {}

/** Default max is the shared name limit (src/contracts/limits.ts). */
export function requireText(value: unknown, field: string, max: number = FIELD_LIMITS.name): string {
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
