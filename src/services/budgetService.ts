import type { Budget, BudgetProgress, BudgetService, ConvertedBudgetProgress, SyncStatus } from '../contracts/services';
import { isSupportedCurrency } from '../domain/currency';
import { isPeriodStart, nextPeriodStart } from '../domain/dates';
import { isValidMinor } from '../domain/money';
import { convertGroups, expenseGroups } from './conversion';
import { loadRateRows } from './ratesService';
import { Ctx, NotFoundError, ValidationError, enqueue, nextStamp, snapshot } from './support';

interface Row {
  id: string; category_id: string | null; period_start: string; amount_minor: number; currency: string;
  updated_at: number; sync_status: string;
}

const toBudget = (r: Row): Budget => ({
  id: r.id, categoryId: r.category_id, periodStart: r.period_start, amountMinor: r.amount_minor,
  currency: r.currency, syncStatus: r.sync_status as SyncStatus,
});

export function createBudgetService(ctx: Ctx): BudgetService {
  const { db } = ctx;
  const mustGet = (id: string) => {
    const r = db.get<Row>('SELECT * FROM budgets WHERE id = ? AND deleted_at IS NULL', [id]);
    if (!r) throw new NotFoundError('Budget not found');
    return r;
  };

  return {
    set(categoryId, periodStart, amountMinor, currency) {
      if (!isPeriodStart(periodStart)) throw new ValidationError('periodStart must be YYYY-MM-01');
      if (!isValidMinor(amountMinor)) throw new ValidationError('Amount must be a positive integer (minor units)');
      if (!isSupportedCurrency(currency)) throw new ValidationError(`Unsupported currency: ${currency}`);
      return db.transaction(() => {
        if (categoryId !== null) {
          const c = db.get<{ kind: string }>('SELECT kind FROM categories WHERE id = ? AND deleted_at IS NULL', [categoryId]);
          if (!c) throw new ValidationError('Category not found');
          if (c.kind !== 'expense') throw new ValidationError('Budgets apply to expense categories only');
        }
        const existing = db.get<Row>(
          `SELECT * FROM budgets WHERE deleted_at IS NULL AND period_start = ?
             AND ((? IS NULL AND category_id IS NULL) OR category_id = ?)`,
          [periodStart, categoryId, categoryId]);
        if (existing) {
          const ts = nextStamp(ctx, existing.updated_at);
          db.run("UPDATE budgets SET amount_minor=?, currency=?, updated_at=?, sync_status='pending' WHERE id=?",
            [amountMinor, currency, ts, existing.id]);
          enqueue(ctx, 'budgets', existing.id, 'update', snapshot(ctx, 'budgets', existing.id), ts);
          return toBudget(mustGet(existing.id));
        }
        const id = ctx.newId();
        const ts = ctx.now();
        db.run(
          `INSERT INTO budgets (id, category_id, period_start, amount_minor, currency, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
          [id, categoryId, periodStart, amountMinor, currency, ts, ts]);
        enqueue(ctx, 'budgets', id, 'insert', snapshot(ctx, 'budgets', id), ts);
        return toBudget(mustGet(id));
      });
    },

    remove(id) {
      db.transaction(() => {
        const cur = mustGet(id);
        const ts = nextStamp(ctx, cur.updated_at);
        db.run("UPDATE budgets SET deleted_at=?, updated_at=?, sync_status='pending' WHERE id=?", [ts, ts, id]);
        enqueue(ctx, 'budgets', id, 'delete', snapshot(ctx, 'budgets', id), ts);
      });
    },

    listForMonthConverted(periodStart, nowMs, opts) {
      if (!isPeriodStart(periodStart)) throw new ValidationError('periodStart must be YYYY-MM-01');
      const end = nextPeriodStart(periodStart);
      const rates = loadRateRows(db);
      const budgets = db.all<Row>(
        `SELECT b.* FROM budgets b LEFT JOIN categories c ON c.id = b.category_id
         WHERE b.deleted_at IS NULL AND b.period_start = ?
         ORDER BY (b.category_id IS NOT NULL), c.name, b.id`, [periodStart]);
      return budgets.map((r): ConvertedBudgetProgress => {
        const budget = toBudget(r);
        const conv = convertGroups(expenseGroups(db, r.currency, periodStart, end, r.category_id), r.currency, rates, nowMs, opts?.offline);
        return {
          budget, spentMinor: conv.totalMinor, remainingMinor: r.amount_minor - conv.totalMinor,
          overBudget: conv.totalMinor > r.amount_minor,
          ratesStatus: conv.status.status, oldestRateDate: conv.status.oldestRateDate, unconverted: conv.unconverted,
        };
      });
    },

    listForMonth(periodStart) {
      if (!isPeriodStart(periodStart)) throw new ValidationError('periodStart must be YYYY-MM-01');
      const end = nextPeriodStart(periodStart);
      const budgets = db.all<Row>(
        `SELECT b.* FROM budgets b LEFT JOIN categories c ON c.id = b.category_id
         WHERE b.deleted_at IS NULL AND b.period_start = ?
         ORDER BY (b.category_id IS NOT NULL), c.name, b.id`, [periodStart]);
      return budgets.map((r): BudgetProgress => {
        const budget = toBudget(r);
        const spent = r.category_id === null
          ? db.get<{ s: number | null }>(
              `SELECT SUM(amount_minor) AS s FROM transactions
               WHERE deleted_at IS NULL AND kind = 'expense' AND currency = ? AND occurred_on >= ? AND occurred_on < ?`,
              [r.currency, periodStart, end])
          : db.get<{ s: number | null }>(
              `WITH RECURSIVE tree(id) AS (
                 SELECT ? UNION SELECT c.id FROM categories c JOIN tree t ON c.parent_id = t.id WHERE c.deleted_at IS NULL)
               SELECT SUM(amount_minor) AS s FROM transactions
               WHERE deleted_at IS NULL AND kind = 'expense' AND currency = ? AND occurred_on >= ? AND occurred_on < ?
                 AND category_id IN (SELECT id FROM tree)`,
              [r.category_id, r.currency, periodStart, end]);
        const spentMinor = spent?.s ?? 0;
        return {
          budget, spentMinor, remainingMinor: r.amount_minor - spentMinor, overBudget: spentMinor > r.amount_minor,
        };
      });
    },
  };
}
