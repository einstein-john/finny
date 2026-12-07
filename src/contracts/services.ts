/**
 * Service-layer contract (ADR-000, ADR-004). UI and chat tools call ONLY these.
 * Money: integer minor units, always positive; sign is carried by `kind` (ADR-000).
 * Dates: `YYYY-MM-DD` strings (occurredOn, periodStart = first of month `YYYY-MM-01`).
 * All reads exclude soft-deleted rows. All writes also write an outbox row in the same DB transaction.
 * Services are synchronous (see db.ts); the UI may wrap them in async hooks.
 */
export type FlowKind = 'expense' | 'income';
export type AccountType = 'cash' | 'bank' | 'card' | 'savings' | 'other';
export type TransactionSource = 'manual' | 'chat_keyword' | 'chat_llm' | 'receipt_ocr';
export type SyncStatus = 'pending' | 'synced';

export interface Account {
  id: string; name: string; type: AccountType; currency: string;
  openingBalanceMinor: number; isArchived: boolean; sortOrder: number; syncStatus: SyncStatus;
}
export interface Category {
  id: string; name: string; kind: FlowKind; parentId: string | null;
  icon: string | null; color: string | null; isArchived: boolean; sortOrder: number; syncStatus: SyncStatus;
}
export interface Transaction {
  id: string; accountId: string; categoryId: string | null; kind: FlowKind;
  amountMinor: number; currency: string; occurredOn: string;
  merchant: string | null; note: string | null; source: TransactionSource;
  createdAt: number; updatedAt: number; syncStatus: SyncStatus;
}
export interface Budget {
  id: string; categoryId: string | null; periodStart: string; amountMinor: number; currency: string; syncStatus: SyncStatus;
}

export interface NewAccount { name: string; type: AccountType; currency: string; openingBalanceMinor?: number; }
export interface NewCategory { name: string; kind: FlowKind; parentId?: string | null; icon?: string; color?: string; }
export interface NewTransaction {
  /** Optional: caller-supplied id acts as the idempotency key (ADR-000 Rule 1). Same id twice => second insert ignored, existing row returned. */
  id?: string;
  accountId: string; categoryId?: string | null; kind: FlowKind;
  amountMinor: number; occurredOn: string; merchant?: string; note?: string; source: TransactionSource;
  /** Caller confirms "this is not a duplicate" (ADR-000 Rule 2). */
  confirmedNotDuplicate?: boolean;
}
export type TransactionPatch = Partial<Pick<Transaction, 'categoryId' | 'amountMinor' | 'occurredOn' | 'merchant' | 'note' | 'kind'>>;

export interface TransactionFilter {
  from?: string; to?: string; accountId?: string; categoryId?: string; kind?: FlowKind; search?: string;
}
export interface Page { limit: number; offset: number; }

export type CreateTransactionResult =
  | { ok: true; transaction: Transaction; alreadyExisted: boolean }
  /** Similar live transaction found (same account, currency, amount; occurredOn within 1 day) and not confirmed. Nothing saved. */
  | { ok: false; reason: 'possible_duplicate'; similar: Transaction }
  | { ok: false; reason: 'invalid'; message: string };

export interface AccountService {
  list(opts?: { includeArchived?: boolean }): Account[];
  create(input: NewAccount): Account;
  update(id: string, patch: Partial<Pick<Account, 'name' | 'type' | 'openingBalanceMinor' | 'sortOrder'>>): Account;
  archive(id: string): void;
  /** opening balance + income - expense, derived from transactions (never stored). */
  balanceMinor(id: string): number;
}
export interface CategoryService {
  list(opts?: { kind?: FlowKind; includeArchived?: boolean }): Category[];
  create(input: NewCategory): Category;
  update(id: string, patch: Partial<Pick<Category, 'name' | 'icon' | 'color' | 'parentId' | 'sortOrder'>>): Category;
  archive(id: string): void;
}
export interface TransactionService {
  /** Generate an id when a form opens, so double-tap/retry resubmits the same id. */
  newId(): string;
  list(filter: TransactionFilter, page: Page): Transaction[];
  get(id: string): Transaction | undefined;
  create(input: NewTransaction): CreateTransactionResult;
  update(id: string, patch: TransactionPatch): Transaction;
  /** Soft delete. Returns an undo handle valid for the session. */
  softDelete(id: string): void;
  undoDelete(id: string): void;
}
export interface BudgetProgress {
  budget: Budget; spentMinor: number; remainingMinor: number; overBudget: boolean;
}
export interface BudgetService {
  /** categoryId null = overall monthly budget. Replaces an existing live budget for the same (category, month). */
  set(categoryId: string | null, periodStart: string, amountMinor: number, currency: string): Budget;
  remove(id: string): void;
  listForMonth(periodStart: string): BudgetProgress[];
}
export interface CategoryTotal { categoryId: string | null; totalMinor: number; }
export interface SummaryService {
  monthTotals(periodStart: string, currency: string): { incomeMinor: number; expenseMinor: number };
  expensesByCategory(periodStart: string, currency: string): CategoryTotal[];
  expensesByMonth(fromPeriod: string, toPeriod: string, currency: string): { periodStart: string; expenseMinor: number }[];
}
export interface SettingsService {
  get<T>(key: string): T | undefined;
  set<T>(key: string, value: T): void;
}
export interface Services {
  accounts: AccountService; categories: CategoryService; transactions: TransactionService;
  budgets: BudgetService; summaries: SummaryService; settings: SettingsService;
}
