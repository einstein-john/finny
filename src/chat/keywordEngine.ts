/**
 * Keyword chat engine (ADR-005, English only). Pure and deterministic: message + ctx in, decision out.
 * It never writes; write tools come back as drafts for the UI to confirm.
 * Dates come only from ctx.today (no Date.now()).
 */
import type { ChatContext, ChatDecision, ChatEngine, ToolCall } from '../contracts/chat';
import type { FlowKind } from '../contracts/services';
import {
  CURRENCY_SYMBOLS,
  currencyExponent,
  formatMinor,
  isKnownCurrency,
  parseAmountToMinor,
} from './amount';

type Category = ChatContext['categories'][number];
type Option = { id: string; label: string };

export const EXAMPLE_PHRASES: readonly string[] = [
  'spent 12 on lunch yesterday',
  'got paid 2000 salary',
  'how much did I spend on food this month',
  'set groceries budget to 300',
  'delete my last transaction',
  'scan a receipt',
];

/** Synonym word -> category name (the category must exist in ctx.categories to resolve). */
const SYNONYMS: Readonly<Record<string, string>> = {
  lunch: 'food', dinner: 'food', breakfast: 'food', brunch: 'food', coffee: 'food',
  cafe: 'food', restaurant: 'food', takeaway: 'food', takeout: 'food', snack: 'food',
  grocery: 'groceries', supermarket: 'groceries',
  uber: 'transport', taxi: 'transport', bus: 'transport', metro: 'transport',
  train: 'transport', fuel: 'transport', petrol: 'transport', parking: 'transport',
  cinema: 'entertainment', movie: 'entertainment', movies: 'entertainment', concert: 'entertainment',
  netflix: 'entertainment', spotify: 'subscriptions',
};

/** Words that never name a category when reading a budget phrase ("set my groceries budget"). */
const BUDGET_STOP_WORDS: ReadonlySet<string> = new Set([
  'set', 'my', 'the', 'a', 'an', 'to', 'for', 'on', 'please', 'change', 'update', 'make', 'i',
  'want', 'monthly', 'overall', 'total', 'how', 'much', 'is', 'left', 'what', 'whats', 'of',
]);

const HELP_RE = /\b(help|what can you do)\b/;
const SCAN_RE = /\b(scan|receipt)\b/;
const DELETE_RE = /\b(delete|remove)\b/;
const LAST_RE = /\blast\b/;
const BUDGET_RE = /\bbudgets?\b/;
const TOTAL_RE = /\b(how much|total|totals)\b/;
const LIST_RE = /\b(show|list)\b/;
const INCOME_VERB_RE = /\b(got|received|earned|earn|paid me)\b/;
const INCOME_NOUN_RE = /\b(salary|income)\b/;
const EXPENSE_VERB_RE = /\b(spent|spend|paid|bought|cost|costs)\b/;

const MONTH_WORD = 'jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?';
const MONTH_PREFIXES = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const WEEKDAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
const DAY_MS = 86_400_000;

// ---------- text helpers ----------

function normalize(message: string): string {
  return message.toLowerCase().replace(/[’‘]/g, "'").replace(/\s+/g, ' ').trim();
}

function tokensOf(text: string): string[] {
  return text.toLowerCase().match(/[a-z]+/g) ?? [];
}

function containsPhrase(haystack: string[], needle: string[]): boolean {
  if (needle.length === 0 || needle.length > haystack.length) return false;
  for (let start = 0; start <= haystack.length - needle.length; start += 1) {
    let matches = true;
    for (let i = 0; i < needle.length; i += 1) {
      if (haystack[start + i] !== needle[i]) { matches = false; break; }
    }
    if (matches) return true;
  }
  return false;
}

function editDistance(a: string, b: string): number {
  let previous = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i += 1) {
    const current = [i];
    for (let j = 1; j <= b.length; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      current[j] = Math.min(previous[j] + 1, current[j - 1] + 1, previous[j - 1] + cost);
    }
    previous = current;
  }
  return previous[b.length];
}

// ---------- date helpers (pure UTC arithmetic) ----------

function validIsoDate(year: number, month: number, day: number): string | undefined {
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) {
    return undefined;
  }
  return date.toISOString().slice(0, 10);
}

function addDays(iso: string, days: number): string {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d) + days * DAY_MS).toISOString().slice(0, 10);
}

function monthRange(year: number, month: number): { from: string; to: string } {
  const from = validIsoDate(year, month, 1) as string;
  const to = new Date(Date.UTC(year, month, 0)).toISOString().slice(0, 10);
  return { from, to };
}

function shiftMonth(iso: string, delta: number): { year: number; month: number } {
  const [y, m] = iso.split('-').map(Number);
  const index = y * 12 + (m - 1) + delta;
  return { year: Math.floor(index / 12), month: (index % 12) + 1 };
}

function weekdayBefore(today: string, weekday: number): string {
  const [y, m, d] = today.split('-').map(Number);
  const todayDow = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  let delta = (todayDow - weekday + 7) % 7;
  if (delta === 0) delta = 7;
  return addDays(today, -delta);
}

interface DateHit { day?: string; range?: { from: string; to: string } }
interface DateRule {
  re: RegExp;
  resolve: (groups: (string | undefined)[], today: string) => DateHit | undefined;
}

const DATE_RULES: DateRule[] = [
  {
    re: /\b(\d{4})-(\d{2})-(\d{2})\b/g,
    resolve: ([y, m, d]) => {
      const day = validIsoDate(Number(y), Number(m), Number(d));
      return day ? { day } : undefined;
    },
  },
  {
    re: new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+(${MONTH_WORD})\\b(?:,?\\s+(\\d{4}))?`, 'g'),
    resolve: ([d, monthWord, year], today) => {
      const month = MONTH_PREFIXES.indexOf((monthWord ?? '').slice(0, 3)) + 1;
      const day = validIsoDate(Number(year ?? today.slice(0, 4)), month, Number(d));
      return day ? { day } : undefined;
    },
  },
  {
    re: new RegExp(`\\b(${MONTH_WORD})\\s+(\\d{1,2})(?:st|nd|rd|th)?\\b(?:,?\\s+(\\d{4}))?`, 'g'),
    resolve: ([monthWord, d, year], today) => {
      const month = MONTH_PREFIXES.indexOf((monthWord ?? '').slice(0, 3)) + 1;
      const day = validIsoDate(Number(year ?? today.slice(0, 4)), month, Number(d));
      return day ? { day } : undefined;
    },
  },
  {
    re: /\b(\d{1,2}) days? ago\b/g,
    resolve: ([n], today) => ({ day: addDays(today, -Number(n)) }),
  },
  { re: /\byesterday\b/g, resolve: (_g, today) => ({ day: addDays(today, -1) }) },
  { re: /\btoday\b/g, resolve: (_g, today) => ({ day: today }) },
  {
    re: /\blast week\b/g,
    resolve: (_g, today) => ({ day: addDays(today, -7), range: { from: addDays(today, -7), to: addDays(today, -1) } }),
  },
  {
    re: /\bthis month\b/g,
    resolve: (_g, today) => {
      const [y, m] = today.split('-').map(Number);
      return { range: monthRange(y, m) };
    },
  },
  {
    re: /\blast month\b/g,
    resolve: (_g, today) => {
      const { year, month } = shiftMonth(today, -1);
      return { range: monthRange(year, month) };
    },
  },
  {
    re: new RegExp(`\\b(?:(?:last|on) )?(${WEEKDAYS.join('|')})\\b`, 'g'),
    resolve: ([name], today) => ({ day: weekdayBefore(today, WEEKDAYS.indexOf(name ?? '')) }),
  },
];

/** Removes every recognised date phrase from the text (so its digits are not read as amounts). */
function extractDate(text: string, today: string): { hit?: DateHit; rest: string } {
  let hit: DateHit | undefined;
  let rest = text;
  for (const rule of DATE_RULES) {
    rest = rest.replace(rule.re, (match: string, ...groups: (string | undefined)[]) => {
      const found = rule.resolve(groups, today);
      if (!found) return match;
      hit = hit ?? found;
      return ' ';
    });
  }
  return { hit, rest };
}

// ---------- amount slot ----------

type AmountSlot =
  | { status: 'missing' }
  | { status: 'invalid' }
  | { status: 'ok'; minor: number; currency: string };

const AMOUNT_TOKEN_RE = /(?:(\$|€|£|¥)\s*)?(?:\b([a-z]{3})\s+)?(\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:[.,]\d+)?)(?:\s*(k)(?![a-z]))?(?:\s*([a-z]{3})\b)?/gi;

/** First amount in the text. An amount with a currency mark or "k" wins over a bare number. */
function findAmount(text: string, defaultCurrency: string): AmountSlot {
  const candidates: { raw: string; currency?: string; marked: boolean }[] = [];
  for (const match of text.matchAll(AMOUNT_TOKEN_RE)) {
    const [, symbol, prefixCode, numberRaw, kFlag, suffixCode] = match;
    const code = (suffixCode ?? prefixCode ?? '').toUpperCase();
    const currency = symbol ? CURRENCY_SYMBOLS[symbol] : isKnownCurrency(code) ? code : undefined;
    candidates.push({
      raw: numberRaw + (kFlag ? 'k' : ''),
      currency,
      marked: Boolean(currency) || Boolean(kFlag),
    });
  }
  if (candidates.length === 0) return { status: 'missing' };

  const chosen = candidates.find((c) => c.marked) ?? candidates[0];
  const currency = chosen.currency ?? defaultCurrency;
  const minor = parseAmountToMinor(chosen.raw, currencyExponent(currency));
  return minor === null ? { status: 'invalid' } : { status: 'ok', minor, currency };
}

// ---------- category and account slots ----------

type CategoryMatch =
  | { status: 'none' }
  | { status: 'one'; category: Category }
  | { status: 'ambiguous'; options: Option[] };

function classify(matches: Category[]): CategoryMatch {
  const unique = matches.filter((c, i) => matches.findIndex((o) => o.id === c.id) === i);
  if (unique.length === 0) return { status: 'none' };
  if (unique.length === 1) return { status: 'one', category: unique[0] };
  return { status: 'ambiguous', options: unique.map((c) => ({ id: c.id, label: c.name })) };
}

/** Exact name, then synonym, then fuzzy (edit distance <= 1 on words of 5+ letters). */
function resolveCategory(text: string, categories: Category[]): CategoryMatch {
  const tokens = tokensOf(text);

  const exact = categories.filter((c) => containsPhrase(tokens, tokensOf(c.name)));
  if (exact.length > 0) return classify(exact);

  const targets = new Set(tokens.map((t) => SYNONYMS[t]).filter((t): t is string => Boolean(t)));
  const bySynonym = categories.filter((c) => targets.has(c.name.trim().toLowerCase()));
  if (bySynonym.length > 0) return classify(bySynonym);

  const fuzzy = categories.filter((c) =>
    tokensOf(c.name).some((nameToken) =>
      nameToken.length >= 5 &&
      tokens.some((t) => t.length >= 5 && editDistance(t, nameToken) <= 1)));
  return classify(fuzzy);
}

function resolveAccount(text: string, ctx: ChatContext): string {
  const tokens = tokensOf(text);
  let best: { id: string; length: number } | undefined;
  for (const account of ctx.accounts) {
    const nameTokens = tokensOf(account.name);
    if (containsPhrase(tokens, nameTokens) && (!best || nameTokens.length > best.length)) {
      best = { id: account.id, length: nameTokens.length };
    }
  }
  return best?.id ?? ctx.defaultAccountId;
}

function accountName(ctx: ChatContext, id: string): string {
  return ctx.accounts.find((a) => a.id === id)?.name ?? id;
}

function categoryName(ctx: ChatContext, id: string | null): string {
  if (id === null) return 'no category';
  return ctx.categories.find((c) => c.id === id)?.name ?? id;
}

// ---------- decisions ----------

function ask(question: string, options?: Option[]): ChatDecision {
  return options ? { type: 'ask', question, options } : { type: 'ask', question };
}

function helpReply(): ChatDecision {
  return {
    type: 'reply',
    text: 'I can add expenses and income, show totals or lists, set budgets, delete your last transaction, or scan a receipt. Try one of these:',
    suggestions: [...EXAMPLE_PHRASES],
  };
}

function noMatch(): ChatDecision {
  return {
    type: 'reply',
    text: "Sorry, I didn't catch that. Try one of these:",
    suggestions: [...EXAMPLE_PHRASES],
  };
}

/**
 * Income verbs win ("got paid 2000 salary"); an explicit expense verb beats a bare income noun
 * ("spent 5 on salary"). Returns null when neither a verb nor a noun names a flow.
 */
function flowKindOf(text: string): FlowKind | null {
  if (INCOME_VERB_RE.test(text)) return 'income';
  if (EXPENSE_VERB_RE.test(text)) return 'expense';
  if (INCOME_NOUN_RE.test(text)) return 'income';
  return null;
}

function addDecision(kind: FlowKind, text: string, hit: DateHit | undefined, ctx: ChatContext): ChatDecision {
  const amount = findAmount(text, ctx.defaultCurrency);
  if (amount.status === 'missing') {
    return ask(kind === 'expense' ? 'How much did you spend?' : 'How much did you receive?');
  }
  if (amount.status === 'invalid') return ask("I couldn't read that amount. How much was it?");

  const category = resolveCategory(text, ctx.categories.filter((c) => c.kind === kind));
  if (category.status === 'ambiguous') return ask('Which category did you mean?', category.options);

  const categoryId = category.status === 'one' ? category.category.id : null;
  const accountId = resolveAccount(text, ctx);
  const occurredOn = hit?.day ?? ctx.today;
  const call: ToolCall = {
    name: 'add_transaction',
    args: { kind, amountMinor: amount.minor, currency: amount.currency, accountId, categoryId, occurredOn },
  };
  const exponent = currencyExponent(amount.currency);
  const summary = `Add ${kind}: ${formatMinor(amount.minor, exponent)} ${amount.currency}, ${categoryName(ctx, categoryId)}, ${accountName(ctx, accountId)}, ${occurredOn}`;
  return { type: 'draft', call, summary };
}

function budgetDecision(text: string, ctx: ChatContext): ChatDecision {
  const budgetAt = text.search(BUDGET_RE);
  const before = text.slice(0, budgetAt);
  const after = text.slice(budgetAt);

  const phrase = tokensOf(before).filter((w) => !BUDGET_STOP_WORDS.has(w)).join(' ');
  let categoryId: string | null = null;
  if (phrase !== '') {
    const category = resolveCategory(phrase, ctx.categories.filter((c) => c.kind === 'expense'));
    if (category.status === 'none') return ask(`I couldn't find a category called "${phrase}". Which one?`);
    if (category.status === 'ambiguous') return ask('Which category did you mean?', category.options);
    categoryId = category.category.id;
  }

  const amount = findAmount(after, ctx.defaultCurrency);
  if (amount.status === 'missing') return ask('What amount should the budget be?');
  if (amount.status === 'invalid') return ask("I couldn't read that amount. What should the budget be?");

  const periodStart = `${ctx.today.slice(0, 7)}-01`;
  const call: ToolCall = {
    name: 'set_budget',
    args: { categoryId, amountMinor: amount.minor, currency: amount.currency, periodStart },
  };
  const exponent = currencyExponent(amount.currency);
  const summary = `Set ${categoryName(ctx, categoryId) === 'no category' ? 'overall' : categoryName(ctx, categoryId)} budget to ${formatMinor(amount.minor, exponent)} ${amount.currency} for ${periodStart.slice(0, 7)}`;
  return { type: 'draft', call, summary };
}

function totalsDecision(text: string, hit: DateHit | undefined, ctx: ChatContext): ChatDecision {
  const kind: FlowKind = flowKindOf(text) ?? 'expense';
  const category = resolveCategory(text, ctx.categories.filter((c) => c.kind === kind));
  if (category.status === 'ambiguous') return ask('Which category did you mean?', category.options);

  const [y, m] = ctx.today.split('-').map(Number);
  const range = hit?.range ?? (hit?.day ? { from: hit.day, to: hit.day } : monthRange(y, m));
  return {
    type: 'run',
    call: {
      name: 'query_totals',
      args: {
        from: range.from,
        to: range.to,
        kind,
        categoryId: category.status === 'one' ? category.category.id : null,
      },
    },
  };
}

function listDecision(text: string, ctx: ChatContext): ChatDecision {
  const category = resolveCategory(text, ctx.categories);
  if (category.status === 'ambiguous') return ask('Which category did you mean?', category.options);

  const countMatch = /\b(\d{1,3})\b/.exec(text);
  const limit = countMatch ? Math.min(Math.max(Number(countMatch[1]), 1), 50) : 10;
  return {
    type: 'run',
    call: {
      name: 'list_transactions',
      args: { limit, categoryId: category.status === 'one' ? category.category.id : null },
    },
  };
}

function decide(text: string, ctx: ChatContext): ChatDecision {
  if (HELP_RE.test(text)) return helpReply();
  if (SCAN_RE.test(text)) return { type: 'run', call: { name: 'scan_receipt', args: {} } };
  if (DELETE_RE.test(text) && LAST_RE.test(text)) {
    return {
      type: 'draft',
      call: { name: 'delete_transaction', args: { target: 'last' } },
      summary: 'Delete your most recent transaction',
    };
  }

  const { hit, rest } = extractDate(text, ctx.today);
  if (BUDGET_RE.test(rest)) return budgetDecision(rest, ctx);
  if (TOTAL_RE.test(rest)) return totalsDecision(rest, hit, ctx);
  if (LIST_RE.test(rest)) return listDecision(rest, ctx);
  const kind = flowKindOf(rest);
  if (kind) return addDecision(kind, rest, hit, ctx);
  return noMatch();
}

export function createKeywordEngine(): ChatEngine {
  return {
    handle(message: string, ctx: ChatContext): ChatDecision {
      return decide(normalize(message), ctx);
    },
  };
}
