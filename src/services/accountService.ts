import type { Account, AccountService, AccountType, NewAccount, SyncStatus } from '../contracts/services';
import { isSupportedCurrency } from '../domain/currency';
import { isValid, normalizeEnum } from '../domain/enums';
import {
  Ctx, NotFoundError, ValidationError, enqueue, nextStamp, requireText, snapshot,
} from './support';

interface Row {
  id: string; name: string; type: string; currency: string; opening_balance_minor: number;
  is_archived: number; sort_order: number; updated_at: number; sync_status: string;
}

export const toAccount = (r: Row): Account => ({
  id: r.id, name: r.name, type: r.type as AccountType, currency: r.currency,
  openingBalanceMinor: r.opening_balance_minor, isArchived: r.is_archived === 1,
  sortOrder: r.sort_order, syncStatus: r.sync_status as SyncStatus,
});

type Patch = Partial<Pick<Account, 'name' | 'type' | 'openingBalanceMinor' | 'sortOrder'>> & { currency?: string };

export function createAccountService(ctx: Ctx): AccountService {
  const { db } = ctx;
  const getRow = (id: string) =>
    db.get<Row>('SELECT * FROM accounts WHERE id = ? AND deleted_at IS NULL', [id]);
  const mustGet = (id: string) => {
    const r = getRow(id);
    if (!r) throw new NotFoundError('Account not found');
    return r;
  };
  const checkType = (t: string) => {
    const n = normalizeEnum('account_type', t);
    if (!isValid('account_type', n)) throw new ValidationError(`Invalid account type: ${t}`);
    return n;
  };
  const checkBalance = (n: unknown) => {
    if (typeof n !== 'number' || !Number.isSafeInteger(n)) throw new ValidationError('Opening balance must be an integer');
    return n;
  };

  return {
    list(opts) {
      const rows = db.all<Row>(
        `SELECT * FROM accounts WHERE deleted_at IS NULL ${opts?.includeArchived ? '' : 'AND is_archived = 0'}
         ORDER BY sort_order, name, id`);
      return rows.map(toAccount);
    },

    create(input: NewAccount) {
      const name = requireText(input.name, 'Name');
      const type = checkType(input.type);
      if (!isSupportedCurrency(input.currency)) throw new ValidationError(`Unsupported currency: ${input.currency}`);
      const opening = checkBalance(input.openingBalanceMinor ?? 0);
      return db.transaction(() => {
        const id = ctx.newId();
        const ts = ctx.now();
        const sort = db.get<{ n: number }>('SELECT COALESCE(MAX(sort_order), -1) + 1 AS n FROM accounts')!.n;
        db.run(
          `INSERT INTO accounts (id, name, type, currency, opening_balance_minor, is_archived, sort_order, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, 0, ?, ?, ?)`,
          [id, name, type, input.currency, opening, sort, ts, ts]);
        enqueue(ctx, 'accounts', id, 'insert', snapshot(ctx, 'accounts', id), ts);
        return toAccount(mustGet(id));
      });
    },

    update(id, rawPatch) {
      const patch = rawPatch as Patch;
      return db.transaction(() => {
        const cur = mustGet(id);
        const next = { ...cur };
        if (patch.name !== undefined) next.name = requireText(patch.name, 'Name');
        if (patch.type !== undefined) next.type = checkType(patch.type);
        if (patch.openingBalanceMinor !== undefined) next.opening_balance_minor = checkBalance(patch.openingBalanceMinor);
        if (patch.sortOrder !== undefined) {
          if (!Number.isSafeInteger(patch.sortOrder)) throw new ValidationError('sortOrder must be an integer');
          next.sort_order = patch.sortOrder;
        }
        if (patch.currency !== undefined && patch.currency !== cur.currency) {
          if (!isSupportedCurrency(patch.currency)) throw new ValidationError(`Unsupported currency: ${patch.currency}`);
          const used = db.get('SELECT 1 AS x FROM transactions WHERE account_id = ? OR to_account_id = ? LIMIT 1', [id, id]);
          if (used) throw new ValidationError('Account currency cannot change once it has transactions');
          next.currency = patch.currency;
        }
        const ts = nextStamp(ctx, cur.updated_at);
        db.run(
          `UPDATE accounts SET name=?, type=?, opening_balance_minor=?, sort_order=?, currency=?, updated_at=?, sync_status='pending'
           WHERE id=?`,
          [next.name, next.type, next.opening_balance_minor, next.sort_order, next.currency, ts, id]);
        enqueue(ctx, 'accounts', id, 'update', snapshot(ctx, 'accounts', id), ts);
        return toAccount(mustGet(id));
      });
    },

    archive(id) {
      db.transaction(() => {
        const cur = mustGet(id);
        if (cur.is_archived === 1) return;
        const ts = nextStamp(ctx, cur.updated_at);
        db.run("UPDATE accounts SET is_archived=1, updated_at=?, sync_status='pending' WHERE id=?", [ts, id]);
        enqueue(ctx, 'accounts', id, 'update', snapshot(ctx, 'accounts', id), ts);
      });
    },

    /**
     * ADR-012/016, exact integer arithmetic, no rates:
     * opening + income - expense (each COALESCE(account_amount_minor, amount_minor))
     *         - transfers out (amount_minor) + transfers in (COALESCE(to_amount_minor, amount_minor)).
     */
    balanceMinor(id) {
      const acc = mustGet(id);
      const own = db.get<{ delta: number | null }>(
        `SELECT SUM(CASE kind
                      WHEN 'income' THEN COALESCE(account_amount_minor, amount_minor)
                      WHEN 'expense' THEN -COALESCE(account_amount_minor, amount_minor)
                      WHEN 'transfer' THEN -amount_minor
                      ELSE 0 END) AS delta
         FROM transactions WHERE account_id = ? AND deleted_at IS NULL`, [id]);
      const inbound = db.get<{ s: number | null }>(
        `SELECT SUM(COALESCE(to_amount_minor, amount_minor)) AS s
         FROM transactions WHERE to_account_id = ? AND kind = 'transfer' AND deleted_at IS NULL`, [id]);
      return acc.opening_balance_minor + (own?.delta ?? 0) + (inbound?.s ?? 0);
    },
  };
}
