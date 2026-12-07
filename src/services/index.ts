import type { SqlDb } from '../contracts/db';
import type { Services } from '../contracts/services';
import { createAccountService } from './accountService';
import { createBudgetService } from './budgetService';
import { createCategoryService } from './categoryService';
import { createRatesService } from './ratesService';
import { createRecurringService } from './recurringService';
import { createSettingsService } from './settingsService';
import { createSummaryService } from './summaryService';
import { makeCtx } from './support';
import { createTransactionService } from './transactionService';

export { NotFoundError, ValidationError } from './support';

/** Wires all services over one database. `opts` exist for deterministic tests. */
export function createServices(db: SqlDb, opts?: { now?: () => number; newId?: () => string }): Services {
  const ctx = makeCtx(db, opts);
  return {
    accounts: createAccountService(ctx),
    categories: createCategoryService(ctx),
    transactions: createTransactionService(ctx),
    budgets: createBudgetService(ctx),
    summaries: createSummaryService(ctx),
    settings: createSettingsService(ctx),
    rates: createRatesService(ctx),
    recurring: createRecurringService(ctx),
  };
}

export { getRatesStatus, RATES_FRESH_MS, RATES_OLD_MS } from './ratesService';
