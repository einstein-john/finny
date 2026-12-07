import { describe, it, expect, jest } from '@jest/globals';
import { setup } from '../../../services/testUtil';
import type { AsyncChatEngine, ChatContext, ChatDecision, ToolCall } from '../../../contracts/chat';
import { executeRead } from './chatTools';
import { asAsyncEngine, decideTurn, enforceConfirmBeforeWrite } from './decide';

const ctx: ChatContext = { today: '2026-11-14', defaultCurrency: 'USD', defaultAccountId: 'a1', accounts: [{ id: 'a1', name: 'Main' }], categories: [] };
const addCall: ToolCall = { name: 'add_transaction', args: { kind: 'expense', amountMinor: 1200, currency: 'USD', accountId: 'a1', categoryId: null, occurredOn: '2026-11-14' } };

type Out = ChatDecision & { engine: 'keyword' | 'llm'; fellBack?: boolean };
const scripted = (...outs: Out[]): AsyncChatEngine & { calls: string[] } => {
  const calls: string[] = [];
  return { calls, handleAsync: async (m) => { calls.push(m); return outs[Math.min(calls.length - 1, outs.length - 1)]; } };
};

describe('confirm-before-write', () => {
  it('turns a write tool that an engine marked "run" into a draft card', async () => {
    const engine = scripted({ type: 'run', call: addCall, engine: 'llm' });
    const res = await decideTurn(engine, 'spent 12', null, ctx);
    expect(res?.decision.type).toBe('draft');
    expect(res?.info).toEqual({ engine: 'llm', fellBack: false });
  });

  it('keeps drafts as drafts and never makes a draft for a read tool', () => {
    expect(enforceConfirmBeforeWrite({ type: 'draft', call: addCall, summary: 's' }).type).toBe('draft');
    const read: ToolCall = { name: 'list_transactions', args: { limit: 5, categoryId: null } };
    expect(enforceConfirmBeforeWrite({ type: 'draft', call: read, summary: 's' }).type).toBe('run');
  });

  it('executeRead never writes, even when handed a write tool', () => {
    const s = setup();
    const create = jest.spyOn(s.services.transactions, 'create');
    const out = executeRead(addCall, s.services, 'USD', () => '');
    expect(out.type).toBe('help');
    expect(create).not.toHaveBeenCalled();
    expect(s.services.transactions.list({}, { limit: 10, offset: 0 })).toHaveLength(0);
  });
});

describe('decideTurn', () => {
  it('re-sends a follow-up with its question and falls back to the bare answer on a reply', async () => {
    const engine = scripted({ type: 'reply', text: 'x', suggestions: [], engine: 'keyword' }, { type: 'reply', text: 'y', suggestions: [], engine: 'keyword' });
    const res = await decideTurn(engine, 'food', 'spent 12', ctx);
    expect(engine.calls).toEqual(['spent 12 food', 'food']);
    expect(res?.combined).toBe('spent 12 food');
  });

  it('reports a keyword fallback', async () => {
    const res = await decideTurn(scripted({ type: 'reply', text: 'x', suggestions: [], engine: 'keyword', fellBack: true }), 'hi', null, ctx);
    expect(res?.info).toEqual({ engine: 'keyword', fellBack: true });
  });

  it('returns null when cancelled, so the result is dropped', async () => {
    const controller = new AbortController();
    const engine: AsyncChatEngine = { handleAsync: async () => { controller.abort(); return { type: 'run', call: addCall, engine: 'llm' }; } };
    expect(await decideTurn(engine, 'spent 12', null, ctx, controller.signal)).toBeNull();
  });

  it('the keyword wrapper answers as the keyword engine', async () => {
    const wrapped = asAsyncEngine({ handle: () => ({ type: 'reply', text: 'r', suggestions: [] }) });
    expect((await wrapped.handleAsync('x', ctx)).engine).toBe('keyword');
  });
});
