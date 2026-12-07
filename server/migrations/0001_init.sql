-- Finny sync server schema (Cloudflare D1 = SQLite). Applied with `wrangler d1 migrations apply`.
-- Never edit an applied migration: add 0002_*.sql.
-- Every sync table is keyed by user_id first; every query in server/src/adapters filters on it.

-- Current server copy of each synced row, stored generically as JSON (validated in server/src/core).
CREATE TABLE sync_rows (
  user_id           TEXT    NOT NULL,
  table_name        TEXT    NOT NULL,
  id                TEXT    NOT NULL,
  row_json          TEXT    NOT NULL,
  server_version    INTEGER NOT NULL,
  server_updated_at INTEGER NOT NULL,
  edited_at         INTEGER NOT NULL, -- corrected (clamped) edited_at of the winning write
  device_id         TEXT    NOT NULL, -- last writer
  seq               INTEGER NOT NULL, -- changes.seq of the last accepted write (pull cursor)
  PRIMARY KEY (user_id, table_name, id)
);
CREATE INDEX idx_sync_rows_user_seq ON sync_rows (user_id, seq);

-- Append-only change log; AUTOINCREMENT gives the global monotonic seq (never reused).
CREATE TABLE changes (
  seq            INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id        TEXT    NOT NULL,
  table_name     TEXT    NOT NULL,
  row_id         TEXT    NOT NULL,
  server_version INTEGER NOT NULL,
  device_id      TEXT    NOT NULL,
  created_at     INTEGER NOT NULL,
  UNIQUE (user_id, table_name, row_id, server_version)
);
CREATE INDEX idx_changes_created ON changes (created_at);

-- Optimistic-concurrency guard used inside a D1 batch (D1 has no interactive transactions).
-- Inserting ok = 0 violates the CHECK and aborts the whole batch; rows are deleted in the same batch.
CREATE TABLE sync_guard (ok INTEGER NOT NULL CHECK (ok = 1));

-- Push idempotency: (user, device, key) -> stored result, kept 14 days (ADR-014).
CREATE TABLE idempotency (
  user_id     TEXT    NOT NULL,
  device_id   TEXT    NOT NULL,
  key         TEXT    NOT NULL,
  result_json TEXT    NOT NULL,
  created_at  INTEGER NOT NULL,
  PRIMARY KEY (user_id, device_id, key)
);
CREATE INDEX idx_idempotency_created ON idempotency (created_at);

-- Losing versions of real conflicts, kept 30 days (ADR-014).
CREATE TABLE conflict_log (
  id                INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id           TEXT    NOT NULL,
  table_name        TEXT    NOT NULL,
  row_id            TEXT    NOT NULL,
  losing_row_json   TEXT    NOT NULL,
  losing_edited_at  INTEGER NOT NULL,
  losing_device_id  TEXT    NOT NULL,
  winning_device_id TEXT    NOT NULL,
  server_version    INTEGER NOT NULL,
  created_at        INTEGER NOT NULL
);
CREATE INDEX idx_conflict_log_user ON conflict_log (user_id, table_name, row_id);
CREATE INDEX idx_conflict_log_created ON conflict_log (created_at);

-- Conflict notices for the losing device, delivered on pull (cursor-acknowledged), kept 30 days.
CREATE TABLE notices (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id    TEXT    NOT NULL,
  device_id  TEXT    NOT NULL,
  table_name TEXT    NOT NULL,
  row_id     TEXT    NOT NULL,
  message    TEXT    NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_notices_user_device ON notices (user_id, device_id, id);
CREATE INDEX idx_notices_created ON notices (created_at);

CREATE TABLE devices (
  user_id    TEXT    NOT NULL,
  device_id  TEXT    NOT NULL,
  first_seen INTEGER NOT NULL,
  last_seen  INTEGER NOT NULL,
  PRIMARY KEY (user_id, device_id)
);
