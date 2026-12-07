import type { ToolCall } from '../../../contracts/chat';
import type { Services, Transaction } from '../../../contracts/services';
import { t } from '../../../i18n';
import { uuidv5 } from '../../../domain/ids';
import { sumMinor } from '../../../domain/money';
import { monthStartOf, money, percentOf } from '../shared/format';

/**
 * Executes tool calls for the chat UI (ADR-005). The engine is pure; ONLY these functions touch services,
 * and write tools are called ONLY after an explicit Confirm tap in the UI.
 * Reply texts are localised here with the global t(): this module is plain TypeScript, not a component.
 */

export type WriteOutcome =
  | { status: 'done'; text: string; undoTransactionId?: string }
  | { status: 'duplicate'; similar: Transaction }
  | { status: 'error'; text: string };

/** Deterministic transaction id for a chat draft: re-tapping Confirm (or a retry) cannot double-insert. */
export function chatTransactionId(messageId: string): string {
  return uuidv5(`chat:${messageId}`);
}

export function lastTransaction(services: Services): Transaction | undefined {
  return services.transactions.list({}, { limit: 1, offset: 0 })[0];
}

export function executeWrite(
  call: ToolCall, messageId: string, services: Services,
  opts: { confirmedNotDuplicate?: boolean; deleteTargetId?: string; source?: 'chat_keyword' | 'chat_llm' } = {},
): WriteOutcome {
  try {
    switch (call.name) {
      case 'add_transaction': {
        const a = call.args;
        const account = services.accounts.list().find((x) => x.id === a.accountId);
        if (!account) return { status: 'error', text: t('chat.tool.accountGone') };
        if (account.currency !== a.currency) {
          return { status: 'error', text: t('chat.tool.currencyMismatch', { account: account.name, accountCurrency: account.currency, currency: a.currency }) };
        }
        const res = services.transactions.create({
          id: chatTransactionId(messageId), accountId: a.accountId, categoryId: a.categoryId, kind: a.kind,
          amountMinor: a.amountMinor, occurredOn: a.occurredOn, merchant: a.merchant, note: a.note,
          source: opts.source ?? 'chat_keyword', confirmedNotDuplicate: opts.confirmedNotDuplicate || undefined,
        });
        if (res.ok) {
          return {
            status: 'done', undoTransactionId: res.alreadyExisted ? undefined : res.transaction.id,
            text: res.alreadyExisted
              ? t('chat.tool.alreadySaved')
              : t(a.kind === 'expense' ? 'chat.tool.added.expense' : 'chat.tool.added.income', { amount: money(a.amountMinor, a.currency) }),
          };
        }
        if (res.reason === 'possible_duplicate') return { status: 'duplicate', similar: res.similar };
        return { status: 'error', text: res.message };
      }
      case 'delete_transaction': {
        const id = opts.deleteTargetId ?? lastTransaction(services)?.id;
        if (!id) return { status: 'error', text: t('chat.tool.nothingToDelete') };
        services.transactions.softDelete(id);
        return { status: 'done', text: t('chat.tool.deleted'), undoTransactionId: id };
      }
      case 'set_budget': {
        const a = call.args;
        services.budgets.set(a.categoryId, a.periodStart, a.amountMinor, a.currency);
        return { status: 'done', text: t('chat.tool.budgetSet', { amount: money(a.amountMinor, a.currency) }) };
      }
      default:
        return { status: 'error', text: t('chat.tool.noConfirmNeeded') };
    }
  } catch (e) {
    return { status: 'error', text: e instanceof Error ? e.message : t('chat.tool.error.generic') };
  }
}

export type ReadOutcome =
  | { type: 'text'; text: string; budgetLine?: string }
  | { type: 'list'; text: string; transactions: Transaction[] }
  | { type: 'navigate'; text: string; to: '/receipt/scan' }
  | { type: 'help' };

const PAGE = 200;

/**
 * Sums matching transactions page by page (bounded), integer minor units only. Uses the same "effective amount" as the
 * summaries (ADR-012): the account amount when the account is in `currency`, else the transaction's own amount.
 * Rows in other currencies are NOT converted or counted as zero: they are reported via `otherCurrencies`.
 */
function totalFor(
  services: Services, a: Extract<ToolCall, { name: 'query_totals' }>['args'], currency: string,
): { total: number; otherCurrencies: string[] } {
  const accountCurrency = new Map(services.accounts.list({ includeArchived: true }).map((x) => [x.id, x.currency]));
  const amounts: number[] = [];
  const other = new Set<string>();
  for (let offset = 0; offset < PAGE * 50; offset += PAGE) {
    const page = services.transactions.list(
      { from: a.from, to: a.to, kind: a.kind, ...(a.categoryId ? { categoryId: a.categoryId } : {}) },
      { limit: PAGE, offset },
    );
    for (const row of page) {
      if (row.accountAmountMinor !== null && accountCurrency.get(row.accountId) === currency) amounts.push(row.accountAmountMinor);
      else if (row.currency === currency) amounts.push(row.amountMinor);
      else other.add(row.currency);
    }
    if (page.length < PAGE) break;
  }
  return { total: sumMinor(amounts), otherCurrencies: [...other].sort() };
}

export function executeRead(call: ToolCall, services: Services, currency: string, categoryName: (id: string | null) => string): ReadOutcome {
  switch (call.name) {
    case 'query_totals': {
      const a = call.args;
      const { total, otherCurrencies } = totalFor(services, a, currency);
      const spent = a.kind === 'expense';
      const params = { amount: money(total, currency), from: a.from, to: a.to };
      const summary = a.categoryId
        ? t(spent ? 'chat.totals.spentOn' : 'chat.totals.receivedOn', { ...params, category: categoryName(a.categoryId) })
        : t(spent ? 'chat.totals.spent' : 'chat.totals.received', params);
      const text = otherCurrencies.length > 0
        ? t('chat.totals.withNote', { text: summary, note: t('chat.totals.otherCurrencies', { currencies: otherCurrencies.join(', ') }) })
        : summary;
      let budgetLine: string | undefined;
      if (a.kind === 'expense' && a.categoryId && monthStartOf(a.from) === monthStartOf(a.to)) {
        const p = services.budgets.listForMonth(monthStartOf(a.from)).find((b) => b.budget.categoryId === a.categoryId);
        if (p) budgetLine = t('chat.totals.budgetLine', { percent: percentOf(p.spentMinor, p.budget.amountMinor), amount: money(p.budget.amountMinor, p.budget.currency) });
      }
      return { type: 'text', text, budgetLine };
    }
    case 'list_transactions': {
      const a = call.args;
      const transactions = services.transactions.list(a.categoryId ? { categoryId: a.categoryId } : {}, { limit: a.limit, offset: 0 });
      return {
        type: 'list',
        text: transactions.length ? t('chat.list.latest', { count: transactions.length }) : t('chat.list.none'),
        transactions,
      };
    }
    case 'scan_receipt':
      return { type: 'navigate', text: t('chat.scan.opening'), to: '/receipt/scan' };
    default:
      return { type: 'help' };
  }
}
