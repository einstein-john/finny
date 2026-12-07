import { migrate } from '../db/migrate';
import { openMemoryDb } from '../db/testing/betterSqliteAdapter';
import { createServices } from './index';

/** Test helper: migrated in-memory db + services with a controllable clock and sequential ids. */
export function setup() {
  const db = openMemoryDb();
  migrate(db);
  const clock = { t: 1_700_000_000_000 };
  let n = 0;
  const services = createServices(db, { now: () => clock.t, newId: () => `id-${++n}` });
  const outbox = () =>
    db.all<{ entity: string; record_id: string; operation: string; idempotency_key: string; payload_json: string }>(
      'SELECT * FROM outbox ORDER BY id');
  return { db, services, clock, outbox };
}
