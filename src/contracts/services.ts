/**
 * Service-layer contract (ADR-000, ADR-004). UI and chat tools call ONLY these.
 * Money: integer minor units, always positive; sign is carried by `kind` (ADR-000).
 * Dates: `YYYY-MM-DD` strings (occurredOn, periodStart = first of month `YYYY-MM-01`).
 * All reads exclude soft-deleted rows. All writes also write an outbox row in the same DB transaction.
 * Services are synchronous (see db.ts); the UI may wrap them in async hooks.
 */
import type { RateRow, RatesStatus } from './rates';

export type FlowKind = 'expense' | 'income';
/** Transaction kinds: flows plus 'transfer' (ADR-016). Categories only ever use FlowKind. */
export type TransactionKind = FlowKind | 'transfer';
export type AccountType = 'cash' | 'bank' | 'card' | 'savings' | 'other';
export type TransactionSource = 'manual' | 'chat_keyword' | 'chat_llm' | 'receipt_ocr' | 'recurring';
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
  id: string; accountId: string; categoryId: string | null; kind: TransactionKind;
  /** In `currency` (for a transfer: the source account's currency). */
  amountMinor: number; currency: string; occurredOn: string;
  /** Amount charged to the account when `currency` differs from the account currency (ADR-012); else null. */
  accountAmountMinor: number | null;
  /** Transfers only (ADR-016): destination account and the amount it receives when currencies differ (else null). */
  toAccountId: string | null; toAmountMinor: number | null;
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
  /** In `currency`. */
  amountMinor: number;
  /** Defaults to the account currency. Permanent after creation. */
  currency?: string;
  /** REQUIRED (> 0) when `currency` differs from the account currency; must be omitted otherwise. */
  accountAmountMinor?: number;
  occurredOn: string; merchant?: string; note?: string; source: TransactionSource;
  /** Caller confirms "this is not a duplicate" (ADR-000 Rule 2). */
  confirmedNotDuplicate?: boolean;
}
/** Transfers (ADR-016). `accountId` is the source; amounts: see Transaction. */
export interface NewTransfer {
  id?: string;
  accountId: string; toAccountId: string;
  /** In the source account's currency. */
  amountMinor: number;
  /** REQUIRED (> 0) when the two accounts have different currencies; must be omitted otherwise. */
  toAmountMinor?: number;
  occurredOn: string; note?: string; source: TransactionSource;
  confirmedNotDuplicate?: boolean;
}
/** account and currency are permanent: they are not patchable. kind cannot become or stop being 'transfer'. */
export type TransactionPatch = Partial<Pick<Transaction, 'categoryId' | 'amountMinor' | 'occurredOn' | 'merchant' | 'note' | 'kind'>> & {
  /** Cross-currency transactions only. */
  accountAmountMinor?: number;
  /** Cross-currency transfers only. */
  toAmountMinor?: number;
};

export interface TransactionFilter {
  from?: string; to?: string;
  /** Matches the account of a transaction or either side of a transfer. */
  accountId?: string; categoryId?: string; kind?: TransactionKind; search?: string;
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
  /** One row, kind 'transfer' (ADR-016). Same idempotency/duplicate rules as create (similar = same source, destination, amount, within 1 day). */
  createTransfer(input: NewTransfer): CreateTransactionResult;
  update(id: string, patch: TransactionPatch): Transaction;
  /** Soft delete. Returns an undo handle valid for the session. */
  softDelete(id: string): void;
  undoDelete(id: string): void;
}
export interface BudgetProgress {
  budget: Budget; spentMinor: number; remainingMinor: number; overBudget: boolean;
}
/** Currencies that had no usable rate; their rows are never counted as zero. */
export interface UnconvertedBucket { count: number; currencies: string[] }
export interface ConvertedBudgetProgress extends BudgetProgress {
  ratesStatus: RatesStatus; oldestRateDate: string | null; unconverted: UnconvertedBucket;
}
export interface BudgetService {
  /** categoryId null = overall monthly budget. Replaces an existing live budget for the same (category, month). */
  set(categoryId: string | null, periodStart: string, amountMinor: number, currency: string): Budget;
  remove(id: string): void;
  listForMonth(periodStart: string): BudgetProgress[];
  /** Spent converted into each budget's currency with the last known rates (ADR-012). Transfers excluded. */
  listForMonthConverted(periodStart: string, nowMs: number, opts?: { offline?: boolean }): ConvertedBudgetProgress[];
}
export interface CategoryTotal { categoryId: string | null; totalMinor: number; }
export interface SummaryService {
  monthTotals(periodStart: string, currency: string): { incomeMinor: number; expenseMinor: number };
  expensesByCategory(periodStart: string, currency: string): CategoryTotal[];
  expensesByMonth(fromPeriod: string, toPeriod: string, currency: string): { periodStart: string; expenseMinor: number }[];
  /**
   * ADR-012: per-currency sums converted ONCE per currency with the last known rate. Effective amount =
   * account_amount_minor when the account currency is the reporting currency, else amount_minor in its own
   * currency. Transfers excluded. `nowMs` drives the rates status; `offline` forces 'last_known' at least.
   */
  convertedMonthTotals(periodStart: string, reportingCurrency: string, nowMs: number, opts?: { offline?: boolean }): ConvertedMonthTotals;
  /** Converted once per (category, currency). Per-category rounding can differ by a minor unit from the converted grand total. */
  convertedExpensesByCategory(periodStart: string, reportingCurrency: string, nowMs: number, opts?: { offline?: boolean }): ConvertedCategoryTotals;
}
export type RateLookup = 'identity' | 'direct' | 'inverse' | 'pivot';
export interface EffectiveRate {
  from: string; to: string;
  /** Exact rational (units of `to` per 1 `from`); feed to convert(). */
  rate: { num: bigint; den: bigint };
  via: RateLookup; pivot: string | null;
  /** True if any manual row was used. */
  manual: boolean;
  /** Oldest rate_date / fetched_at among the rows used (null for identity). */
  rateDate: string | null; fetchedAt: number | null;
}
export interface RatesStatusInfo {
  status: RatesStatus;
  /** Oldest rate_date among all rates used (null when none needed). */
  oldestRateDate: string | null;
  oldestFetchedAt: number | null;
  manualUsed: boolean;
  /** Pairs with no rate. */
  missing: { from: string; to: string }[];
}
/** Local rate store (ADR-012). No network here: src/rates fetches and calls putProviderRows. */
export interface RatesService {
  /** Replaces provider rows per (base, quote); rows are validated (positive decimal string, supported codes). Atomic. */
  putProviderRows(rows: RateRow[]): void;
  /** Manual rate wins over provider rows for the pair (and its inverse). Rate date = today (UTC) from the injected clock. */
  setManualRate(base: string, quote: string, rate: string): RateRow;
  clearManualRate(base: string, quote: string): void;
  list(): RateRow[];
  /** Effective rate: identity, direct, inverse, then pivot (manual first within each). */
  getRate(from: string, to: string): EffectiveRate | undefined;
  /** Latest provider fetched_at (epoch ms), or null. */
  lastFetchedAt(): number | null;
  getStatus(usedPairs: readonly (readonly [string, string])[], nowMs: number, opts?: { offline?: boolean }): RatesStatusInfo;
}
export interface ConvertedMonthTotals {
  reportingCurrency: string;
  incomeMinor: number; expenseMinor: number;
  /** Original per-currency sums (effective currency: the account currency when it is the reporting one). */
  byCurrency: {
    currency: string; incomeMinor: number; expenseMinor: number;
    /** null when no rate exists. Equal to the sums for the reporting currency itself. */
    convertedIncomeMinor: number | null; convertedExpenseMinor: number | null;
  }[];
  ratesStatus: RatesStatus;
  /** Oldest rate date used (null when no conversion was needed). */
  oldestRateDate: string | null;
  unconverted: UnconvertedBucket;
}
export interface ConvertedCategoryTotals {
  reportingCurrency: string; totals: CategoryTotal[];
  ratesStatus: RatesStatus; oldestRateDate: string | null; unconverted: UnconvertedBucket;
}
export interface SettingsService {
  get<T>(key: string): T | undefined;
  set<T>(key: string, value: T): void;
}

// ---- Recurring transactions (ADR-016) ----
export type RecurrenceFrequency = 'daily' | 'weekly' | 'monthly' | 'yearly';
export type OccurrenceStatus = 'pending' | 'posted' | 'skipped';
export interface RecurringRule {
  id: string; kind: TransactionKind; accountId: string; toAccountId: string | null; categoryId: string | null;
  /** In `currency` (for a transfer: the source account's currency). */
  amountMinor: number; currency: string; accountAmountMinor: number | null; toAmountMinor: number | null;
  merchant: string | null; note: string | null;
  frequency: RecurrenceFrequency; interval: number; startOn: string; endOn: string | null;
  autoPost: boolean; isActive: boolean; createdAt: number; updatedAt: number; syncStatus: SyncStatus;
}
export interface RecurringOccurrence {
  id: string; ruleId: string; dueOn: string; status: OccurrenceStatus; transactionId: string | null;
  createdAt: number; updatedAt: number; syncStatus: SyncStatus;
}
export interface PendingOccurrence extends RecurringOccurrence { rule: RecurringRule }
/** Rules mirror transactions: `currency` defaults to the account currency; account and currency are permanent. */
export interface NewRecurringRule {
  kind: TransactionKind; accountId: string; toAccountId?: string | null; categoryId?: string | null;
  amountMinor: number; currency?: string;
  /** REQUIRED when `currency` differs from the account currency (non-transfers); omitted otherwise. */
  accountAmountMinor?: number;
  /** REQUIRED for transfers between accounts of different currencies; omitted otherwise. */
  toAmountMinor?: number;
  merchant?: string; note?: string;
  frequency: RecurrenceFrequency; interval?: number; startOn: string; endOn?: string | null;
  /** Default false: occurrences wait for the user to confirm. */
  autoPost?: boolean;
}
/** account, toAccount, currency are not patchable. kind may not become or stop being 'transfer'. */
export type RecurringRulePatch = Partial<Pick<RecurringRule,
  'categoryId' | 'amountMinor' | 'accountAmountMinor' | 'toAmountMinor' | 'merchant' | 'note' | 'kind' |
  'frequency' | 'interval' | 'startOn' | 'endOn' | 'autoPost' | 'isActive'>>;
export type RecurringFailure = { ok: false; reason: 'invalid' | 'not_found'; message: string };
export type RecurringRuleResult = { ok: true; rule: RecurringRule } | RecurringFailure;
export type OccurrenceActionResult =
  | { ok: true; occurrence: RecurringOccurrence }
  | { ok: false; reason: 'invalid' | 'not_found' | 'not_pending'; message: string };
export type PostOccurrenceResult =
  | { ok: true; occurrence: RecurringOccurrence; transaction: Transaction; alreadyExisted: boolean }
  | { ok: false; reason: 'invalid' | 'not_found' | 'not_pending'; message: string };
export interface MaterializeResult {
  /** Occurrences inserted by this run. */
  created: number;
  /** Due dates (<= today) that were not generated because a rule hit the per-run cap of 36. */
  remaining: number;
  autoPosted: number;
  /** True when auto-post rules were held back because the device clock skew exceeds 2 minutes. */
  autoPostPaused: boolean;
  autoPostFailures: { occurrenceId: string; message: string }[];
}
export interface UpcomingOccurrence { ruleId: string; dueOn: string; rule: RecurringRule }
export interface RecurringService {
  create(input: NewRecurringRule): RecurringRuleResult;
  update(id: string, patch: RecurringRulePatch): RecurringRuleResult;
  /** Soft-deletes the rule and its pending occurrences; posted transactions are kept. Repeating is a no-op. */
  delete(id: string): { ok: true } | RecurringFailure;
  list(opts?: { includeInactive?: boolean }): RecurringRule[];
  /** Oldest due first; `upTo` (inclusive, default: all); at most `limit` (default 200, max 500). */
  listPendingOccurrences(opts?: { upTo?: string; limit?: number }): PendingOccurrence[];
  /** Lazy catch-up (no scheduler). Idempotent; safe to call on every app open. */
  materializeDue(todayIso: string): MaterializeResult;
  /** Creates the normal transaction/transfer (id derived from rule+due date) and marks the occurrence posted. */
  postOccurrence(occurrenceId: string): PostOccurrenceResult;
  skipOccurrence(occurrenceId: string): OccurrenceActionResult;
  /** Pure projection of due dates in [fromIso, toIso] (inclusive), sorted, at most 400 results. Reads nothing. */
  upcoming(rules: readonly RecurringRule[], fromIso: string, toIso: string): UpcomingOccurrence[];
}
export interface Services {
  accounts: AccountService; categories: CategoryService; transactions: TransactionService;
  budgets: BudgetService; summaries: SummaryService; settings: SettingsService;
  rates: RatesService; recurring: RecurringService;
}
