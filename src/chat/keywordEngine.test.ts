import { describe, expect, it, test } from '@jest/globals';
import type { ChatContext, ChatDecision } from '../contracts/chat';
import { createKeywordEngine, EXAMPLE_PHRASES } from './keywordEngine';

const CTX: ChatContext = {
  today: '2026-12-07', // a Monday
  defaultCurrency: 'USD',
  defaultAccountId: 'acc-main',
  accounts: [
    { id: 'acc-main', name: 'Main' },
    { id: 'acc-card', name: 'Credit Card' },
    { id: 'acc-cash', name: 'Cash' },
  ],
  categories: [
    { id: 'cat-food', name: 'Food', kind: 'expense' },
    { id: 'cat-groceries', name: 'Groceries', kind: 'expense' },
    { id: 'cat-transport', name: 'Transport', kind: 'expense' },
    { id: 'cat-entertainment', name: 'Entertainment', kind: 'expense' },
    { id: 'cat-eating-out', name: 'Eating Out', kind: 'expense' },
    { id: 'cat-rent', name: 'Rent', kind: 'expense' },
    { id: 'cat-salary', name: 'Salary', kind: 'income' },
    { id: 'cat-freelance', name: 'Freelance', kind: 'income' },
  ],
};

const engine = createKeywordEngine();

/** Flat, comparable view of a decision. Only the fields a corpus row asserts are compared. */
interface Flat {
  type: string;
  tool?: string;
  kind?: string;
  amountMinor?: number;
  currency?: string;
  account?: string;
  category?: string | null;
  date?: string;
  from?: string;
  to?: string;
  limit?: number;
  periodStart?: string;
  target?: string;
  options?: string[];
}

function categoryName(ctx: ChatContext, id: string | null): string | null {
  if (id === null) return null;
  return ctx.categories.find((c) => c.id === id)?.name ?? id;
}

function accountName(ctx: ChatContext, id: string): string {
  return ctx.accounts.find((a) => a.id === id)?.name ?? id;
}

function flatten(decision: ChatDecision, ctx: ChatContext): Flat {
  if (decision.type === 'ask') {
    return { type: 'ask', options: decision.options?.map((o) => o.label) };
  }
  if (decision.type === 'reply') return { type: 'reply' };

  const { call } = decision;
  const base: Flat = { type: decision.type, tool: call.name };
  switch (call.name) {
    case 'add_transaction':
      return {
        ...base,
        kind: call.args.kind,
        amountMinor: call.args.amountMinor,
        currency: call.args.currency,
        account: accountName(ctx, call.args.accountId),
        category: categoryName(ctx, call.args.categoryId),
        date: call.args.occurredOn,
      };
    case 'set_budget':
      return {
        ...base,
        category: categoryName(ctx, call.args.categoryId),
        amountMinor: call.args.amountMinor,
        currency: call.args.currency,
        periodStart: call.args.periodStart,
      };
    case 'delete_transaction':
      return { ...base, target: call.args.target };
    case 'query_totals':
      return {
        ...base,
        kind: call.args.kind,
        from: call.args.from,
        to: call.args.to,
        category: categoryName(ctx, call.args.categoryId),
      };
    case 'list_transactions':
      return { ...base, limit: call.args.limit, category: categoryName(ctx, call.args.categoryId) };
    default:
      return base;
  }
}

type Row = [phrase: string, expected: Partial<Flat>];

const CORPUS: Row[] = [
  // --- add expense: basics and currency ---
  ['spent 12 on lunch yesterday', { type: 'draft', tool: 'add_transaction', kind: 'expense', amountMinor: 1200, currency: 'USD', account: 'Main', category: 'Food', date: '2026-12-06' }],
  ['I spent 12.50 on coffee', { type: 'draft', kind: 'expense', amountMinor: 1250, category: 'Food', date: '2026-12-07' }],
  ['paid 1,200 for rent', { type: 'draft', kind: 'expense', amountMinor: 120000, category: 'Rent' }],
  ['bought groceries for $45', { type: 'draft', kind: 'expense', amountMinor: 4500, currency: 'USD', category: 'Groceries' }],
  ['spent £3 on a bus ticket', { type: 'draft', amountMinor: 300, currency: 'GBP', category: 'Transport' }],
  ['spent 12 usd on taxi', { type: 'draft', amountMinor: 1200, currency: 'USD', category: 'Transport' }],
  ['spent 12 EUR on coffee', { type: 'draft', amountMinor: 1200, currency: 'EUR', category: 'Food' }],
  ['cost me 2k on rent', { type: 'draft', amountMinor: 200000, category: 'Rent' }],
  ['spent 3k on rent', { type: 'draft', amountMinor: 300000, category: 'Rent' }],
  ['spent 2.5k on rent', { type: 'draft', amountMinor: 250000, category: 'Rent' }],
  ['spent 1200 on rent', { type: 'draft', amountMinor: 120000, category: 'Rent' }],
  ['spent 1,200.50 on rent', { type: 'draft', amountMinor: 120050, category: 'Rent' }],
  ['spent 12.5 on food', { type: 'draft', amountMinor: 1250, category: 'Food' }],
  ['spent 0.99 on gum', { type: 'draft', amountMinor: 99, category: null }],
  ['spent ¥1000 on lunch', { type: 'draft', amountMinor: 1000, currency: 'JPY', category: 'Food' }],
  ['spent 1.250 bhd on rent', { type: 'draft', amountMinor: 1250, currency: 'BHD', category: 'Rent' }],
  ['spend 9 on lunch', { type: 'draft', amountMinor: 900, category: 'Food' }],
  ['cost 9 transport', { type: 'draft', amountMinor: 900, category: 'Transport' }],
  ['spent 12 on lunch with a fork', { type: 'draft', amountMinor: 1200, category: 'Food' }],
  ['spent 25 on groceries', { type: 'draft', amountMinor: 2500, category: 'Groceries' }],
  ['I bought coffee for 3.75 today', { type: 'draft', amountMinor: 375, category: 'Food', date: '2026-12-07' }],
  ['spent 10 on coffee, yesterday', { type: 'draft', amountMinor: 1000, date: '2026-12-06' }],
  ['spent 10 on coffee today', { type: 'draft', amountMinor: 1000, date: '2026-12-07' }],

  // --- add expense: dates ---
  ['spent 4 on coffee 3 days ago', { type: 'draft', amountMinor: 400, category: 'Food', date: '2026-12-04' }],
  ['spent 12 on lunch 12 march', { type: 'draft', amountMinor: 1200, category: 'Food', date: '2026-03-12' }],
  ['spent 12 on lunch on march 5', { type: 'draft', amountMinor: 1200, date: '2026-03-05' }],
  ['spent 50 on groceries on 2026-11-20', { type: 'draft', amountMinor: 5000, category: 'Groceries', date: '2026-11-20' }],
  ['spent 10 on groceries last week', { type: 'draft', amountMinor: 1000, category: 'Groceries', date: '2026-11-30' }],
  ['spent 20 on taxi on monday', { type: 'draft', amountMinor: 2000, category: 'Transport', date: '2026-11-30' }],
  ['spent 9 on lunch on sunday', { type: 'draft', amountMinor: 900, category: 'Food', date: '2026-12-06' }],
  ['spent 8 on dinner last friday', { type: 'draft', amountMinor: 800, category: 'Food', date: '2026-12-04' }],
  ['spent 10 on coffee on 2026-12-01', { type: 'draft', amountMinor: 1000, date: '2026-12-01' }],

  // --- add expense: category resolution ---
  ['spent 15 on movies', { type: 'draft', amountMinor: 1500, category: 'Entertainment' }],
  ['spent 30 at the cinema', { type: 'draft', amountMinor: 3000, category: 'Entertainment' }],
  ['paid 7 for netflix', { type: 'draft', amountMinor: 700, category: 'Entertainment' }],
  ['spent 3 on eating out', { type: 'draft', amountMinor: 300, category: 'Eating Out' }],
  ['spent 3 on eating', { type: 'draft', amountMinor: 300, category: 'Eating Out' }],
  ['spent 8 on transpot', { type: 'draft', amountMinor: 800, category: 'Transport' }],
  ['spent 8 on entertainmnt', { type: 'draft', amountMinor: 800, category: 'Entertainment' }],
  ['spent 75 on gas', { type: 'draft', amountMinor: 7500, category: null }],
  ['spent 2000 on freelance', { type: 'draft', kind: 'expense', amountMinor: 200000, category: null }],
  ['spent 5 on salary', { type: 'draft', kind: 'expense', amountMinor: 500, category: null }],

  // --- add expense: account ---
  ['spent 5 on lunch at Credit Card', { type: 'draft', amountMinor: 500, account: 'Credit Card', category: 'Food' }],
  ['paid 5 with cash on food', { type: 'draft', amountMinor: 500, account: 'Cash', category: 'Food' }],
  ['spent 20 at Credit Card on groceries', { type: 'draft', amountMinor: 2000, account: 'Credit Card', category: 'Groceries' }],
  ['spent 20 on groceries with my card', { type: 'draft', amountMinor: 2000, account: 'Main', category: 'Groceries' }],

  // --- add expense: missing or invalid amount ---
  ['spent on lunch', { type: 'ask' }],
  ['bought lunch', { type: 'ask' }],
  ['paid', { type: 'ask' }],
  ['spent 12.505 on food', { type: 'ask' }],

  // --- add income ---
  ['got paid 2000 salary', { type: 'draft', tool: 'add_transaction', kind: 'income', amountMinor: 200000, currency: 'USD', account: 'Main', category: 'Salary', date: '2026-12-07' }],
  ['received 500 freelance payment', { type: 'draft', kind: 'income', amountMinor: 50000, category: 'Freelance' }],
  ['earned 300 from freelance yesterday', { type: 'draft', kind: 'income', amountMinor: 30000, category: 'Freelance', date: '2026-12-06' }],
  ['paid me 1500 salary', { type: 'draft', kind: 'income', amountMinor: 150000, category: 'Salary' }],
  ['salary 3000', { type: 'draft', kind: 'income', amountMinor: 300000, category: 'Salary' }],
  ['income 800 freelance on 12 march', { type: 'draft', kind: 'income', amountMinor: 80000, category: 'Freelance', date: '2026-03-12' }],
  ['I got 20 from a friend', { type: 'draft', kind: 'income', amountMinor: 2000, category: null }],
  ['got 3 usd for freelance', { type: 'draft', kind: 'income', amountMinor: 300, currency: 'USD', category: 'Freelance' }],
  ['received €40', { type: 'draft', kind: 'income', amountMinor: 4000, currency: 'EUR', category: null }],
  ['got 500 GBP salary', { type: 'draft', kind: 'income', amountMinor: 50000, currency: 'GBP', category: 'Salary' }],
  ['received 1k salary monday', { type: 'draft', kind: 'income', amountMinor: 100000, category: 'Salary', date: '2026-11-30' }],
  ['got 12 on food', { type: 'draft', kind: 'income', amountMinor: 1200, category: null }],
  ['got paid', { type: 'ask' }],

  // --- totals (read-only run) ---
  ['how much did I spend on food this month', { type: 'run', tool: 'query_totals', kind: 'expense', from: '2026-12-01', to: '2026-12-31', category: 'Food' }],
  ['how much did I spend this month', { type: 'run', kind: 'expense', from: '2026-12-01', to: '2026-12-31', category: null }],
  ['how much did I earn this month', { type: 'run', kind: 'income', from: '2026-12-01', to: '2026-12-31', category: null }],
  ['total income last month', { type: 'run', kind: 'income', from: '2026-11-01', to: '2026-11-30' }],
  ['total spent yesterday', { type: 'run', kind: 'expense', from: '2026-12-06', to: '2026-12-06' }],
  ['how much on groceries last week', { type: 'run', kind: 'expense', from: '2026-11-30', to: '2026-12-06', category: 'Groceries' }],
  ['total spending on transport', { type: 'run', kind: 'expense', from: '2026-12-01', to: '2026-12-31', category: 'Transport' }],
  ['how much did I spend on food on monday', { type: 'run', kind: 'expense', from: '2026-11-30', to: '2026-11-30', category: 'Food' }],
  ['how much did I spend on eating out this month', { type: 'run', kind: 'expense', from: '2026-12-01', to: '2026-12-31', category: 'Eating Out' }],
  ['total', { type: 'run', kind: 'expense', from: '2026-12-01', to: '2026-12-31', category: null }],

  // --- list (read-only run) ---
  ['show my transactions', { type: 'run', tool: 'list_transactions', limit: 10, category: null }],
  ['list 5 transactions', { type: 'run', tool: 'list_transactions', limit: 5 }],
  ['show last 3 transactions for food', { type: 'run', tool: 'list_transactions', limit: 3, category: 'Food' }],
  ['show my groceries', { type: 'run', tool: 'list_transactions', limit: 10, category: 'Groceries' }],
  ['list all transactions', { type: 'run', tool: 'list_transactions', limit: 10 }],
  ['show 100 transactions', { type: 'run', tool: 'list_transactions', limit: 50 }],
  ['list transactions', { type: 'run', tool: 'list_transactions', limit: 10 }],

  // --- delete last (always a draft) ---
  ['delete my last transaction', { type: 'draft', tool: 'delete_transaction', target: 'last' }],
  ['remove last transaction', { type: 'draft', tool: 'delete_transaction', target: 'last' }],
  ['delete the last one', { type: 'draft', tool: 'delete_transaction', target: 'last' }],
  ['please remove my last expense', { type: 'draft', tool: 'delete_transaction', target: 'last' }],
  ['delete last transaction', { type: 'draft', tool: 'delete_transaction', target: 'last' }],
  ['delete all transactions', { type: 'reply' }],

  // --- budgets (always a draft) ---
  ['set groceries budget to 300', { type: 'draft', tool: 'set_budget', category: 'Groceries', amountMinor: 30000, currency: 'USD', periodStart: '2026-12-01' }],
  ['set food budget to 250.50', { type: 'draft', tool: 'set_budget', category: 'Food', amountMinor: 25050 }],
  ['groceries budget 120', { type: 'draft', tool: 'set_budget', category: 'Groceries', amountMinor: 12000 }],
  ['budget 1,000', { type: 'draft', tool: 'set_budget', category: null, amountMinor: 100000 }],
  ['set my monthly budget to 2k', { type: 'draft', tool: 'set_budget', category: null, amountMinor: 200000 }],
  ['set transport budget to €150', { type: 'draft', tool: 'set_budget', category: 'Transport', amountMinor: 15000, currency: 'EUR' }],
  ['set entertainment budget to 50 usd', { type: 'draft', tool: 'set_budget', category: 'Entertainment', amountMinor: 5000, currency: 'USD' }],
  ['set rent budget to 1200', { type: 'draft', tool: 'set_budget', category: 'Rent', amountMinor: 120000 }],
  ['set budget to 800', { type: 'draft', tool: 'set_budget', category: null, amountMinor: 80000 }],
  ['set total budget to 900', { type: 'draft', tool: 'set_budget', category: null, amountMinor: 90000 }],
  ['set eating out budget to 60', { type: 'draft', tool: 'set_budget', category: 'Eating Out', amountMinor: 6000 }],
  ['set groceries budget to ¥5000', { type: 'draft', tool: 'set_budget', category: 'Groceries', amountMinor: 5000, currency: 'JPY' }],
  ['budget for food', { type: 'ask' }],
  ['set sushi budget to 100', { type: 'ask' }],

  // --- scan and help ---
  ['scan a receipt', { type: 'run', tool: 'scan_receipt' }],
  ['scan', { type: 'run', tool: 'scan_receipt' }],
  ['I have a receipt to add', { type: 'run', tool: 'scan_receipt' }],
  ['help', { type: 'reply' }],
  ['what can you do', { type: 'reply' }],
  ['what can you do?', { type: 'reply' }],
  ['Help me', { type: 'reply' }],

  // --- no match ---
  ['hello', { type: 'reply' }],
  ['good morning', { type: 'reply' }],
  ['thanks', { type: 'reply' }],
  ['what is the weather', { type: 'reply' }],
  ['asdfgh', { type: 'reply' }],
  ['lunch', { type: 'reply' }],
];

/**
 * Phrases the keyword engine does not support yet. Kept on purpose (not deleted) so the gap stays visible.
 */
const KNOWN_GAPS: [phrase: string, note: string][] = [
  ['how much income in march', 'month names without a day are not read as a range (expected 2026-03-01..2026-03-31)'],
  ['spent 12 € on coffee', 'currency symbol after the number is not read (expected EUR 1200)'],
  ['how much budget is left', 'budget status query is not a tool; currently asks for an amount'],
  ['€5 uber to work', 'no expense verb; a bare amount plus a merchant is not an intent in the brief (expected EUR 500, Transport)'],
];

describe('keyword chat engine corpus', () => {
  it('has at least 100 corpus phrases', () => {
    expect(CORPUS.length).toBeGreaterThanOrEqual(100);
  });

  it.each(CORPUS)('%s', (phrase, expected) => {
    const decision = engine.handle(phrase, CTX);
    expect(flatten(decision, CTX)).toMatchObject(expected);
  });

  describe('known gaps', () => {
    it.each(KNOWN_GAPS)('%s', (phrase) => {
      // Documented gap: the engine must still return a decision for these, but not necessarily the right one.
      expect(engine.handle(phrase, CTX).type).toMatch(/^(draft|run|ask|reply)$/);
    });
    KNOWN_GAPS.forEach(([phrase, note]) => test.todo(`${phrase} (${note})`));
  });
});

describe('keyword chat engine behaviour', () => {
  it('suggests at least three example phrases on no match', () => {
    const decision = engine.handle('hello there', CTX);
    expect(decision.type).toBe('reply');
    if (decision.type !== 'reply') return;
    expect(decision.suggestions.length).toBeGreaterThanOrEqual(3);
    expect(decision.suggestions).toEqual([...EXAMPLE_PHRASES]);
  });

  it('suggests at least three example phrases on help', () => {
    const decision = engine.handle('what can you do', CTX);
    if (decision.type !== 'reply') throw new Error('expected reply');
    expect(decision.suggestions.length).toBeGreaterThanOrEqual(3);
  });

  it('asks for the category when two categories share the same name', () => {
    const ctx: ChatContext = {
      ...CTX,
      categories: [
        { id: 'a', name: 'Food', kind: 'expense' },
        { id: 'b', name: 'Food', kind: 'expense' },
      ],
    };
    const decision = engine.handle('spent 5 on food', ctx);
    expect(decision).toMatchObject({ type: 'ask', options: [{ id: 'a', label: 'Food' }, { id: 'b', label: 'Food' }] });
  });

  it('asks for the category when a budget phrase matches no category', () => {
    const decision = engine.handle('set sushi budget to 100', CTX);
    expect(decision.type).toBe('ask');
  });

  it('never returns a write outside a draft (write tools are never run directly)', () => {
    const phrases = CORPUS.map(([phrase]) => phrase);
    for (const phrase of phrases) {
      const decision = engine.handle(phrase, CTX);
      if (decision.type === 'run') {
        expect(['query_totals', 'list_transactions', 'scan_receipt', 'help']).toContain(decision.call.name);
      }
    }
  });

  it('is deterministic for the same input', () => {
    const first = engine.handle('spent 12 on lunch yesterday', CTX);
    const second = engine.handle('spent 12 on lunch yesterday', CTX);
    expect(second).toEqual(first);
  });
});
