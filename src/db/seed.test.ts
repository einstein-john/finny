import { describe, it, expect } from '@jest/globals';
import { migrate } from './migrate';
import { seedIfEmpty } from './seed';
import { openMemoryDb } from './testing/betterSqliteAdapter';

describe('seedIfEmpty', () => {
  it('seeds categories and a Cash account, idempotently', () => {
    const db = openMemoryDb();
    migrate(db);
    seedIfEmpty(db, 'EUR');
    seedIfEmpty(db, 'EUR');
    const accounts = db.all<{ name: string; currency: string }>('SELECT name, currency FROM accounts');
    expect(accounts).toEqual([{ name: 'Cash', currency: 'EUR' }]);
    expect(db.all("SELECT 1 FROM categories WHERE kind='expense'").length).toBeGreaterThan(0);
    expect(db.all("SELECT 1 FROM categories WHERE kind='income'").length).toBeGreaterThan(0);
    const n = db.all('SELECT 1 FROM categories').length;
    seedIfEmpty(db);
    expect(db.all('SELECT 1 FROM categories')).toHaveLength(n);
  });
  it('defaults to USD', () => {
    const db = openMemoryDb();
    migrate(db);
    seedIfEmpty(db);
    expect(db.get<{ currency: string }>('SELECT currency FROM accounts')?.currency).toBe('USD');
  });
  it('does not seed over existing user data', () => {
    const db = openMemoryDb();
    migrate(db);
    db.run("INSERT INTO accounts (id,name,type,currency,created_at,updated_at) VALUES ('a','Mine','bank','USD',1,1)");
    seedIfEmpty(db);
    expect(db.all('SELECT 1 FROM accounts')).toHaveLength(1);
  });
});
