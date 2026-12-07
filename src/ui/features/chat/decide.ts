import { WRITE_TOOLS, type AsyncChatEngine, type ChatContext, type ChatDecision, type ChatEngine } from '../../../contracts/chat';

/** Who produced a decision. `fellBack` is true when the on-device model was tried and the keyword engine answered. */
export interface EngineInfo {
  readonly engine: 'keyword' | 'llm';
  readonly fellBack: boolean;
}

export type Decided = { readonly decision: ChatDecision; readonly info: EngineInfo };

const isWriteTool = (name: string): boolean => (WRITE_TOOLS as readonly string[]).includes(name);

/** Wraps the pure keyword engine in the async shape, so the UI has one code path. */
export function asAsyncEngine(keyword: ChatEngine): AsyncChatEngine {
  return {
    handleAsync: (message, ctx) => Promise.resolve({ ...keyword.handle(message, ctx), engine: 'keyword' as const }),
  };
}

/**
 * Confirm-before-write is mandatory whatever engine produced the decision (ADR-005/006): a write tool is ALWAYS
 * shown as a draft card, never run directly, and a draft is never made for a read tool. Defence in depth: the
 * engines already do this, but the UI must not depend on it.
 */
export function enforceConfirmBeforeWrite(decision: ChatDecision): ChatDecision {
  if (decision.type === 'run' && isWriteTool(decision.call.name)) return { type: 'draft', call: decision.call, summary: '' };
  if (decision.type === 'draft' && !isWriteTool(decision.call.name)) return { type: 'run', call: decision.call };
  return decision;
}

/**
 * One chat turn. The engines are stateless: a follow-up answer is re-sent together with the question it completes
 * (`pending`). If that no longer matches anything, the answer is tried on its own.
 * Returns null when the turn was cancelled through `signal`; the caller then drops the result.
 */
export async function decideTurn(
  engine: AsyncChatEngine, text: string, pending: string | null, ctx: ChatContext, signal?: AbortSignal,
): Promise<(Decided & { combined: string }) | null> {
  const combined = pending ? `${pending} ${text}` : text;
  let result = await engine.handleAsync(combined, ctx, { signal });
  if (pending && result.type === 'reply' && !signal?.aborted) result = await engine.handleAsync(text, ctx, { signal });
  if (signal?.aborted) return null;
  return {
    decision: enforceConfirmBeforeWrite(result),
    info: { engine: result.engine, fellBack: result.fellBack === true },
    combined,
  };
}
