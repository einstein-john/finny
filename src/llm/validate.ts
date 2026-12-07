/**
 * Parses + validates raw model text into a ChatDecision with the SAME slot rules as keyword mode (ADR-005/006).
 * The model is untrusted: anything malformed, unknown, or out of range yields `ok: false`, never a write draft.
 */
import { currencyExponent, formatMinor } from '../chat/amount';
import { EXAMPLE_PHRASES } from '../chat/keywordEngine';
import type { ChatContext, ChatDecision, ToolCall } from '../contracts/chat';
import type { FlowKind } from '../contracts/services';

export const ENABLED_CURRENCIES: readonly string[] = ['EUR', 'USD', 'GBP', 'NGN', 'TRY'];
/** Upper bound on a single amount in minor units; anything above is treated as a model error. */
export const MAX_AMOUNT_MINOR = 10_000_000_000;
const MAX_PAST_YEARS = 10;
const MAX_FUTURE_DAYS = 366;
const DAY_MS = 86_400_000;

export type ValidationResult = { ok: true; decision: ChatDecision } | { ok: false; reason: string };

const fail = (reason: string): ValidationResult => ({ ok: false, reason });
const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

function parseJson(text: string): unknown {
  const trimmed = text.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
  try {
    return JSON.parse(trimmed);
  } catch {
    const start = trimmed.indexOf('{');
    const end = trimmed.lastIndexOf('}');
    if (start < 0 || end <= start) return undefined;
    try {
      return JSON.parse(trimmed.slice(start, end + 1));
    } catch {
      return undefined;
    }
  }
}

function toEpochDay(iso: string): number | undefined {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!m) return undefined;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const ms = Date.UTC(y, mo - 1, d);
  const back = new Date(ms);
  if (back.getUTCFullYear() !== y || back.getUTCMonth() !== mo - 1 || back.getUTCDate() !== d) return undefined;
  return ms / DAY_MS;
}

/** Valid calendar date, not more than 10 years back or ~1 year ahead of ctx.today. */
function checkDate(value: unknown, today: string): string | undefined {
  if (typeof value !== 'string') return undefined;
  const day = toEpochDay(value);
  const now = toEpochDay(today);
  if (day === undefined || now === undefined) return undefined;
  if (day > now + MAX_FUTURE_DAYS || day < now - MAX_PAST_YEARS * 366) return undefined;
  return value;
}

function checkAmount(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0 && value <= MAX_AMOUNT_MINOR ? value : undefined;
}

function checkCurrency(value: unknown, ctx: ChatContext): string {
  const code = typeof value === 'string' ? value.trim().toUpperCase() : '';
  return ENABLED_CURRENCIES.includes(code) ? code : ctx.defaultCurrency;
}

const isKind = (v: unknown): v is FlowKind => v === 'expense' || v === 'income';

/** Returns the id if it is null (allowed) or an existing category of the required kind; undefined = invalid. */
function checkCategory(value: unknown, ctx: ChatContext, kind: FlowKind): string | null | undefined {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value !== 'string') return undefined;
  const found = ctx.categories.find((c) => c.id === value);
  return found && found.kind === kind ? found.id : undefined;
}

const categoryLabel = (ctx: ChatContext, id: string | null): string =>
  id === null ? 'no category' : ctx.categories.find((c) => c.id === id)?.name ?? id;

function helpDecision(): ChatDecision {
  return {
    type: 'reply',
    text: 'I can add expenses and income, show totals or lists, set budgets, delete your last transaction, or scan a receipt. Try one of these:',
    suggestions: [...EXAMPLE_PHRASES],
  };
}

function validateCall(tool: string, args: Record<string, unknown>, ctx: ChatContext): ValidationResult {
  switch (tool) {
    case 'help':
      return { ok: true, decision: helpDecision() };
    case 'scan_receipt':
      return { ok: true, decision: { type: 'run', call: { name: 'scan_receipt', args: {} } } };
    case 'delete_transaction': {
      if (args.target !== 'last') return fail('delete target must be "last"');
      return { ok: true, decision: { type: 'draft', call: { name: 'delete_transaction', args: { target: 'last' } }, summary: 'Delete your most recent transaction' } };
    }
    case 'add_transaction': {
      if (!isKind(args.kind)) return fail('bad kind');
      const amountMinor = checkAmount(args.amountMinor);
      if (amountMinor === undefined) return fail('bad amountMinor');
      const categoryId = checkCategory(args.categoryId, ctx, args.kind);
      if (categoryId === undefined) return fail('unknown category or kind mismatch');
      const account = ctx.accounts.find((a) => a.id === args.accountId);
      if (!account) return fail('unknown account');
      const occurredOn = checkDate(args.occurredOn, ctx.today);
      if (occurredOn === undefined) return fail('bad occurredOn');
      const currency = checkCurrency(args.currency, ctx);
      const call: ToolCall = {
        name: 'add_transaction',
        args: {
          kind: args.kind, amountMinor, currency, accountId: account.id, categoryId, occurredOn,
          ...(typeof args.merchant === 'string' && args.merchant.trim() ? { merchant: args.merchant.trim().slice(0, 80) } : {}),
          ...(typeof args.note === 'string' && args.note.trim() ? { note: args.note.trim().slice(0, 200) } : {}),
        },
      };
      const summary = `Add ${args.kind}: ${formatMinor(amountMinor, currencyExponent(currency))} ${currency}, ${categoryLabel(ctx, categoryId)}, ${account.name}, ${occurredOn}`;
      return { ok: true, decision: { type: 'draft', call, summary } };
    }
    case 'set_budget': {
      const amountMinor = checkAmount(args.amountMinor);
      if (amountMinor === undefined) return fail('bad amountMinor');
      const categoryId = checkCategory(args.categoryId, ctx, 'expense');
      if (categoryId === undefined) return fail('unknown category or not an expense category');
      const start = checkDate(args.periodStart, ctx.today);
      if (start === undefined) return fail('bad periodStart');
      const periodStart = `${start.slice(0, 7)}-01`;
      const currency = checkCurrency(args.currency, ctx);
      const label = categoryId === null ? 'overall' : categoryLabel(ctx, categoryId);
      const summary = `Set ${label} budget to ${formatMinor(amountMinor, currencyExponent(currency))} ${currency} for ${periodStart.slice(0, 7)}`;
      return { ok: true, decision: { type: 'draft', call: { name: 'set_budget', args: { categoryId, amountMinor, currency, periodStart } }, summary } };
    }
    case 'query_totals': {
      if (!isKind(args.kind)) return fail('bad kind');
      const from = checkDate(args.from, ctx.today);
      const to = checkDate(args.to, ctx.today);
      if (from === undefined || to === undefined || from > to) return fail('bad date range');
      const categoryId = checkCategory(args.categoryId, ctx, args.kind);
      if (categoryId === undefined) return fail('unknown category or kind mismatch');
      return { ok: true, decision: { type: 'run', call: { name: 'query_totals', args: { from, to, kind: args.kind, categoryId } } } };
    }
    case 'list_transactions': {
      if (typeof args.limit !== 'number' || !Number.isInteger(args.limit) || args.limit < 1) return fail('bad limit');
      const categoryId = checkCategory(args.categoryId, ctx, 'expense') ?? checkCategory(args.categoryId, ctx, 'income');
      if (categoryId === undefined) return fail('unknown category');
      return { ok: true, decision: { type: 'run', call: { name: 'list_transactions', args: { limit: Math.min(args.limit, 50), categoryId } } } };
    }
    default:
      return fail('unknown tool');
  }
}

export function validateModelOutput(text: string, ctx: ChatContext): ValidationResult {
  const parsed = parseJson(text);
  if (!isRecord(parsed)) return fail('not a JSON object');
  if (typeof parsed.tool !== 'string') return fail('missing tool');
  const args = parsed.args === undefined ? {} : parsed.args;
  if (!isRecord(args)) return fail('args must be an object');
  return validateCall(parsed.tool, args, ctx);
}
