/**
 * Chat contract (ADR-005, build-plan D7). The engine is PURE: message in, decision out. It never writes.
 * The UI renders drafts as a card; only a Confirm tap executes the tool via the services.
 */
import type { FlowKind } from './services';

export interface ChatContext {
  /** Today as YYYY-MM-DD (injected so tests are deterministic). */
  today: string;
  defaultCurrency: string;
  defaultAccountId: string;
  accounts: { id: string; name: string }[];
  categories: { id: string; name: string; kind: FlowKind }[];
}

export type ToolCall =
  | { name: 'add_transaction'; args: { kind: FlowKind; amountMinor: number; currency: string; accountId: string; categoryId: string | null; occurredOn: string; merchant?: string; note?: string } }
  | { name: 'delete_transaction'; args: { target: 'last' } }
  | { name: 'set_budget'; args: { categoryId: string | null; amountMinor: number; currency: string; periodStart: string } }
  | { name: 'query_totals'; args: { from: string; to: string; kind: FlowKind; categoryId: string | null } }
  | { name: 'list_transactions'; args: { limit: number; categoryId: string | null } }
  | { name: 'scan_receipt'; args: Record<string, never> }
  | { name: 'help'; args: Record<string, never> };

export const WRITE_TOOLS = ['add_transaction', 'delete_transaction', 'set_budget'] as const;

export type ChatDecision =
  /** Write tool: show a draft card (Confirm / Edit / Discard). `summary` is human readable. */
  | { type: 'draft'; call: ToolCall; summary: string }
  /** Read-only/navigation tool: UI executes immediately. */
  | { type: 'run'; call: ToolCall }
  /** Missing/ambiguous slot: ask ONE short follow-up. `options` present for ambiguity. */
  | { type: 'ask'; question: string; options?: { id: string; label: string }[] }
  /** No match / help text. Always includes example phrases. */
  | { type: 'reply'; text: string; suggestions: string[] };

export interface ChatEngine {
  handle(message: string, ctx: ChatContext): ChatDecision;
}

/**
 * Async engine (ADR-006): same decision shape, produced possibly by the on-device LLM.
 * Like ChatEngine it only PROPOSES; the UI executes after an explicit Confirm tap.
 * `engine` says who produced the decision; `fellBack` is true when the LLM was tried and the keyword engine answered.
 */
export interface AsyncChatEngine {
  handleAsync(
    message: string,
    ctx: ChatContext,
    opts?: { signal?: AbortSignal },
  ): Promise<ChatDecision & { engine: 'keyword' | 'llm'; fellBack?: boolean }>;
}
