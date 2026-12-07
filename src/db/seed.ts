import type { SqlDb } from '../contracts/db';
import { createServices } from '../services';

const EXPENSE = ['Groceries', 'Dining', 'Transport', 'Housing', 'Utilities', 'Health', 'Entertainment', 'Shopping', 'Other'];
const INCOME = ['Salary', 'Gifts', 'Other income'];

/** Adds default categories and a 'Cash' account when the database has none. Idempotent. */
export function seedIfEmpty(db: SqlDb, currency = 'USD'): void {
  const services = createServices(db);
  db.transaction(() => {
    const has = (t: string) => db.get(`SELECT 1 AS x FROM ${t} WHERE deleted_at IS NULL LIMIT 1`) !== undefined;
    if (!has('categories')) {
      for (const name of EXPENSE) services.categories.create({ name, kind: 'expense' });
      for (const name of INCOME) services.categories.create({ name, kind: 'income' });
    }
    if (!has('accounts')) services.accounts.create({ name: 'Cash', type: 'cash', currency });
  });
}
