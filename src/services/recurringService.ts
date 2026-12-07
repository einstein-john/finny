import type {
  MaterializeResult, NewRecurringRule, OccurrenceActionResult, PendingOccurrence, PostOccurrenceResult,
  RecurrenceFrequency, RecurringOccurrence, RecurringRule, RecurringRulePatch, RecurringRuleResult, RecurringService,
  SyncStatus, TransactionKind,
} from '../contracts/services';
import { isSupportedCurrency } from '../domain/currency';
import { isValidDate } from '../domain/dates';
import { isValidMinor } from '../domain/money';
import {
  dueDatesBetween, isDueDate, occurrenceId, occurrenceTransactionId, projectUpcoming, validateSchedule,
  type Schedule,
} from '../domain/recurrence';
import { Ctx, ValidationError, enqueue, nextStamp, optionalText, snapshot } from './support';
import { createTransactionService, toTransaction } from './transactionService';

/** Max occurrences generated per rule per materializeDue run (ADR-016). */
export const MATERIALIZE_CAP = 36;
/** Auto-post pauses when the measured device clock skew exceeds this (ADR-016 / ADR-014 rule 3). */
export const MAX_AUTOPOST_SKEW_MS = 2 * 60 * 1000;
const MAX_PENDING_PAGE = 500;

interface RuleRow {
  id: string; kind: string; account_id: string; to_account_id: string | null; category_id: string | null;
  amount_minor: number; currency: string; account_amount_minor: number | null; to_amount_minor: number | null;
  merchant: string | null; note: string | null; frequency: string; interval: number; start_on: string;
  end_on: string | null; auto_post: number; is_active: number;
  created_at: number; updated_at: number; deleted_at: number | null; sync_status: string; base_version: number;
}
interface OccRow {
  id: string; rule_id: string; due_on: string; status: string; transaction_id: string | null;
  created_at: number; updated_at: number; deleted_at: number | null; sync_status: string; base_version: number;
}

const toRule = (r: RuleRow): RecurringRule => ({
  id: r.id, kind: r.kind as TransactionKind, accountId: r.account_id, toAccountId: r.to_account_id,
  categoryId: r.category_id, amountMinor: r.amount_minor, currency: r.currency,
  accountAmountMinor: r.account_amount_minor, toAmountMinor: r.to_amount_minor, merchant: r.merchant, note: r.note,
  frequency: r.frequency as RecurrenceFrequency, interval: r.interval, startOn: r.start_on, endOn: r.end_on,
  autoPost: r.auto_post === 1, isActive: r.is_active === 1,
  createdAt: r.created_at, updatedAt: r.updated_at, syncStatus: r.sync_status as SyncStatus,
});
const toOcc = (r: OccRow): RecurringOccurrence => ({
  id: r.id, ruleId: r.rule_id, dueOn: r.due_on, status: r.status as RecurringOccurrence['status'],
  transactionId: r.transaction_id, createdAt: r.created_at, updatedAt: r.updated_at, syncStatus: r.sync_status as SyncStatus,
});
const schedOf = (r: RuleRow): Schedule => ({
  frequency: r.frequency as RecurrenceFrequency, interval: r.interval, startOn: r.start_on, endOn: r.end_on,
});

export function createRecurringService(ctx: Ctx): RecurringService {
  const { db } = ctx;
  const tx = createTransactionService(ctx);
  const getRule = (id: string) => db.get<RuleRow>('SELECT * FROM recurring_rules WHERE id = ? AND deleted_at IS NULL', [id]);
  const getOcc = (id: string) => db.get<OccRow>('SELECT * FROM recurring_occurrences WHERE id = ? AND deleted_at IS NULL', [id]);
  const fail = (reason: 'invalid' | 'not_found', message: string) => ({ ok: false as const, reason, message });

  function accountCurrency(accountId: unknown): string {
    const a = typeof accountId === 'string'
      ? db.get<{ currency: string; is_archived: number }>(
        'SELECT currency, is_archived FROM accounts WHERE id = ? AND deleted_at IS NULL', [accountId])
      : undefined;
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
    if (c.kind !== kind) throw new ValidationError('Category kind does not match rule kind');
  }
  const checkAmount = (n: unknown): number => {
    if (!isValidMinor(n)) throw new ValidationError('Amount must be a positive integer (minor units)');
    return n;
  };

  function stampUpdate(table: 'recurring_rules' | 'recurring_occurrences', id: string, sets: string, params: (string | number | null)[], prev: number): void {
    const ts = nextStamp(ctx, prev);
    db.run(`UPDATE ${table} SET ${sets}, updated_at=?, sync_status='pending' WHERE id=?`, [...params, ts, id]);
  }

  /** Inserts an occurrence unless one already exists for (rule, due). Returns true when inserted. */
  function insertOccurrence(ruleId: string, dueOn: string): boolean {
    const id = occurrenceId(ruleId, dueOn);
    const ts = ctx.now();
    const r = db.run(
      `INSERT INTO recurring_occurrences (id, rule_id, due_on, status, created_at, updated_at)
       VALUES (?, ?, ?, 'pending', ?, ?) ON CONFLICT DO NOTHING`, [id, ruleId, dueOn, ts, ts]);
    if (r.changes === 0) return false;
    enqueue(ctx, 'recurring_occurrences', id, 'insert', snapshot(ctx, 'recurring_occurrences', id), ts);
    return true;
  }

  function clockPlausible(): boolean {
    const row = db.get<{ clock_offset_ms: number | null }>('SELECT clock_offset_ms FROM sync_state WHERE id = 1');
    const off = row?.clock_offset_ms;
    // No measurement yet (offline since install) => no evidence of skew.
    return off === null || off === undefined || Math.abs(off) <= MAX_AUTOPOST_SKEW_MS;
  }

  function post(occurrenceIdArg: string): PostOccurrenceResult {
    return db.transaction((): PostOccurrenceResult => {
      const occ = getOcc(occurrenceIdArg);
      const rule = occ ? getRule(occ.rule_id) : undefined;
      if (!occ || !rule) return fail('not_found', 'Occurrence not found');
      if (occ.status === 'posted' && occ.transaction_id) {
        const tx = db.get<never>('SELECT * FROM transactions WHERE id = ?', [occ.transaction_id]);
        if (tx) return { ok: true, occurrence: toOcc(occ), transaction: toTransaction(tx), alreadyExisted: true };
      }
      if (occ.status !== 'pending') return { ok: false, reason: 'not_pending', message: `Occurrence is ${occ.status}` };

      const txId = occurrenceTransactionId(rule.id, occ.due_on);
      // Same derived id on every device/retry => the transaction insert is a no-op the second time.
      const common = { id: txId, occurredOn: occ.due_on, note: rule.note ?? undefined, source: 'recurring' as const, confirmedNotDuplicate: true };
      const res = rule.kind === 'transfer'
        ? tx.createTransfer({
          ...common, accountId: rule.account_id, toAccountId: rule.to_account_id as string, amountMinor: rule.amount_minor,
          toAmountMinor: rule.to_amount_minor ?? undefined,
        })
        : tx.create({
          ...common, accountId: rule.account_id, kind: rule.kind as 'expense' | 'income', categoryId: rule.category_id,
          amountMinor: rule.amount_minor, currency: rule.currency, merchant: rule.merchant ?? undefined,
          accountAmountMinor: rule.account_amount_minor ?? undefined,
        });
      if (!res.ok) return fail('invalid', res.reason === 'invalid' ? res.message : 'Could not post occurrence');
      stampUpdate('recurring_occurrences', occ.id, "status='posted', transaction_id=?", [res.transaction.id], occ.updated_at);
      enqueue(ctx, 'recurring_occurrences', occ.id, 'update', snapshot(ctx, 'recurring_occurrences', occ.id));
      return { ok: true, occurrence: toOcc(getOcc(occ.id)!), transaction: res.transaction, alreadyExisted: res.alreadyExisted };
    });
  }

  /** Validates a full rule value (create or merged update). Throws ValidationError. */
  function validateRule(v: {
    kind: string; accountId: string; toAccountId: string | null; categoryId: string | null; amountMinor: number;
    currency: string | undefined; accountAmountMinor: number | null; toAmountMinor: number | null;
    merchant: unknown; note: unknown; schedule: Schedule; autoPost: unknown;
  }) {
    if (!['expense', 'income', 'transfer'].includes(v.kind)) throw new ValidationError(`Invalid kind: ${String(v.kind)}`);
    checkAmount(v.amountMinor);
    const err = validateSchedule(v.schedule);
    if (err) throw new ValidationError(err);
    if (v.autoPost !== undefined && typeof v.autoPost !== 'boolean') throw new ValidationError('autoPost must be a boolean');
    const fromCur = accountCurrency(v.accountId);
    const merchant = optionalText(v.merchant, 'Merchant', 200);
    const note = optionalText(v.note, 'Note', 2000);
    let currency = fromCur;
    let accountAmount: number | null = null;
    let toAmount: number | null = null;
    if (v.kind === 'transfer') {
      if (v.categoryId !== null) throw new ValidationError('Transfers have no category');
      if (merchant !== null) throw new ValidationError('Transfers have no merchant');
      if (v.currency !== undefined && v.currency !== fromCur) throw new ValidationError("A transfer uses the source account's currency");
      if (v.accountAmountMinor !== null) throw new ValidationError('accountAmountMinor does not apply to transfers');
      if (v.toAccountId === null) throw new ValidationError('Destination account is required for a transfer');
      if (v.toAccountId === v.accountId) throw new ValidationError('Source and destination accounts must differ');
      const toCur = accountCurrency(v.toAccountId);
      if (toCur !== fromCur) {
        if (!isValidMinor(v.toAmountMinor)) throw new ValidationError('toAmountMinor (a positive integer) is required when the account currencies differ');
        toAmount = v.toAmountMinor;
      } else if (v.toAmountMinor !== null) throw new ValidationError('toAmountMinor is only allowed when the account currencies differ');
    } else {
      if (v.toAccountId !== null) throw new ValidationError('Destination account only applies to transfers');
      if (v.toAmountMinor !== null) throw new ValidationError('toAmountMinor only applies to transfers');
      currency = v.currency ?? fromCur;
      if (typeof currency !== 'string' || !isSupportedCurrency(currency)) throw new ValidationError(`Unsupported currency: ${String(currency)}`);
      if (currency !== fromCur) {
        if (!isValidMinor(v.accountAmountMinor)) throw new ValidationError('accountAmountMinor (a positive integer) is required when the currency differs from the account currency');
        accountAmount = v.accountAmountMinor;
      } else if (v.accountAmountMinor !== null) throw new ValidationError('accountAmountMinor is only allowed when the currency differs from the account currency');
      checkCategory(v.categoryId, v.kind);
    }
    return { currency, accountAmount, toAmount, merchant, note };
  }

  return {
    create(input: NewRecurringRule): RecurringRuleResult {
      return db.transaction((): RecurringRuleResult => {
        try {
          const sched: Schedule = {
            frequency: input.frequency, interval: input.interval ?? 1, startOn: input.startOn, endOn: input.endOn ?? null,
          };
          const v = validateRule({
            kind: input.kind, accountId: input.accountId, toAccountId: input.toAccountId ?? null,
            categoryId: input.categoryId ?? null, amountMinor: input.amountMinor, currency: input.currency,
            accountAmountMinor: input.accountAmountMinor ?? null, toAmountMinor: input.toAmountMinor ?? null,
            merchant: input.merchant, note: input.note, schedule: sched, autoPost: input.autoPost,
          });
          const id = ctx.newId();
          const ts = ctx.now();
          db.run(
            `INSERT INTO recurring_rules (id, kind, account_id, to_account_id, category_id, amount_minor, currency,
               account_amount_minor, to_amount_minor, merchant, note, frequency, "interval", start_on, end_on,
               auto_post, is_active, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`,
            [id, input.kind, input.accountId, input.toAccountId ?? null, input.kind === 'transfer' ? null : input.categoryId ?? null,
              input.amountMinor, v.currency, v.accountAmount, v.toAmount, v.merchant, v.note, sched.frequency, sched.interval,
              sched.startOn, sched.endOn, input.autoPost ? 1 : 0, ts, ts]);
          enqueue(ctx, 'recurring_rules', id, 'insert', snapshot(ctx, 'recurring_rules', id), ts);
          return { ok: true, rule: toRule(getRule(id)!) };
        } catch (e) {
          if (e instanceof ValidationError) return fail('invalid', e.message);
          throw e;
        }
      });
    },

    update(id, patch: RecurringRulePatch): RecurringRuleResult {
      return db.transaction((): RecurringRuleResult => {
        const cur = getRule(id);
        if (!cur) return fail('not_found', 'Recurring rule not found');
        try {
          const raw = patch as Record<string, unknown>;
          for (const k of ['accountId', 'toAccountId', 'currency']) {
            if (raw[k] !== undefined) throw new ValidationError('Account and currency cannot be changed after creation');
          }
          if (patch.kind !== undefined && (patch.kind === 'transfer') !== (cur.kind === 'transfer')) {
            throw new ValidationError('A rule cannot become or stop being a transfer');
          }
          const kind = patch.kind ?? cur.kind;
          const sched: Schedule = {
            frequency: patch.frequency ?? (cur.frequency as RecurrenceFrequency), interval: patch.interval ?? cur.interval,
            startOn: patch.startOn ?? cur.start_on, endOn: patch.endOn !== undefined ? patch.endOn : cur.end_on,
          };
          const autoPost = patch.autoPost ?? cur.auto_post === 1;
          if (patch.isActive !== undefined && typeof patch.isActive !== 'boolean') throw new ValidationError('isActive must be a boolean');
          const isActive = patch.isActive ?? cur.is_active === 1;
          if (patch.accountAmountMinor !== undefined && cur.account_amount_minor === null) {
            throw new ValidationError('accountAmountMinor is only allowed when the currency differs from the account currency');
          }
          if (patch.toAmountMinor !== undefined && cur.to_amount_minor === null) {
            throw new ValidationError('toAmountMinor is only allowed when the account currencies differ');
          }
          const v = validateRule({
            kind, accountId: cur.account_id, toAccountId: cur.to_account_id,
            categoryId: patch.categoryId !== undefined ? patch.categoryId : cur.category_id,
            amountMinor: patch.amountMinor ?? cur.amount_minor, currency: cur.currency,
            accountAmountMinor: patch.accountAmountMinor ?? cur.account_amount_minor,
            toAmountMinor: patch.toAmountMinor ?? cur.to_amount_minor,
            merchant: patch.merchant !== undefined ? patch.merchant : cur.merchant,
            note: patch.note !== undefined ? patch.note : cur.note, schedule: sched, autoPost,
          });
          stampUpdate('recurring_rules', id,
            `kind=?, category_id=?, amount_minor=?, account_amount_minor=?, to_amount_minor=?, merchant=?, note=?,
             frequency=?, "interval"=?, start_on=?, end_on=?, auto_post=?, is_active=?`,
            [kind, kind === 'transfer' ? null : (patch.categoryId !== undefined ? patch.categoryId : cur.category_id),
              patch.amountMinor ?? cur.amount_minor, v.accountAmount, v.toAmount, v.merchant, v.note,
              sched.frequency, sched.interval, sched.startOn, sched.endOn, autoPost ? 1 : 0, isActive ? 1 : 0], cur.updated_at);
          enqueue(ctx, 'recurring_rules', id, 'update', snapshot(ctx, 'recurring_rules', id));
          // Schedule changes only touch PENDING occurrences that are no longer on the schedule; posted/skipped stay.
          const pending = db.all<OccRow>(
            "SELECT * FROM recurring_occurrences WHERE rule_id = ? AND status = 'pending' AND deleted_at IS NULL", [id]);
          for (const o of pending) {
            if (isDueDate(sched, o.due_on)) continue;
            const ts = nextStamp(ctx, o.updated_at);
            db.run("UPDATE recurring_occurrences SET deleted_at=?, updated_at=?, sync_status='pending' WHERE id=?", [ts, ts, o.id]);
            enqueue(ctx, 'recurring_occurrences', o.id, 'delete', snapshot(ctx, 'recurring_occurrences', o.id));
          }
          return { ok: true, rule: toRule(getRule(id)!) };
        } catch (e) {
          if (e instanceof ValidationError) return fail('invalid', e.message);
          throw e;
        }
      });
    },

    delete(id) {
      return db.transaction(() => {
        const any = db.get<RuleRow>('SELECT * FROM recurring_rules WHERE id = ?', [id]);
        if (!any) return fail('not_found', 'Recurring rule not found');
        if (any.deleted_at !== null) return { ok: true as const };
        const pending = db.all<OccRow>(
          "SELECT * FROM recurring_occurrences WHERE rule_id = ? AND status = 'pending' AND deleted_at IS NULL", [id]);
        for (const o of pending) {
          const ts = nextStamp(ctx, o.updated_at);
          db.run("UPDATE recurring_occurrences SET deleted_at=?, updated_at=?, sync_status='pending' WHERE id=?", [ts, ts, o.id]);
          enqueue(ctx, 'recurring_occurrences', o.id, 'delete', snapshot(ctx, 'recurring_occurrences', o.id));
        }
        const ts = nextStamp(ctx, any.updated_at);
        db.run("UPDATE recurring_rules SET deleted_at=?, updated_at=?, sync_status='pending' WHERE id=?", [ts, ts, id]);
        enqueue(ctx, 'recurring_rules', id, 'delete', snapshot(ctx, 'recurring_rules', id));
        return { ok: true as const };
      });
    },

    list(opts) {
      const where = opts?.includeInactive ? '' : ' AND is_active = 1';
      return db.all<RuleRow>(`SELECT * FROM recurring_rules WHERE deleted_at IS NULL${where} ORDER BY start_on, id`).map(toRule);
    },

    listPendingOccurrences(opts) {
      const limit = Math.min(Math.max(Math.trunc(opts?.limit ?? 200) || 200, 1), MAX_PENDING_PAGE);
      const p: (string | number)[] = [];
      let extra = '';
      if (opts?.upTo !== undefined) { extra = ' AND o.due_on <= ?'; p.push(opts.upTo); }
      p.push(limit);
      const rows = db.all<OccRow>(
        `SELECT o.* FROM recurring_occurrences o JOIN recurring_rules r ON r.id = o.rule_id AND r.deleted_at IS NULL
         WHERE o.deleted_at IS NULL AND o.status = 'pending'${extra} ORDER BY o.due_on, o.id LIMIT ?`, p);
      return rows.map((o): PendingOccurrence => ({ ...toOcc(o), rule: toRule(getRule(o.rule_id)!) }));
    },

    materializeDue(todayIso): MaterializeResult {
      const out: MaterializeResult = { created: 0, remaining: 0, autoPosted: 0, autoPostPaused: false, autoPostFailures: [] };
      if (!isValidDate(todayIso)) throw new ValidationError('today must be a valid YYYY-MM-DD');
      const rules = db.all<RuleRow>(
        'SELECT * FROM recurring_rules WHERE deleted_at IS NULL AND is_active = 1 AND start_on <= ? ORDER BY start_on, id', [todayIso]);
      for (const rule of rules) {
        db.transaction(() => {
          const existing = new Set(db.all<{ due_on: string }>(
            'SELECT due_on FROM recurring_occurrences WHERE rule_id = ? AND deleted_at IS NULL', [rule.id]).map((r) => r.due_on));
          const missing = dueDatesBetween(schedOf(rule), rule.start_on, todayIso, Number.MAX_SAFE_INTEGER).filter((d) => !existing.has(d));
          for (const due of missing.slice(0, MATERIALIZE_CAP)) if (insertOccurrence(rule.id, due)) out.created++;
          out.remaining += Math.max(0, missing.length - MATERIALIZE_CAP);
        });
      }
      const autoRules = rules.filter((r) => r.auto_post === 1);
      if (autoRules.length > 0) {
        if (!clockPlausible()) {
          out.autoPostPaused = true;
        } else {
          for (const rule of autoRules) {
            const due = db.all<OccRow>(
              `SELECT * FROM recurring_occurrences WHERE rule_id = ? AND status = 'pending' AND deleted_at IS NULL AND due_on <= ?
               ORDER BY due_on`, [rule.id, todayIso]);
            for (const o of due) {
              const r = post(o.id);
              if (r.ok) out.autoPosted++;
              else out.autoPostFailures.push({ occurrenceId: o.id, message: r.message });
            }
          }
        }
      }
      return out;
    },

    postOccurrence: post,

    skipOccurrence(occId): OccurrenceActionResult {
      return db.transaction((): OccurrenceActionResult => {
        const occ = getOcc(occId);
        if (!occ || !getRule(occ.rule_id)) return fail('not_found', 'Occurrence not found');
        if (occ.status === 'skipped') return { ok: true, occurrence: toOcc(occ) };
        if (occ.status !== 'pending') return { ok: false, reason: 'not_pending', message: `Occurrence is ${occ.status}` };
        stampUpdate('recurring_occurrences', occ.id, "status='skipped'", [], occ.updated_at);
        enqueue(ctx, 'recurring_occurrences', occ.id, 'update', snapshot(ctx, 'recurring_occurrences', occ.id));
        return { ok: true, occurrence: toOcc(getOcc(occ.id)!) };
      });
    },

    upcoming: (rules, fromIso, toIso) => (isValidDate(fromIso) && isValidDate(toIso) ? projectUpcoming(rules, fromIso, toIso) : []),
  };
}
