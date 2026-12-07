import type {
  CreateTransactionResult, FlowKind, NewTransaction, NewTransfer, Page, SyncStatus, Transaction, TransactionFilter,
  TransactionKind, TransactionService, TransactionSource,
} from '../contracts/services';
import { isSupportedCurrency } from '../domain/currency';
import { isValidDate } from '../domain/dates';
import { isValid, normalizeEnum } from '../domain/enums';
import { isValidMinor } from '../domain/money';
import {
  Ctx, NotFoundError, ValidationError, enqueue, nextStamp, optionalText, snapshot,
} from './support';

interface Row {
  id: string; account_id: string; category_id: string | null; kind: string; amount_minor: number;
  currency: string; occurred_on: string; merchant: string | null; note: string | null; source: string;
  account_amount_minor: number | null; to_account_id: string | null; to_amount_minor: number | null;
  created_at: number; updated_at: number; deleted_at: number | null; sync_status: string; base_version: number;
}

export const toTransaction = (r: Row): Transaction => ({
  id: r.id, accountId: r.account_id, categoryId: r.category_id, kind: r.kind as TransactionKind,
  amountMinor: r.amount_minor, currency: r.currency, occurredOn: r.occurred_on,
  accountAmountMinor: r.account_amount_minor, toAccountId: r.to_account_id, toAmountMinor: r.to_amount_minor,
  merchant: r.merchant, note: r.note, source: r.source as TransactionSource,
  createdAt: r.created_at, updatedAt: r.updated_at, syncStatus: r.sync_status as SyncStatus,
});

const MAX_PAGE = 500;

export function createTransactionService(ctx: Ctx): TransactionService {
  const { db } = ctx;
  const getAny = (id: string) => db.get<Row>('SELECT * FROM transactions WHERE id = ?', [id]);
  const getLive = (id: string) => db.get<Row>('SELECT * FROM transactions WHERE id = ? AND deleted_at IS NULL', [id]);

  function checkKind(kind: string): FlowKind {
    const k = normalizeEnum('flow_kind', kind);
    if (kind === 'transfer') throw new ValidationError('Use createTransfer for transfers');
    if (!isValid('flow_kind', k)) throw new ValidationError(`Invalid kind: ${kind}`);
    return k as FlowKind;
  }
  function checkAmount(n: unknown): number {
    if (!isValidMinor(n)) throw new ValidationError('Amount must be a positive integer (minor units)');
    return n;
  }
  function checkDate(d: unknown): string {
    if (!isValidDate(d)) throw new ValidationError('Date must be a valid YYYY-MM-DD');
    return d;
  }
  const isPos = (n: unknown): n is number => isValidMinor(n);
  /** Returns the account's currency. */
  function checkAccount(accountId: string): string {
    const a = db.get<{ currency: string; is_archived: number }>(
      'SELECT currency, is_archived FROM accounts WHERE id = ? AND deleted_at IS NULL', [accountId]);
    if (!a) throw new ValidationError('Account not found');
    if (a.is_archived === 1) throw new ValidationError('Account is archived');
    return a.currency;
  }
  function checkCategory(categoryId: string | null, kind: string): void {
    if (categoryId === null) return;
    const c = db.get<{ kind: string; is_archived: number }>(
      'SELECT kind, is_archived FROM categories WHERE id = ? AND deleted_at IS NULL', [categoryId]);
    if (!c) throw new ValidationError('Category not found');
    if (c.is_archived === 1) throw new ValidationError('Category is archived');
    if (c.kind !== kind) throw new ValidationError('Category kind does not match transaction kind');
  }
  function checkSource(source: string): string {
    const s = normalizeEnum('transaction_source', source);
    if (!isValid('transaction_source', s)) throw new ValidationError(`Invalid source: ${source}`);
    return s;
  }

  return {
    newId: () => ctx.newId(),

    list(filter: TransactionFilter, page: Page) {
      if (!Number.isSafeInteger(page.limit) || page.limit < 1 || !Number.isSafeInteger(page.offset) || page.offset < 0) {
        throw new ValidationError('Invalid page');
      }
      const where = ['deleted_at IS NULL'];
      const p: (string | number)[] = [];
      if (filter.from) { where.push('occurred_on >= ?'); p.push(filter.from); }
      if (filter.to) { where.push('occurred_on <= ?'); p.push(filter.to); }
      if (filter.accountId) { where.push('(account_id = ? OR to_account_id = ?)'); p.push(filter.accountId, filter.accountId); }
      if (filter.categoryId) { where.push('category_id = ?'); p.push(filter.categoryId); }
      if (filter.kind) { where.push('kind = ?'); p.push(filter.kind); }
      if (filter.search) {
        const like = `%${filter.search.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
        where.push("(merchant LIKE ? ESCAPE '\\' OR note LIKE ? ESCAPE '\\')");
        p.push(like, like);
      }
      p.push(Math.min(page.limit, MAX_PAGE), page.offset);
      return db.all<Row>(
        `SELECT * FROM transactions WHERE ${where.join(' AND ')}
         ORDER BY occurred_on DESC, created_at DESC, id LIMIT ? OFFSET ?`, p).map(toTransaction);
    },

    get(id) {
      const r = getLive(id);
      return r ? toTransaction(r) : undefined;
    },

    create(input: NewTransaction): CreateTransactionResult {
      return db.transaction(() => {
        // Rule 1: same id => ignore, return existing (even if soft-deleted: a retry must not resurrect it).
        if (input.id !== undefined) {
          if (typeof input.id !== 'string' || input.id === '') return { ok: false, reason: 'invalid', message: 'Invalid id' };
          const existing = getAny(input.id);
          if (existing) return { ok: true, transaction: toTransaction(existing), alreadyExisted: true };
        }
        let currency: string, kind: FlowKind, source: string, merchant: string | null, note: string | null;
        let categoryId: string | null;
        let accountAmount: number | null = null;
        try {
          kind = checkKind(input.kind);
          checkAmount(input.amountMinor);
          checkDate(input.occurredOn);
          source = checkSource(input.source);
          const accountCurrency = checkAccount(input.accountId);
          currency = input.currency ?? accountCurrency;
          if (typeof currency !== 'string' || !isSupportedCurrency(currency)) throw new ValidationError(`Unsupported currency: ${String(currency)}`);
          if (currency !== accountCurrency) {
            if (!isPos(input.accountAmountMinor)) {
              throw new ValidationError('accountAmountMinor (a positive integer) is required when the currency differs from the account currency');
            }
            accountAmount = input.accountAmountMinor;
          } else if (input.accountAmountMinor !== undefined && input.accountAmountMinor !== null) {
            throw new ValidationError('accountAmountMinor is only allowed when the currency differs from the account currency');
          }
          categoryId = input.categoryId ?? null;
          checkCategory(categoryId, kind);
          merchant = optionalText(input.merchant, 'Merchant', 200);
          note = optionalText(input.note, 'Note', 2000);
        } catch (e) {
          if (e instanceof ValidationError) return { ok: false, reason: 'invalid', message: e.message };
          throw e;
        }
        // Rule 2: similar live tx => refuse unless caller confirmed.
        if (!input.confirmedNotDuplicate) {
          const similar = db.get<Row>(
            `SELECT * FROM transactions
             WHERE deleted_at IS NULL AND kind <> 'transfer' AND account_id = ? AND currency = ? AND amount_minor = ?
               AND ABS(julianday(occurred_on) - julianday(?)) <= 1
             ORDER BY occurred_on DESC, id LIMIT 1`,
            [input.accountId, currency, input.amountMinor, input.occurredOn]);
          if (similar) return { ok: false, reason: 'possible_duplicate', similar: toTransaction(similar) };
        }
        const id = input.id ?? ctx.newId();
        const ts = ctx.now();
        db.run(
          `INSERT INTO transactions (id, account_id, category_id, kind, amount_minor, currency, account_amount_minor,
             occurred_on, merchant, note, source, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [id, input.accountId, categoryId, kind, input.amountMinor, currency, accountAmount, input.occurredOn,
            merchant, note, source, ts, ts]);
        enqueue(ctx, 'transactions', id, 'insert', snapshot(ctx, 'transactions', id), ts);
        return { ok: true, transaction: toTransaction(getAny(id)!), alreadyExisted: false };
      });
    },

    createTransfer(input: NewTransfer): CreateTransactionResult {
      return db.transaction(() => {
        if (input.id !== undefined) {
          if (typeof input.id !== 'string' || input.id === '') return { ok: false, reason: 'invalid', message: 'Invalid id' };
          const existing = getAny(input.id);
          if (existing) return { ok: true, transaction: toTransaction(existing), alreadyExisted: true };
        }
        let source: string, note: string | null, currency: string;
        let toAmount: number | null = null;
        try {
          checkAmount(input.amountMinor);
          checkDate(input.occurredOn);
          source = checkSource(input.source);
          if (input.accountId === input.toAccountId) throw new ValidationError('Source and destination accounts must differ');
          const fromCur = checkAccount(input.accountId);
          const toCur = checkAccount(input.toAccountId);
          if (fromCur !== toCur) {
            if (!isPos(input.toAmountMinor)) {
              throw new ValidationError('toAmountMinor (a positive integer) is required when the account currencies differ');
            }
            toAmount = input.toAmountMinor;
          } else if (input.toAmountMinor !== undefined && input.toAmountMinor !== null) {
            throw new ValidationError('toAmountMinor is only allowed when the account currencies differ');
          }
          note = optionalText(input.note, 'Note', 2000);
          currency = fromCur;
        } catch (e) {
          if (e instanceof ValidationError) return { ok: false, reason: 'invalid', message: e.message };
          throw e;
        }
        if (!input.confirmedNotDuplicate) {
          const similar = db.get<Row>(
            `SELECT * FROM transactions
             WHERE deleted_at IS NULL AND kind = 'transfer' AND account_id = ? AND to_account_id = ? AND amount_minor = ?
               AND ABS(julianday(occurred_on) - julianday(?)) <= 1
             ORDER BY occurred_on DESC, id LIMIT 1`,
            [input.accountId, input.toAccountId, input.amountMinor, input.occurredOn]);
          if (similar) return { ok: false, reason: 'possible_duplicate', similar: toTransaction(similar) };
        }
        const id = input.id ?? ctx.newId();
        const ts = ctx.now();
        db.run(
          `INSERT INTO transactions (id, account_id, to_account_id, category_id, kind, amount_minor, currency,
             to_amount_minor, occurred_on, merchant, note, source, created_at, updated_at)
           VALUES (?, ?, ?, NULL, 'transfer', ?, ?, ?, ?, NULL, ?, ?, ?, ?)`,
          [id, input.accountId, input.toAccountId, input.amountMinor, currency, toAmount, input.occurredOn, note, source, ts, ts]);
        enqueue(ctx, 'transactions', id, 'insert', snapshot(ctx, 'transactions', id), ts);
        return { ok: true, transaction: toTransaction(getAny(id)!), alreadyExisted: false };
      });
    },

    update(id, patch) {
      return db.transaction(() => {
        const cur = getLive(id);
        if (!cur) throw new NotFoundError('Transaction not found');
        const raw = patch as Record<string, unknown>;
        for (const k of ['accountId', 'currency', 'toAccountId']) {
          if (raw[k] !== undefined) throw new ValidationError('Account and currency cannot be changed after creation');
        }
        const isTransfer = cur.kind === 'transfer';
        let kind = cur.kind;
        let categoryId = cur.category_id;
        let merchant = cur.merchant;
        let accountAmount = cur.account_amount_minor;
        let toAmount = cur.to_amount_minor;
        if (isTransfer) {
          if (patch.kind !== undefined && patch.kind !== 'transfer') throw new ValidationError('A transfer cannot change kind');
          if (patch.categoryId !== undefined && patch.categoryId !== null) throw new ValidationError('Transfers have no category');
          if (patch.merchant !== undefined && patch.merchant !== null) throw new ValidationError('Transfers have no merchant');
          if (patch.accountAmountMinor !== undefined) throw new ValidationError('accountAmountMinor does not apply to transfers');
          if (patch.toAmountMinor !== undefined) {
            if (cur.to_amount_minor === null) throw new ValidationError('toAmountMinor is only allowed when the account currencies differ');
            toAmount = checkAmount(patch.toAmountMinor);
          }
        } else {
          if (patch.toAmountMinor !== undefined) throw new ValidationError('toAmountMinor only applies to transfers');
          if (patch.kind !== undefined) kind = checkKind(patch.kind);
          if (patch.categoryId !== undefined) categoryId = patch.categoryId;
          if (patch.merchant !== undefined) merchant = optionalText(patch.merchant, 'Merchant', 200);
          if (patch.accountAmountMinor !== undefined) {
            if (cur.account_amount_minor === null) {
              throw new ValidationError('accountAmountMinor is only allowed when the currency differs from the account currency');
            }
            accountAmount = checkAmount(patch.accountAmountMinor);
          }
          if (patch.kind !== undefined || patch.categoryId !== undefined) checkCategory(categoryId, kind);
        }
        const amount = patch.amountMinor !== undefined ? checkAmount(patch.amountMinor) : cur.amount_minor;
        const date = patch.occurredOn !== undefined ? checkDate(patch.occurredOn) : cur.occurred_on;
        const note = patch.note !== undefined ? optionalText(patch.note, 'Note', 2000) : cur.note;
        const ts = nextStamp(ctx, cur.updated_at);
        db.run(
          `UPDATE transactions SET kind=?, category_id=?, amount_minor=?, account_amount_minor=?, to_amount_minor=?,
             occurred_on=?, merchant=?, note=?, updated_at=?, sync_status='pending' WHERE id=?`,
          [kind, categoryId, amount, accountAmount, toAmount, date, merchant, note, ts, id]);
        enqueue(ctx, 'transactions', id, 'update', snapshot(ctx, 'transactions', id), ts);
        return toTransaction(getAny(id)!);
      });
    },

    softDelete(id) {
      db.transaction(() => {
        const cur = getAny(id);
        if (!cur) throw new NotFoundError('Transaction not found');
        if (cur.deleted_at !== null) return; // already deleted: no-op (double-tap safe)
        const ts = nextStamp(ctx, cur.updated_at);
        db.run("UPDATE transactions SET deleted_at=?, updated_at=?, sync_status='pending' WHERE id=?", [ts, ts, id]);
        enqueue(ctx, 'transactions', id, 'delete', snapshot(ctx, 'transactions', id), ts);
      });
    },

    undoDelete(id) {
      db.transaction(() => {
        const cur = getAny(id);
        if (!cur) throw new NotFoundError('Transaction not found');
        if (cur.deleted_at === null) return;
        const ts = nextStamp(ctx, cur.updated_at);
        db.run("UPDATE transactions SET deleted_at=NULL, updated_at=?, sync_status='pending' WHERE id=?", [ts, id]);
        enqueue(ctx, 'transactions', id, 'update', snapshot(ctx, 'transactions', id), ts);
      });
    },
  };
}
