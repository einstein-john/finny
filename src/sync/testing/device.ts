import type { SqlDb } from '../../contracts/db';
import { migrate } from '../../db/migrate';
import { openMemoryDb } from '../../db/testing/betterSqliteAdapter';
import { createServices } from '../../services';
import { SyncEngine, type SyncEngineOptions } from '../engine';
import type { SyncTransport } from '../../contracts/sync';

/** TEST ONLY: a migrated in-memory device with services, a controllable clock and a SyncEngine. */
export function makeDevice(name: string, transport: SyncTransport, startTime = 1_700_000_000_000, options?: SyncEngineOptions) {
  const db: SqlDb = openMemoryDb();
  migrate(db);
  const clock = { t: startTime };
  let n = 0;
  // Real UUIDs (the client validates server ids): 8 hex chars derived from the device name.
  const prefix = Buffer.from(name).toString('hex').padEnd(8, '0').slice(0, 8);
  const uid = () => `${prefix}-0000-4000-8000-${String(++n).padStart(12, '0')}`;
  const services = createServices(db, { now: () => clock.t, newId: uid });
  const engine = new SyncEngine({ db, transport, deviceId: `device-${name}`, now: () => clock.t, options });
  return { db, clock, services, engine, name };
}
export type TestDevice = ReturnType<typeof makeDevice>;
