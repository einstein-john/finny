import type { SqlDb } from '../contracts/db';

export type OutboxOperation = 'insert' | 'update' | 'delete';

/**
 * ADR-014 rule 7. insert -> the record id. update/delete -> `${id}:${baseVersion}:${operation}`, so several
 * local edits made before the next sync share one key and collapse into ONE pending outbox row.
 */
export function outboxKey(recordId: string, operation: OutboxOperation, baseVersion: number): string {
  return operation === 'insert' ? recordId : `${recordId}:${baseVersion}:${operation}`;
}

/**
 * Insert key for rows re-queued by a (re-)enable of sync: `${id}:e${epoch}:insert`. The epoch is bumped on every
 * sign-out, so a re-queued insert can never collide with an earlier insert key the server already stored a
 * result for (that is how a stale result used to be replayed for a renamed row).
 */
export function epochInsertKey(recordId: string, epoch: number): string {
  return `${recordId}:e${epoch}:insert`;
}

/**
 * Inserts an outbox row, or (same idempotency key) replaces the payload of the existing one and makes it
 * pending again. Must run inside the same transaction as the data write.
 */
export function upsertOutbox(
  db: SqlDb,
  e: {
    entity: string; recordId: string; operation: OutboxOperation; payload: unknown; baseVersion: number; createdAt: number;
    /** Overrides the ADR-014 key (used for epoch insert keys). */
    idempotencyKey?: string;
  },
): void {
  db.run(
    `INSERT INTO outbox (entity, record_id, operation, payload_json, idempotency_key, created_at)
     VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(idempotency_key) DO UPDATE SET
       payload_json = excluded.payload_json, status = 'pending', attempts = 0, last_error = NULL`,
    [e.entity, e.recordId, e.operation, JSON.stringify(e.payload),
      e.idempotencyKey ?? outboxKey(e.recordId, e.operation, e.baseVersion), e.createdAt],
  );
}
