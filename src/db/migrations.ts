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
  {
    version: 2,
    name: 'multi_currency_transfers_recurring_rates_sync_prep',
    sql: `
-- (a) multi-currency + transfers (ADR-012, ADR-016)
ALTER TABLE transactions ADD COLUMN account_amount_minor INTEGER CHECK (account_amount_minor IS NULL OR account_amount_minor > 0);
ALTER TABLE transactions ADD COLUMN to_account_id TEXT REFERENCES accounts(id);
ALTER TABLE transactions ADD COLUMN to_amount_minor INTEGER CHECK (to_amount_minor IS NULL OR to_amount_minor > 0);
CREATE INDEX idx_tx_to_account ON transactions(to_account_id, occurred_on) WHERE deleted_at IS NULL AND to_account_id IS NOT NULL;
CREATE INDEX idx_tx_kind_occurred ON transactions(kind, occurred_on) WHERE deleted_at IS NULL;

-- (b) server version each row was last synced at (ADR-014); 0 = never synced
ALTER TABLE accounts ADD COLUMN base_version INTEGER NOT NULL DEFAULT 0;
ALTER TABLE categories ADD COLUMN base_version INTEGER NOT NULL DEFAULT 0;
ALTER TABLE transactions ADD COLUMN base_version INTEGER NOT NULL DEFAULT 0;
ALTER TABLE transaction_items ADD COLUMN base_version INTEGER NOT NULL DEFAULT 0;
ALTER TABLE budgets ADD COLUMN base_version INTEGER NOT NULL DEFAULT 0;
ALTER TABLE receipts ADD COLUMN base_version INTEGER NOT NULL DEFAULT 0;
ALTER TABLE chat_sessions ADD COLUMN base_version INTEGER NOT NULL DEFAULT 0;
ALTER TABLE chat_messages ADD COLUMN base_version INTEGER NOT NULL DEFAULT 0;

-- (c) measured clock offset (ADR-014 rule 3)
ALTER TABLE sync_state ADD COLUMN clock_offset_ms INTEGER;
ALTER TABLE sync_state ADD COLUMN clock_offset_at INTEGER;

-- (d) recurring rules and occurrences (ADR-016); services come later
CREATE TABLE recurring_rules (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL,
  account_id TEXT NOT NULL REFERENCES accounts(id),
  to_account_id TEXT REFERENCES accounts(id),
  category_id TEXT REFERENCES categories(id),
  amount_minor INTEGER NOT NULL CHECK (amount_minor > 0),
  currency TEXT NOT NULL,
  account_amount_minor INTEGER CHECK (account_amount_minor IS NULL OR account_amount_minor > 0),
  to_amount_minor INTEGER CHECK (to_amount_minor IS NULL OR to_amount_minor > 0),
  merchant TEXT,
  note TEXT,
  frequency TEXT NOT NULL,
  "interval" INTEGER NOT NULL DEFAULT 1 CHECK ("interval" >= 1),
  start_on TEXT NOT NULL,
  end_on TEXT,
  auto_post INTEGER NOT NULL DEFAULT 0 CHECK (auto_post IN (0,1)),
  is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0,1)),${SYNC_COLS},
  base_version INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX idx_rules_active ON recurring_rules(start_on) WHERE deleted_at IS NULL AND is_active = 1;
CREATE INDEX idx_rules_account ON recurring_rules(account_id) WHERE deleted_at IS NULL;
CREATE INDEX idx_rules_to_account ON recurring_rules(to_account_id) WHERE deleted_at IS NULL AND to_account_id IS NOT NULL;

CREATE TABLE recurring_occurrences (
  id TEXT PRIMARY KEY,
  rule_id TEXT NOT NULL REFERENCES recurring_rules(id),
  due_on TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  transaction_id TEXT REFERENCES transactions(id),${SYNC_COLS},
  base_version INTEGER NOT NULL DEFAULT 0
);
CREATE UNIQUE INDEX uq_occurrence_rule_due ON recurring_occurrences(rule_id, due_on) WHERE deleted_at IS NULL;
CREATE INDEX idx_occ_pending ON recurring_occurrences(due_on) WHERE deleted_at IS NULL AND status = 'pending';
CREATE INDEX idx_occ_tx ON recurring_occurrences(transaction_id) WHERE transaction_id IS NOT NULL;

-- (e) latest exchange rates, decimal strings (ADR-012); local-only
CREATE TABLE exchange_rates (
  base TEXT NOT NULL,
  quote TEXT NOT NULL,
  rate TEXT NOT NULL,
  rate_date TEXT NOT NULL,
  fetched_at INTEGER NOT NULL,
  source TEXT NOT NULL,
  PRIMARY KEY (base, quote, source)
);

-- (f) downloaded on-device language models; local-only (ADR-000, ADR-006)
CREATE TABLE llm_models (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  runtime TEXT NOT NULL,
  size_bytes INTEGER,
  source_url TEXT,
  checksum TEXT,
  local_path TEXT,
  status TEXT NOT NULL,
  is_active INTEGER NOT NULL DEFAULT 0 CHECK (is_active IN (0,1)),
  created_at INTEGER NOT NULL,
  downloaded_at INTEGER
);
`,
  },
];
