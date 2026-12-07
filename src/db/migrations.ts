/**
 * Versioned migrations as plain SQL. Applied migrations are NEVER edited: add a new entry.
 * Registry-managed enum columns (ADR-010) intentionally have no CHECK constraints.
 */
export interface Migration { version: number; name: string; sql: string; }

const SYNC_COLS = `
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  deleted_at INTEGER,
  sync_status TEXT NOT NULL DEFAULT 'pending' CHECK (sync_status IN ('pending','synced'))`;

export const MIGRATIONS: readonly Migration[] = [
  {
    version: 1,
    name: 'initial_schema',
    sql: `
CREATE TABLE accounts (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  type TEXT NOT NULL,
  currency TEXT NOT NULL,
  opening_balance_minor INTEGER NOT NULL DEFAULT 0,
  is_archived INTEGER NOT NULL DEFAULT 0 CHECK (is_archived IN (0,1)),
  sort_order INTEGER NOT NULL DEFAULT 0,${SYNC_COLS}
);

CREATE TABLE categories (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  kind TEXT NOT NULL,
  parent_id TEXT REFERENCES categories(id),
  icon TEXT,
  color TEXT,
  is_archived INTEGER NOT NULL DEFAULT 0 CHECK (is_archived IN (0,1)),
  sort_order INTEGER NOT NULL DEFAULT 0,${SYNC_COLS}
);
CREATE INDEX idx_categories_parent ON categories(parent_id) WHERE deleted_at IS NULL;

CREATE TABLE transactions (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES accounts(id),
  category_id TEXT REFERENCES categories(id),
  kind TEXT NOT NULL,
  amount_minor INTEGER NOT NULL CHECK (amount_minor > 0),
  currency TEXT NOT NULL,
  occurred_on TEXT NOT NULL,
  merchant TEXT,
  note TEXT,
  source TEXT NOT NULL,${SYNC_COLS}
);
CREATE INDEX idx_tx_occurred ON transactions(occurred_on) WHERE deleted_at IS NULL;
CREATE INDEX idx_tx_account ON transactions(account_id, occurred_on) WHERE deleted_at IS NULL;
CREATE INDEX idx_tx_category ON transactions(category_id, occurred_on) WHERE deleted_at IS NULL;

CREATE TABLE transaction_items (
  id TEXT PRIMARY KEY,
  transaction_id TEXT NOT NULL REFERENCES transactions(id),
  name TEXT NOT NULL,
  amount_minor INTEGER NOT NULL CHECK (amount_minor > 0),
  quantity INTEGER NOT NULL DEFAULT 1 CHECK (quantity > 0),
  category_id TEXT REFERENCES categories(id),${SYNC_COLS}
);
CREATE INDEX idx_items_tx ON transaction_items(transaction_id) WHERE deleted_at IS NULL;

CREATE TABLE budgets (
  id TEXT PRIMARY KEY,
  category_id TEXT REFERENCES categories(id),
  period_start TEXT NOT NULL,
  amount_minor INTEGER NOT NULL CHECK (amount_minor > 0),
  currency TEXT NOT NULL,${SYNC_COLS}
);
CREATE UNIQUE INDEX uq_budget_live ON budgets(COALESCE(category_id, ''), period_start) WHERE deleted_at IS NULL;

CREATE TABLE receipts (
  id TEXT PRIMARY KEY,
  image_path TEXT,
  parse_status TEXT NOT NULL,
  merchant TEXT,
  total_minor INTEGER CHECK (total_minor IS NULL OR total_minor > 0),
  currency TEXT,
  occurred_on TEXT,
  transaction_id TEXT REFERENCES transactions(id),
  ocr_json TEXT,     -- local-only: never synced
  parsed_json TEXT,  -- local-only: never synced${SYNC_COLS}
);
CREATE INDEX idx_receipts_tx ON receipts(transaction_id) WHERE deleted_at IS NULL;

CREATE TABLE chat_sessions (
  id TEXT PRIMARY KEY,
  title TEXT,${SYNC_COLS}
);

CREATE TABLE chat_messages (
  id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL REFERENCES chat_sessions(id),
  role TEXT NOT NULL,
  engine TEXT,
  content TEXT NOT NULL,
  draft_json TEXT,
  draft_status TEXT,${SYNC_COLS}
);
CREATE INDEX idx_chat_messages_session ON chat_messages(session_id, created_at) WHERE deleted_at IS NULL;

CREATE TABLE app_settings (
  key TEXT PRIMARY KEY,
  value_json TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE outbox (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  entity TEXT NOT NULL,
  record_id TEXT NOT NULL,
  operation TEXT NOT NULL CHECK (operation IN ('insert','update','delete')),
  payload_json TEXT NOT NULL,
  idempotency_key TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','sent','failed')),
  attempts INTEGER NOT NULL DEFAULT 0,
  last_error TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_outbox_pending ON outbox(id) WHERE status = 'pending';

CREATE TABLE sync_state (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  cursor TEXT,
  last_synced_at INTEGER,
  updated_at INTEGER NOT NULL DEFAULT 0
);
INSERT INTO sync_state (id, updated_at) VALUES (1, 0);
`,
  },
];
